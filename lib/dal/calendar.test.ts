import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
const mocks = vi.hoisted(() => ({ org: vi.fn(), client: vi.fn() }));
vi.mock("./organizations", () => ({ requireActiveOrg: mocks.org }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
import {
  getCalendarContext,
  readCalendar,
  createManualBlock,
  deleteManualBlock,
  updateManualBlockNote,
  CALENDAR_ERROR,
  OVERLAP_ERROR,
} from "./calendar";
type Result = { data: unknown; error: unknown };
function fake(results: Result[], rpcResult: Result = { data: "block", error: null }) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "range", "overlaps", "maybeSingle", "in"])
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(results.shift()).then(resolve);
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  const from = vi.fn(() => builder);
  const supabase = { from, rpc } as unknown as SupabaseClient<Database>;
  return { ctx: { supabase, orgId: "org", propertyId: "property", isOwner: false }, calls, rpc, from };
}
const unit = { id: "u1", name: "Cabaña", active: true };
const row = {
  id: "b1",
  unit_id: "u1",
  period: "[2027-01-30,2027-02-02)",
  source: "manual",
  note: "Reparación",
  derived_from: null,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
describe("managing manual notes during rollout", () => {
  it("calls the update RPC with the verified org and handles missing signatures safely", async () => {
    for (const code of ["PGRST202", "42883", "42501"]) {
      const f = fake([], { data: null, error: { code, message: "secret" } });
      const result = await updateManualBlockNote(f.ctx, { id: "origin", note: "Nota" });
      expect(f.rpc).toHaveBeenCalledWith("update_manual_calendar_block", {
        p_org_id: "org", p_block_id: "origin", p_note: "Nota",
      });
      expect(result).toMatchObject({ ok: false });
      expect(JSON.stringify(result)).not.toContain("secret");
      if (code !== "42501") expect(result).toMatchObject({ error: expect.stringContaining("disponible") });
    }
    expect(await updateManualBlockNote(fake([]).ctx, { id: "origin", note: "" })).toEqual({ ok: true });
  });
});
describe("block reasons during rollout (SD-1169)", () => {
  const input = { unitId: "unit", start: "2027-02-01", end: "2027-02-04", note: "" };
  it("reads the reason and the blocked flag of each block", async () => {
    const f = fake([{ data: [unit], error: null }, { data: [{ ...row, block_reason: "maintenance", ical_blocked: false }], error: null }]);
    expect((await readCalendar(f.ctx, "2027-02")).blocks[0]).toMatchObject({ reason: "maintenance", icalBlocked: false });
  });
  it("still shows occupied dates while the column does not exist", async () => {
    const f = fake([{ data: [unit], error: null }, { data: null, error: { code: "42703" } }, { data: [row], error: null }]);
    const { blocks } = await readCalendar(f.ctx, "2027-02");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].reason).toBeUndefined();
  });
  it("sends the reason only when there is one, and explains a pending migration", async () => {
    const plain = fake([], { data: "id", error: null });
    await createManualBlock(plain.ctx, { ...input, reason: null });
    expect(plain.rpc.mock.calls[0]).not.toHaveProperty("1.p_reason");
    const missing = fake([], { data: null, error: { code: "PGRST202", message: "secret" } });
    expect(await createManualBlock(missing.ctx, { ...input, reason: "personal" })).toMatchObject({ ok: false, error: expect.stringContaining("disponible") });
    expect(missing.rpc).toHaveBeenCalledWith("create_manual_calendar_block", expect.objectContaining({ p_reason: "personal" }));
    const clear = fake([]);
    await updateManualBlockNote(clear.ctx, { id: "origin", note: "", reason: null });
    expect(clear.rpc).toHaveBeenCalledWith("update_manual_calendar_block", expect.objectContaining({ p_reason: "" }));
  });
});
describe("shadow origins", () => {
  const originId = "ee114400-0000-4000-8000-000000000001";
  const unitId = "ee114400-0000-4000-8000-000000000002";
  const origin = { id: originId, unit_id: unitId, period: "[2027-02-02,2027-02-05)", source: "manual",
    note: "Origin note", booking_id: null, feed_id: null, external_uid: null, derived_from: null };
  it("resolves origins through a tenant-scoped query even outside the selected unit", async () => {
    const f = fake([{ data: [unit, { id: unitId, name: "Villa", active: true }], error: null },
      { data: [{ ...row, derived_from: originId }], error: null }, { data: [origin], error: null }]);
    const result = await readCalendar(f.ctx, "2027-02", "u1");
    expect(result.blocks[0].origin).toMatchObject({ id: originId, unitId, unitName: "Villa", note: "Origin note" });
    expect(f.calls).toContainEqual({ method: "in", args: ["id", [originId]] });
    expect(f.calls.filter((c) => c.method === "eq" && c.args[0] === "org_id")).toHaveLength(3);
  });
  it("keeps occupied dates when the origin query fails or returns invalid rows", async () => {
    for (const response of [{ data: null, error: { code: "42501" } }, { data: [{ ...origin, period: "bad" }], error: null }]) {
      const f = fake([{ data: [unit, { id: unitId, name: "Villa", active: true }], error: null },
        { data: [{ ...row, derived_from: originId }], error: null }, response]);
      const result = await readCalendar(f.ctx, "2027-02", "u1");
      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0].origin).toBeUndefined();
      expect(result.blocks[0].start).toBe("2027-01-30");
    }
  });
});
describe("authenticated calendar reads", () => {
  it("derives the property from verified active org, never client input", async () => {
    const f = fake([{ data: { id: "property" }, error: null }]);
    mocks.org.mockResolvedValue({ activeOrg: { id: "org" } });
    mocks.client.mockResolvedValue(f.ctx.supabase);
    expect(await getCalendarContext()).toEqual({ ...f.ctx, isOwner: false });
    expect(mocks.org).toHaveBeenCalledOnce();
    expect(f.calls).toContainEqual({ method: "eq", args: ["org_id", "org"] });
    mocks.org.mockResolvedValue({ activeOrg: null });
    expect(await getCalendarContext()).toBeNull();
  });
  it("does not mask DB failures as an unprovisioned property", async () => {
    mocks.org.mockResolvedValue({ activeOrg: { id: "org" } });
    mocks.client.mockResolvedValue(fake([{ data: null, error: { message: "secret" } }]).ctx.supabase);
    await expect(getCalendarContext()).rejects.toThrow(CALENDAR_ERROR);
  });
  it("scopes reads by org/property/unit and fetches intersecting ranges across months", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: [row], error: null },
    ]);
    expect((await readCalendar(f.ctx, "2027-02", "u1")).blocks[0]).toMatchObject({
      start: "2027-01-30",
      end: "2027-02-02",
      note: "Reparación",
    });
    expect(f.calls.filter((c) => c.method === "eq").map((c) => c.args)).toEqual([
      ["org_id", "org"],
      ["property_id", "property"],
      ["org_id", "org"],
      ["property_id", "property"],
      ["unit_id", "u1"],
    ]);
    expect(f.calls).toContainEqual({ method: "overlaps", args: ["period", "[2027-02-01,2027-03-01)"] });
    expect(f.from.mock.calls).toHaveLength(2);
  });
  it("reads two consecutive months across the year boundary for the unit calendar (SD-1135)", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: [], error: null },
    ]);
    await readCalendar(f.ctx, "2026-12", "u1", 2);
    expect(f.calls).toContainEqual({ method: "overlaps", args: ["period", "[2026-12-01,2027-02-01)"] });
  });
  it("gives every block of a booking its summary and hides the balance when payments cannot be read (SD-1136)", async () => {
    const booking = {
      id: "bk1",
      guest_name: "Ana",
      guest_phone: null,
      guests: 2,
      email_lang: "es",
      guest_id: null,
      status: "confirmed",
      total_cents: 30000,
      quoted_total_cents: 44000,
      currency: "PEN",
    };
    const rows = ["u1", "u2"].map((unit_id, i) => ({
      id: `blk${i}`,
      unit_id,
      period: "[2027-01-30,2027-02-02)",
      source: "booking",
      note: null,
      feed_id: null,
      derived_from: null,
      booking_id: "bk1",
      external_uid: null,
    }));
    const ok = fake([
      { data: [unit, { ...unit, id: "u2" }], error: null },
      { data: rows, error: null },
      { data: [], error: null },
      { data: [{ id: "bk1", channel: "airbnb", channel_ref: "HMABC12345" }], error: null },
      { data: [booking], error: null },
      {
        data: [
          { booking_id: "bk1", amount_cents: 10000 },
          { booking_id: "bk1", amount_cents: 5000 },
        ],
        error: null,
      },
    ]);
    const read = await readCalendar(ok.ctx, "2027-02", undefined);
    expect(read.blocks[0]).toMatchObject({ channel: "airbnb", channelRef: "HMABC12345" });
    expect(read.blocks.map((b) => b.booking)).toEqual(
      Array(2).fill({
        id: "bk1",
        status: "confirmed",
        currency: "PEN",
        totalCents: 30000,
        quotedTotalCents: 44000,
        paidCents: 15000,
        email: null,
      }),
    );
    const failed = fake([
      { data: [unit, { ...unit, id: "u2" }], error: null },
      { data: rows, error: null },
      { data: [], error: null },
      { data: null, error: { code: "42703" } },
      { data: [booking], error: null },
      { data: null, error: { code: "XX000", message: "secret" } },
    ]);
    const unread = await readCalendar(failed.ctx, "2027-02", undefined);
    expect(unread.blocks.map((b) => b.booking?.paidCents)).toEqual([null, null]);
    expect(unread.blocks[0]).toMatchObject({ channel: null, channelRef: null, stay: { name: "Ana" } });
    expect(unread.blocks).toHaveLength(2); // occupied dates are never hidden
  });
  it("clamps the number of months read to 1..3", async () => {
    for (const [months, period] of [
      [0, "[2026-12-01,2027-01-01)"],
      [Number.NaN, "[2026-12-01,2027-01-01)"],
      [12, "[2026-12-01,2027-03-01)"],
    ] as const) {
      const f = fake([
        { data: [unit], error: null },
        { data: [], error: null },
      ]);
      await readCalendar(f.ctx, "2026-12", "u1", months);
      expect(f.calls).toContainEqual({ method: "overlaps", args: ["period", period] });
    }
  });
  it("rejects foreign units before reading blocks", async () => {
    const f = fake([{ data: [unit], error: null }]);
    expect((await readCalendar(f.ctx, "2027-02", "foreign")).invalidUnit).toBe(true);
    expect(f.from).toHaveBeenCalledOnce();
  });
  it("paginates beyond 1000 and hides nonmanual notes/identifiers", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: Array.from({ length: 1000 }, () => row), error: null },
      { data: [{ ...row, source: "ical", feed_id: "secret", external_uid: "secret", note: "private" }], error: null },
      { data: [], error: null },
    ]);
    const result = await readCalendar(f.ctx, "2027-02");
    expect(result.blocks).toHaveLength(1001);
    expect(result.blocks.at(-1)).toEqual({
      id: "b1",
      unitId: "u1",
      start: "2027-01-30",
      end: "2027-02-02",
      source: "ical",
      note: null,
      derived: false,
      channel: null,
    });
    expect(f.calls).toContainEqual({ method: "range", args: [1000, 1999] });
  });
  it("labels iCal blocks with the channel of their feed", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: [{ ...row, id: "b2", source: "ical", feed_id: "f1" }], error: null },
      { data: [{ id: "f1", channel: "airbnb" }], error: null },
    ]);
    expect((await readCalendar(f.ctx, "2027-02")).blocks[0]).toMatchObject({
      id: "b2",
      source: "ical",
      channel: "airbnb",
    });
  });
  it("ties the pieces of an event to its uid and shows the row that keeps a note before its shadow (SD-1192)", async () => {
    const uid = "a".repeat(64);
    const ical = { ...row, source: "ical", feed_id: "f1", note: null, ical_blocked: true };
    const f = fake([
      { data: [unit], error: null },
      { data: [{ ...row, id: "s", derived_from: "origin" }, { ...ical, id: "note", external_uid: uid, is_echo: true },
        { ...ical, id: "piece", external_uid: `${uid}#2027-02-05`, period: "[2027-02-05,2027-02-07)" }], error: null },
      { data: [], error: null },
      { data: [{ id: "f1", channel: "airbnb" }], error: null },
      { data: [], error: null },
    ]);
    const { blocks } = await readCalendar(f.ctx, "2027-02");
    const stayKey = { kind: "ical", feedId: "f1", externalUid: uid };
    expect(blocks.map((b) => b.id)).toEqual(["piece", "note"]);
    expect(blocks[0]).toMatchObject({ stayKey, piece: true });
    expect(blocks[1]).toMatchObject({ stayKey, informational: true });
  });
  it("marks generated combination rows as derived", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: [{ ...row, derived_from: "original" }], error: null },
      { data: [], error: null },
    ]);
    expect((await readCalendar(f.ctx, "2027-02")).blocks[0]).toMatchObject({ source: "manual", derived: true });
  });
  it("keeps the dates visible when the feeds cannot be read", async () => {
    const f = fake([
      { data: [unit], error: null },
      { data: [{ ...row, source: "ical", feed_id: "f1" }], error: null },
      { data: null, error: { message: "secret" } },
    ]);
    expect((await readCalendar(f.ctx, "2027-02")).blocks).toHaveLength(1);
  });
  it("fails closed on query or corrupt period errors", async () => {
    for (const result of [
      { data: null, error: { message: "secret" } },
      { data: [{ ...row, period: "empty" }], error: null },
    ]) {
      const f = fake([{ data: [unit], error: null }, result]);
      await expect(readCalendar(f.ctx, "2027-02")).rejects.toThrow(CALENDAR_ERROR);
    }
    await expect(readCalendar(fake([{ data: null, error: {} }]).ctx, "2027-02")).rejects.toThrow(CALENDAR_ERROR);
  });
});
describe("manual RPC writes", () => {
  const input = { unitId: "unit", start: "2027-02-01", end: "2027-02-04", note: "Reparación" };
  it("calls RPC directly without checking availability", async () => {
    const f = fake([]);
    expect(await createManualBlock(f.ctx, input)).toEqual({ ok: true });
    expect(f.rpc).toHaveBeenCalledWith("create_manual_calendar_block", {
      p_org_id: "org",
      p_unit_id: "unit",
      p_start: input.start,
      p_end: input.end,
      p_note: input.note,
    });
    expect(f.from).not.toHaveBeenCalled();
    expect(await deleteManualBlock(f.ctx, "block")).toEqual({ ok: true });
    expect(f.rpc).toHaveBeenLastCalledWith("delete_manual_calendar_block", { p_org_id: "org", p_block_id: "block" });
  });
  it("translates only SQLSTATE 23P01 and logs other failures safely", async () => {
    expect(
      await createManualBlock(fake([], { data: null, error: { code: "23P01", message: "private" } }).ctx, input),
    ).toEqual({ ok: false, error: OVERLAP_ERROR });
    expect(console.error).not.toHaveBeenCalled();
    for (const code of ["42501", "23505", "22023"]) {
      const f = fake([], { data: null, error: { code, message: "private" } });
      expect(await createManualBlock(f.ctx, input)).toEqual({ ok: false, error: CALENDAR_ERROR });
      expect(await deleteManualBlock(f.ctx, "foreign")).toEqual({ ok: false, error: CALENDAR_ERROR });
    }
    expect(console.error).toHaveBeenCalled();
  });
});
