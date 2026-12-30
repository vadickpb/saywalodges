import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
import { readToday } from "./today";
import { log } from "@/lib/log";

const block = { id: "block", booking_id: null, source: "ical", feed_id: "feed", external_uid: "uid", unit_id: "unit", period: "[2026-12-18,2026-12-19)" };
type FixtureRow = Record<string, unknown>;
// Apply the filters to fixtures as well as recording them, so counts test which records qualify.
function client(failReminders = false, owner = true, fixtures: Record<string, FixtureRow[]> = {}, failure?: "actions" | "balances" | "feeds" | "conflicts") {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    let head = false;
    let reminder = false;
    let start = 0;
    let end = 499;
    let selection = "";
    const filters: ((row: FixtureRow) => boolean)[] = [];
    const textOf = (value: unknown) => typeof value === "string" ? value : "";
    const query = {
      select: (...args: unknown[]) => { selection = textOf(args[0]); head = !!(args[1] && typeof args[1] === "object" && "head" in args[1]); return record("select", args); },
      eq: (key: string, value: unknown) => {
        if (key === "remind_on") reminder = true;
        // Legacy fixtures omit org_id; the explicit tenant filter is asserted separately below.
        if (key !== "org_id" && key !== "payments.status") filters.push((row) => row[key] === value);
        return record("eq", [key, value]);
      },
      in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return record("in", [key, values]); },
      neq: (key: string, value: unknown) => { filters.push((row) => row[key] !== value); return record("neq", [key, value]); },
      overlaps: (key: string, period: string) => {
        const bounds = period.slice(1, -1).split(",");
        filters.push((row) => { const dates = textOf(row[key]).slice(1, -1).split(","); return dates[0] < bounds[1] && dates[1] > bounds[0]; });
        return record("overlaps", [key, period]);
      },
      gte: (key: string, value: string) => { filters.push((row) => textOf(row[key]) >= value); return record("gte", [key, value]); },
      not: (key: string, operator: string, value: unknown) => { filters.push((row) => row[key] != null); return record("not", [key, operator, value]); },
      or: (expression: string) => {
        if (expression.startsWith("expires_at.is.null,expires_at.gt.")) {
          const instant = expression.slice("expires_at.is.null,expires_at.gt.".length);
          filters.push((row) => row.expires_at === null || textOf(row.expires_at) > instant);
        }
        return record("or", [expression]);
      },
      order: (...args: unknown[]) => record("order", args), range: (a: number, z: number) => { start = a; end = z; return record("range", [a, z]); },
      then: (resolve: (r: unknown) => unknown) => {
        let data: FixtureRow[] = fixtures[table] ?? (table === "calendar_blocks" ? [block] : table === "units" ? [{ id: "unit", name: "Villa" }] : table === "ical_feeds" ? (owner ? [{ id: "feed", channel: "airbnb" }] : []) : []);
        data = data.filter((row) => filters.every((filter) => filter(row)));
        if (selection.includes("payments!inner")) data = data.filter((row) => fixtures.payments?.some((p) => p.booking_id === row.id && p.status === "pending_review"));
        const failed = (failReminders && reminder) || (failure === "actions" && table === "bookings" && head)
          || (failure === "feeds" && table === "ical_feeds" && selection.includes("last_synced_at"))
          || (failure === "conflicts" && table === "sync_conflicts") || (failure === "balances" && table === "bookings" && selection.includes("units(name)"));
        return Promise.resolve({ data: head ? null : data.slice(start, end + 1), count: data.length, error: failed ? { code: "42501", message: "private database detail" } : null }).then(resolve);
      },
    };
    function record(method: string, args: unknown[]) { calls.push({ table, method, args }); return query; }
    return query;
  };
  return { supabase: { from } as never, calls };
}
beforeEach(() => vi.clearAllMocks());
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
    expect(data.calendarAlerts).toBeNull();
    expect(calls.some((c) => c.table === "sync_conflicts")).toBe(false);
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
  it("counts an event stored in several pieces once, with the details of the event (SD-1192)", async () => {
    const { supabase } = client(false, true, {
      calendar_blocks: [{ ...block, id: "first" }, { ...block, id: "second", external_uid: "uid#2026-12-19", period: "[2026-12-19,2026-12-21)" }],
      stay_details: [{ booking_id: null, feed_id: "feed", external_uid: "uid", guest_name: "Ana", remind_on: "2026-12-18", note: "Llamar" }],
    });
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.arrivals).toMatchObject({ ok: true, data: [{ id: "first", name: "Ana" }] });
    expect(data.arrivals.ok && data.arrivals.data).toHaveLength(1);
    expect(data.reminders.ok && data.reminders.data.map((s) => s.id)).toEqual(["first"]);
  });
  it("does not count a named row kept only for its note as another stay (SD-1192)", async () => {
    const { supabase } = client(false, true, {
      calendar_blocks: [{ ...block, id: "info", ical_blocked: true, is_echo: true }],
      stay_details: [{ booking_id: null, feed_id: "feed", external_uid: "uid", guest_name: "Ana", remind_on: "2026-12-18", note: "Llamar" }],
    });
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.arrivals).toEqual({ ok: true, data: [] });
    expect(data.reminders).toMatchObject({ ok: true, data: [{ id: "info", note: "Llamar" }] });
  });
  it("reads all pages instead of hiding stays beyond PostgREST's response cap", async () => {
    const { supabase } = client(false, true, { calendar_blocks: Array.from({ length: 501 }, (_, i) => ({ ...block, id: String(i) })) });
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.arrivals.ok && data.arrivals.data).toHaveLength(501);
  });

  const actionFixtures = () => ({
    bookings: [
      { id: "review", status: "pending_payment", expires_at: "2026-12-18T16:00:00Z" },
      { id: "waiting", status: "pending_payment", expires_at: "2026-12-19T15:00:00Z" },
      { id: "no-expiry", status: "pending_payment", expires_at: null },
      { id: "expired", status: "pending_payment", expires_at: "2026-12-18T14:59:59Z" },
      { id: "expires-now", status: "pending_payment", expires_at: "2026-12-18T15:00:00.000Z" },
      { id: "direct", status: "confirmed", guest_name: null, check_out: "2027-01-04" },
      { id: "arrival", status: "confirmed", guest_name: "Ana", check_out: "2026-12-19" },
      { id: "cancelled", status: "cancelled", expires_at: "2026-12-19T15:00:00Z" },
    ],
    payments: [{ booking_id: "review", status: "pending_review" }, { booking_id: "direct", status: "pending_review" }],
    ical_feeds: [{ id: "feed", channel: "airbnb", last_error: "SYNC_FAILED" }, { id: "other", channel: "booking", last_error: null }],
    calendar_blocks: [
      { ...block, id: "later", external_uid: "later", period: "[2027-01-04,2027-01-06)" },
      { ...block, id: "first", external_uid: "first", period: "[2027-01-01,2027-01-03)" },
      { ...block, id: "before", external_uid: "before", period: "[2026-12-17,2026-12-20)" },
      { ...block, id: "boundary", external_uid: "boundary", period: "[2027-01-17,2027-01-18)" },
      { ...block, id: "named", external_uid: "named", period: "[2027-01-02,2027-01-05)" },
      { ...block, id: "other", feed_id: "other", external_uid: "other", period: "[2027-01-02,2027-01-05)" },
      { ...block, id: "manual", source: "manual", external_uid: "manual", period: "[2027-01-02,2027-01-05)" },
      { ...block, id: "direct", source: "booking", booking_id: "direct", period: "[2027-01-03,2027-01-04)" },
      { ...block, id: "arrival", source: "booking", booking_id: "arrival" },
    ],
    stay_details: [
      { booking_id: null, feed_id: "feed", external_uid: "named", guest_name: "Named guest" },
      { booking_id: null, feed_id: "feed", external_uid: "first", ref_code: "HMABC12345" },
      { booking_id: null, feed_id: "feed", external_uid: "later", phone_last4: "0123" },
    ],
  });
  it("returns exact actionable counts, labels and destinations, excluding expired payments and named/non-Airbnb/non-iCal stays", async () => {
    const { supabase, calls } = client(false, true, actionFixtures());
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-18T15:00:00Z"));
    expect(data.actions).toEqual({ ok: true, data: [
      { id: "vouchers", count: 1, label: "1 comprobantes por revisar", href: "/app/bookings?estado=needs_review" },
      { id: "waiting", count: 3, label: "3 reservas esperando pago", href: "/app/bookings?estado=pending_payment" },
      { id: "unnamed", count: 2, label: "2 reservas de Airbnb sin nombre (próximos 30 días)", href: "/app/calendar?month=2027-01" },
      { id: "review", count: 1, label: "1 fecha importada por revisar: ¿reserva o bloqueo? (próximos 30 días)", href: "/app/calendar?month=2027-01" },
    ] });
    const feedCalls = calls.filter((c) => c.table === "ical_feeds");
    expect(JSON.stringify(feedCalls)).not.toContain("failing_since");
    expect(calls.filter((c) => c.method === "select").every((c) => !String(c.args[0]).includes("*"))).toBe(true);
  });
  it("omits vouchers for staff even when a reviewable voucher exists", async () => {
    const { supabase, calls } = client(false, false, actionFixtures());
    const data = await readToday({ supabase, orgId: "org", isOwner: false }, new Date("2026-12-18T15:00:00Z"));
    expect(data.actions.ok && data.actions.data.map((a) => a.id)).toEqual(["waiting", "unnamed", "review"]);
    expect(calls.some((c) => c.table === "payments")).toBe(false);
  });
  it("isolates an actions failure and logs only its database code", async () => {
    const { supabase } = client(false, true, {}, "actions");
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-18T15:00:00Z"));
    expect(data.actions).toEqual({ ok: false });
    expect([data.arrivals.ok, data.departures.ok, data.reminders.ok, data.balances.ok]).toEqual([true, true, true, true]);
    expect(log).toHaveBeenCalledWith("error", "today.read_failed", { outcome: "actions", code: "42501" });
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toContain("private database detail");
  });
  it("isolates a balances failure while the other sections still return their content", async () => {
    const { supabase } = client(false, true, {}, "balances");
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-18T15:00:00Z"));
    expect(data.balances).toEqual({ ok: false });
    expect(data.arrivals).toMatchObject({ ok: true, data: [{ id: "block" }] });
    expect([data.departures.ok, data.reminders.ok, data.actions.ok]).toEqual([true, true, true]);
    expect(log).toHaveBeenCalledWith("error", "today.read_failed", { outcome: "balances", code: "42501" });
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toContain("private database detail");
  });
  it("aggregates approved payments and saved names by booking without mixing bookings or currencies", async () => {
    const fixtures = {
      bookings: [
        { id: "pen", status: "confirmed", check_in: "2026-12-18", check_out: "2026-12-19", total_cents: 12000, currency: "PEN", guest_name: "Snapshot", units: { name: "Villa" } },
        { id: "usd", status: "confirmed", check_in: "2026-12-19", check_out: "2026-12-20", total_cents: 5000, currency: "USD", guest: { name: "Guest" }, units: { name: "Casa" } },
      ],
      payments: [
        { booking_id: "pen", status: "approved", amount_cents: 3000 }, { booking_id: "pen", status: "approved", amount_cents: 2000 },
        { booking_id: "pen", status: "pending_review", amount_cents: 1000 }, { booking_id: "usd", status: "approved", amount_cents: 500 },
      ],
      stay_details: [{ booking_id: "pen", guest_name: "Saved" }],
    };
    const { supabase } = client(false, true, fixtures);
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-18T15:00:00Z"));
    expect(data.balances.ok && data.balances.data.map((b) => [b.name, b.currency, b.balanceCents])).toEqual([["Saved", "PEN", 7000], ["Guest", "USD", 4500]]);
  });

  const now = new Date("2026-12-18T15:00:00Z");
  const feed = {
    id: "feed", channel: "airbnb", units: { name: "Villa" }, import_url: "secret-url",
    created_at: "2026-12-17T15:00:00Z", last_synced_at: "2026-12-18T12:59:59Z", last_error: null,
  };
  const conflict = { feed_id: "feed", ical_feeds: { unit_id: "unit" }, period: "[2027-01-02,2027-01-03)" };

  it("flags imports strictly beyond two hours and preserves the last successful timestamp", async () => {
    const { supabase, calls } = client(false, true, {
      ical_feeds: [
        feed,
        { ...feed, id: "boundary", last_synced_at: "2026-12-18T13:00:00Z" },
        { ...feed, id: "export", import_url: null },
        { ...feed, id: "never", last_synced_at: null },
        { ...feed, id: "new", created_at: "2026-12-18T14:00:00Z", last_synced_at: null },
        { ...feed, id: "failed", last_synced_at: "2026-12-18T14:00:00Z", last_error: "NETWORK" },
      ],
    });
    const { calendarAlerts } = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(calendarAlerts?.feeds).toMatchObject({ ok: true, data: [
      { id: "feed", isStale: true, lastSyncedAt: "2026-12-18T12:59:59Z", unitName: "Villa" },
      { id: "boundary", isStale: false },
      { id: "never", isStale: true, lastSyncedAt: null },
      { id: "new", isStale: false, lastSyncedAt: null },
      { id: "failed", isStale: false, errorCode: "NETWORK" },
    ] });
    expect(JSON.stringify(calendarAlerts)).not.toContain("secret-url");
    expect(calls.filter((c) => c.table === "ical_feeds" && c.method === "select")
      .every((c) => !String(c.args[0]).includes("import_url") && !String(c.args[0]).includes("export_token"))).toBe(true);
  });

  it("groups three conflicts into one notice per feed while keeping each distinct date", async () => {
    const { supabase } = client(false, true, {
      ical_feeds: [feed],
      sync_conflicts: [
        { ...conflict, id: "a" },
        { ...conflict, id: "b", period: "[2026-12-31,2027-01-03)" },
        { ...conflict, id: "c" },
        { ...conflict, id: "d", feed_id: "other", ical_feeds: { unit_id: "other-unit" } },
      ],
    });
    const { calendarAlerts } = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(calendarAlerts?.conflicts).toEqual({ ok: true, data: [
      { feedId: "feed", unitId: "unit", count: 3, dates: ["2026-12-31", "2027-01-02"] },
      { feedId: "other", unitId: "other-unit", count: 1, dates: ["2027-01-02"] },
    ] });
  });

  it("links to the first occupied night when a conflict starts in an earlier month", async () => {
    const { supabase } = client(false, true, {
      ical_feeds: [feed],
      sync_conflicts: [{ ...conflict, period: "[2026-12-30,2027-01-04)" }],
      calendar_blocks: [{ ...block, source: "manual", period: "[2027-01-02,2027-01-03)" }],
    });
    const { calendarAlerts } = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(calendarAlerts?.conflicts).toMatchObject({ ok: true, data: [{ dates: ["2027-01-02"] }] });
  });

  it.each(["feeds", "conflicts"] as const)("reports a %s failure without hiding the other alert data", async (failure) => {
    const { supabase } = client(false, true, { ical_feeds: [feed], sync_conflicts: [conflict] }, failure);
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(data.calendarAlerts?.[failure]).toEqual({ ok: false });
    expect(data.calendarAlerts?.[failure === "feeds" ? "conflicts" : "feeds"]).toMatchObject({ ok: true, data: [expect.any(Object)] });
    expect(data.actions.ok).toBe(true);
    expect(log).toHaveBeenCalledWith("error", "today.read_failed", { outcome: failure, code: "42501" });
  });

  const stay = { ...block, period: "[2026-12-18,2026-12-21)" };
  it("counts a 3-night stay once even when it has a mirror and a shadow (SD-1169)", async () => {
    const { supabase } = client(false, true, {
      calendar_blocks: [
        { ...stay, id: "real", external_uid: "real" },
        { ...stay, id: "mirror", unit_id: "other", external_uid: "mirror", ical_blocked: true },
        { ...stay, id: "shadow", unit_id: "other", source: "manual", feed_id: null, external_uid: null },
      ],
      stay_details: [{ booking_id: null, feed_id: "feed", external_uid: "real", ref_code: "HMABC12345", guest_name: "Ana" }],
    });
    const arriving = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(arriving.arrivals.ok && arriving.arrivals.data.map((s) => s.id)).toEqual(["real"]);
    expect(arriving.actions).toEqual({ ok: true, data: [] });
    const leaving = await readToday({ supabase, orgId: "org", isOwner: true }, new Date("2026-12-21T15:00:00Z"));
    expect(leaving.departures.ok && leaving.departures.data.map((s) => s.id)).toEqual(["real"]);
  });
  it("never lists a known block as an arrival, but keeps the reminder the owner wrote on it", async () => {
    const { supabase } = client(false, true, {
      calendar_blocks: [{ ...stay, ical_blocked: true }],
      stay_details: [{ booking_id: null, feed_id: "feed", external_uid: "uid", note: "Pintar", remind_on: "2026-12-18" }],
    });
    const data = await readToday({ supabase, orgId: "org", isOwner: true }, now);
    expect(data.arrivals).toEqual({ ok: true, data: [] });
    expect(data.reminders).toMatchObject({ ok: true, data: [{ note: "Pintar", kind: "mirror" }] });
    expect(data.actions).toEqual({ ok: true, data: [] });
  });
  it("asks to review an ambiguous event once, and stops after the owner names it or leaves a note", async () => {
    const review = async (details: FixtureRow[]) => {
      const { supabase } = client(false, true, { calendar_blocks: [stay], stay_details: details });
      const data = await readToday({ supabase, orgId: "org", isOwner: true }, now);
      expect(data.arrivals).toMatchObject({ ok: true, data: [{ id: "block" }] });
      return data.actions.ok && data.actions.data.map((a) => [a.id, a.count]);
    };
    const saved = { booking_id: null, feed_id: "feed", external_uid: "uid" };
    expect(await review([])).toEqual([["review", 1]]);
    expect(await review([{ ...saved, note: "Es un bloqueo" }])).toEqual([]);
    expect(await review([{ ...saved, guest_name: "Ana" }])).toEqual([]);
  });
});
