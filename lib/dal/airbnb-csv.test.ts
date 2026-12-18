import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { context, from, rpc } = vi.hoisted(() => ({ context: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, rpc }) }));
import { importAirbnbDetails, requireAirbnbImportOwner } from "./airbnb-csv";
import type { AirbnbCsvRow } from "@/lib/domain/airbnb-csv";
const ORG = "22222222-2222-4222-8222-222222222222";
const FEED = "44444444-4444-4444-8444-444444444444";
const UID = "a".repeat(64);
const guest = { code: "HMTEST1234", name: "Synthetic Guest", phone: "+51 999 000 000", party: 3 };
const rows: AirbnbCsvRow[] = [{ line: 2, code: guest.code, status: "valid", guest }];
const saved = { feed_id: FEED, external_uid: UID, ref_code: guest.code, guest_name: null, guest_phone: null, party_size: null };
function query(data: unknown, error: unknown = null) {
  const q = { select: vi.fn(), eq: vi.fn(), in: vi.fn() };
  q.select.mockReturnValue(q); q.eq.mockReturnValue(q); q.in.mockResolvedValue({ data, error }); return q;
}
beforeEach(() => {
  vi.clearAllMocks(); context.mockResolvedValue({ activeOrg: { id: ORG, role: "owner" } });
  rpc.mockResolvedValue({ data: ["updated"], error: null });
});
describe("Airbnb CSV owner DAL", () => {
  it.each([null, { id: ORG, role: "staff" }, { id: "another-org", role: "owner" }])("rejects missing, staff and foreign active organizations before I/O", async (activeOrg) => {
    context.mockResolvedValue({ activeOrg });
    await expect(importAirbnbDetails(rows, ORG, true)).rejects.toThrow("No se pudo importar");
    await expect(importAirbnbDetails(rows, ORG, false)).rejects.toThrow();
    expect(from).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
  });
  it("binds preview and confirmation to the session organization", async () => {
    expect(await requireAirbnbImportOwner(ORG)).toEqual({ id: ORG, role: "owner" });
    await importAirbnbDetails(rows, ORG, true);
    expect(rpc).toHaveBeenCalledWith("import_airbnb_stay_details", { p_org_id: ORG, p_rows: [guest] });
  });
  it.each([
    { saved: [], blocks: [], expected: "missing" },
    { saved: [saved], blocks: [], expected: "missing" },
    { saved: [saved], blocks: [{ feed_id: FEED, external_uid: UID }], expected: "ready" },
    { saved: [{ ...saved, guest_name: "Owner name", guest_phone: "12345", party_size: 2 }], blocks: [{ feed_id: FEED, external_uid: UID }], expected: "complete" },
    { saved: [saved, saved], blocks: [{ feed_id: FEED, external_uid: UID }], expected: "error" },
  ])("previews only live matching stays: $expected", async (test) => {
    const detailsQuery = query(test.saved), blocksQuery = query(test.blocks);
    from.mockImplementation((table) => table === "stay_details" ? detailsQuery : blocksQuery);
    expect((await importAirbnbDetails(rows, ORG, false))[0].status).toBe(test.expected);
    expect(detailsQuery.eq).toHaveBeenCalledWith("org_id", ORG);
    expect(detailsQuery.eq).toHaveBeenCalledWith("ical_feeds.channel", "airbnb");
    if (test.saved.length) expect(blocksQuery.eq).toHaveBeenCalledWith("org_id", ORG);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("fails closed when reading preview fails", async () => {
    from.mockReturnValue(query(null, { message: "private database message" }));
    await expect(importAirbnbDetails(rows, ORG, false)).rejects.toThrow("No se pudo importar");
  });
  it("isolates failed writes and never returns database messages", async () => {
    rpc.mockResolvedValueOnce({ data: ["error", "complete"], error: null });
    const result = await importAirbnbDetails([...rows, { ...rows[0], line: 3 }], ORG, true);
    expect(result.map((r) => r.status)).toEqual(["error", "complete"]);
    expect(JSON.stringify(result)).not.toContain("private database");
  });
  it("does not send ignored or invalid rows to the database", async () => {
    expect(await importAirbnbDetails([{ line: 2, code: null, status: "ignored", reason: "Payout" }], ORG, true)).toEqual([{ line: 2, code: null, status: "ignored", reason: "Payout" }]);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("validates guest values again before the write", async () => {
    await expect(importAirbnbDetails([{ line: 2, code: guest.code, status: "valid", guest: { ...guest, phone: "bad" } }], ORG, true)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("keeps partial-import warnings in preview and result and sends only useful values", async () => {
    const partial: AirbnbCsvRow[] = [{ line: 2, code: guest.code, status: "valid", guest: { ...guest, phone: null }, warnings: ["sin teléfono"] }];
    from.mockImplementation((table) => table === "stay_details" ? query([saved]) : query([{ feed_id: FEED, external_uid: UID }]));
    expect((await importAirbnbDetails(partial, ORG, false))[0]).toMatchObject({ status: "ready", warnings: ["sin teléfono"] });
    expect((await importAirbnbDetails(partial, ORG, true))[0]).toMatchObject({ status: "updated", warnings: ["sin teléfono"] });
    expect(rpc).toHaveBeenCalledWith("import_airbnb_stay_details", { p_org_id: ORG, p_rows: [{ ...guest, phone: null }] });
  });
  it("batches writes and treats failed or malformed batch responses as safe per-row errors", async () => {
    rpc.mockResolvedValueOnce({ error: { message: "private database message" } }).mockResolvedValueOnce({ data: "invalid", error: null });
    const many = Array.from({ length: 51 }, (_, i): AirbnbCsvRow => ({ line: i + 2, code: guest.code, status: "valid", guest }));
    const result = await importAirbnbDetails(many, ORG, true);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][1].p_rows).toHaveLength(50);
    expect(result.every((r) => r.status === "error")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private database");
  });
});
