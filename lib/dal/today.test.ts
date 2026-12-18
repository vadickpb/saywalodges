import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
import { readToday } from "./today";
import { log } from "@/lib/log";

const block = { id: "block", booking_id: null, source: "ical", feed_id: "feed", external_uid: "uid", unit_id: "unit", period: "[2026-12-18,2026-12-19)" };
// A thenable query builder, like the other DAL tests: filters are recorded and results are table-specific.
function client(failReminders = false, owner = true, fixtures: Record<string, unknown[]> = {}) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    let head = false;
    let reminder = false;
    let start = 0;
    let end = 499;
    const query = {
      select: (...args: unknown[]) => { head = !!(args[1] && typeof args[1] === "object" && "head" in args[1]); return record("select", args); },
      eq: (...args: unknown[]) => { if (args[0] === "remind_on") reminder = true; return record("eq", args); },
      in: (...args: unknown[]) => record("in", args), neq: (...args: unknown[]) => record("neq", args),
      overlaps: (...args: unknown[]) => record("overlaps", args), gte: (...args: unknown[]) => record("gte", args),
      gt: (...args: unknown[]) => record("gt", args), or: (...args: unknown[]) => record("or", args),
      order: (...args: unknown[]) => record("order", args), range: (a: number, z: number) => { start = a; end = z; return record("range", [a, z]); },
      then: (resolve: (r: unknown) => unknown) => {
        const data = fixtures[table] ?? (table === "calendar_blocks" ? [block] : table === "units" ? [{ id: "unit", name: "Villa" }] : table === "ical_feeds" ? (owner ? [{ id: "feed", channel: "airbnb" }] : []) : []);
        return Promise.resolve({ data: head ? null : data.slice(start, end + 1), count: 0, error: failReminders && reminder ? { code: "XX000", message: "private database detail" } : null }).then(resolve);
      },
    };
    function record(method: string, args: unknown[]) { calls.push({ table, method, args }); return query; }
    return query;
  };
  return { supabase: { from } as never, calls };
}
describe("readToday", () => {
  it("isolates a reminder failure while still returning arrivals, departures and actions", async () => {
    const { supabase, calls } = client(true);
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-18T15:00:00Z"));
    expect(data.reminders).toEqual({ ok: false });
    expect(data.arrivals).toMatchObject({ ok: true, data: [{ unit: "Villa", name: null, channel: "airbnb" }] });
    expect(data.departures).toMatchObject({ ok: true, data: [{ checkOut: "2026-12-19" }] });
    expect(data.balances).toEqual({ ok: true, data: [] });
    expect(data.actions.ok).toBe(true);
    expect(calls.filter((c) => c.method === "eq" && c.args[0] === "org_id").every((c) => c.args[1] === "org")).toBe(true);
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toContain("private database detail");
  });
  it("does not query owner-only balances or vouchers for staff", async () => {
    const { supabase, calls } = client(false, false);
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.isOwner).toBe(false);
    expect(calls.some((c) => c.method === "select" && String(c.args[0]).includes("payments!inner"))).toBe(false);
    expect(calls.some((c) => c.table === "payments")).toBe(false);
    expect(calls.some((c) => c.method === "gte" && c.args[0] === "check_out")).toBe(false);
  });
  it("matches digest semantics for confirmed bookings and saved details, excluding manual and unconfirmed blocks", async () => {
    const fixtures = {
      calendar_blocks: [
        { ...block, id: "saved", source: "booking", booking_id: "saved" },
        { ...block, id: "snapshot", source: "booking", booking_id: "snapshot" },
        { ...block, id: "guest", source: "booking", booking_id: "guest" },
        { ...block, id: "pending", source: "booking", booking_id: "pending" },
        { ...block, id: "manual", source: "manual" },
      ],
      bookings: [
        { id: "saved", status: "confirmed", guest_name: "Snapshot", guest_phone: "999", guests: 2 },
        { id: "snapshot", status: "confirmed", guest_name: "Snapshot", guest_phone: "999", guests: 2 },
        { id: "guest", status: "confirmed", guest_name: null, guest_id: "g", guests: 1 },
        { id: "pending", status: "pending_payment" },
      ],
      guests: [{ id: "g", name: "Guest record" }],
      stay_details: [{ booking_id: "saved", guest_name: "Saved", guest_phone: "888", party_size: 3, remind_on: "2026-12-18", note: "Llegada tarde" }],
    };
    const { supabase } = client(false, true, fixtures);
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.arrivals.ok && data.arrivals.data.map((s) => [s.id, s.name])).toEqual([["guest", "Guest record"], ["saved", "Saved"], ["snapshot", "Snapshot"]]);
    expect(data.arrivals.ok && data.arrivals.data.find((s) => s.id === "saved")).toMatchObject({ phone: "888", guests: 3, channel: "direct" });
    expect(data.reminders).toMatchObject({ ok: true, data: [{ id: "saved", note: "Llegada tarde" }] });
  });
  it("reads all pages instead of hiding stays beyond PostgREST's response cap", async () => {
    const { supabase } = client(false, true, { calendar_blocks: Array.from({ length: 501 }, (_, i) => ({ ...block, id: String(i) })) });
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.arrivals.ok && data.arrivals.data).toHaveLength(501);
  });
});
