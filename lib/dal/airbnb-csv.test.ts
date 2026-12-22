import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { context, from, rpc } = vi.hoisted(() => ({ context: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, rpc }) }));
import { importAirbnbDetails } from "./airbnb-csv";
import type { AirbnbCsvRow } from "@/lib/domain/airbnb-csv";
const ORG = "22222222-2222-4222-8222-222222222222";
const UNIT = "44444444-4444-4444-8444-444444444444";
const guest = { code: "HMTEST1234", name: "Synthetic Guest", phone: "+51 999 000 000", party: 3 };
const row: AirbnbCsvRow = { line: 2, code: guest.code, status: "valid", guest, listing: "Synthetic listing", start: "2026-12-20", end: "2026-12-23" };
const mapping = [{ listing: "Synthetic listing", unitId: UNIT }];
beforeEach(() => {
  vi.clearAllMocks(); context.mockResolvedValue({ activeOrg: { id: ORG, role: "owner" } });
  const q = { select: vi.fn(), eq: vi.fn(), order: vi.fn().mockResolvedValue({ data: [{ id: UNIT, name: "Villa 1" }], error: null }) };
  q.select.mockReturnValue(q); q.eq.mockReturnValue(q); from.mockReturnValue(q);
  rpc.mockResolvedValue({ data: [{ status: "ready", match: "dates" }], error: null });
});
describe("Airbnb CSV owner DAL", () => {
  it.each([null, { id: ORG, role: "staff" }, { id: "another-org", role: "owner" }])("rejects unauthorized organization before I/O", async (activeOrg) => {
    context.mockResolvedValue({ activeOrg });
    await expect(importAirbnbDetails([row], ORG, true)).rejects.toThrow("No se pudo importar");
    expect(from).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects foreign units before invoking the RPC", async () => {
    await expect(importAirbnbDetails([row], ORG, true, [{ ...mapping[0], unitId: ORG }])).rejects.toThrow("No se pudo importar");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("accepts a non-RFC guid mapping after checking org membership", async () => {
    const guid = "11111111-1111-1111-1111-111111111111";
    from().order.mockResolvedValue({ data: [{ id: guid, name: "Villa 1" }], error: null });
    await importAirbnbDetails([row], ORG, false, [{ listing: "Synthetic listing", unitId: guid }]);
    expect(rpc.mock.calls[0][1].p_rows[0].unit).toBe(guid);
  });
  it("sends validated mapping and dates for preview and confirmation with the same resolver", async () => {
    for (const apply of [false, true]) {
      const [result] = await importAirbnbDetails([row], ORG, apply, mapping);
      expect(result.reason).toBe("Coincide por unidad y fechas");
      expect(rpc).toHaveBeenLastCalledWith("match_airbnb_stay_details", { p_org_id: ORG, p_apply: apply,
        p_rows: [{ ...guest, unit: UNIT, start: "2026-12-20", end: "2026-12-23" }] });
    }
    expect(from().eq).toHaveBeenCalledWith("org_id", ORG);
  });
  it.each([
    ["code", "Coincide por código"], ["unmapped", "selecciona la unidad"],
    ["missing", "no hay reserva en Villa 1 del 20 dic"], ["ambiguous", "ambigua"], ["conflict", "el código no coincide"],
  ])("explains %s results", async (match, reason) => {
    rpc.mockResolvedValue({ data: [{ status: "missing", match }], error: null });
    expect((await importAirbnbDetails([row], ORG, false, mapping))[0].reason).toContain(reason);
  });
  it("does not require mapping for code matches", async () => {
    rpc.mockResolvedValue({ data: [{ status: "ready", match: "code" }], error: null });
    expect((await importAirbnbDetails([row], ORG, false))[0].status).toBe("ready");
    expect(rpc.mock.calls[0][1].p_rows[0].unit).toBeNull();
  });
  it("fails closed on preview errors and hides database messages on confirmation", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "private database message" } });
    await expect(importAirbnbDetails([row], ORG, false)).rejects.toThrow("No se pudo importar");
    const result = await importAirbnbDetails([row], ORG, true);
    expect(result[0].status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("private database");
  });
  it("batches at 50 and preserves warnings", async () => {
    rpc.mockImplementation(async (_name, args) => ({ data: args.p_rows.map(() => ({ status: "updated", match: "dates" })), error: null }));
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...row, line: i + 2, warnings: ["sin teléfono"] }));
    expect((await importAirbnbDetails(rows, ORG, true, mapping))[50]).toMatchObject({ status: "updated", warnings: ["sin teléfono"] });
    expect(rpc).toHaveBeenCalledTimes(2); expect(rpc.mock.calls[0][1].p_rows).toHaveLength(50);
  });
  it("does not send invalid or ignored rows, and validates details again", async () => {
    const ignored: AirbnbCsvRow = { line: 2, code: null, status: "ignored", reason: "Payout" };
    expect(await importAirbnbDetails([ignored], ORG, true)).toEqual([ignored]);
    await expect(importAirbnbDetails([{ ...row, guest: { ...guest, phone: "bad" } }], ORG, true)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});
