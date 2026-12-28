import { describe, expect, it } from "vitest";
import { allClear, groupByDay, outstandingBalances, pendingActions, sortStays, stayHref, stayName, todayTitle, type TodayStay } from "./today";
import { todayInLima } from "./dates";

const stay: TodayStay = { kind: "reservation", id: "1", bookingId: null, unit: "Villa A", name: null, channel: "airbnb", phone: null, guests: null, checkIn: "2026-12-31", checkOut: "2027-01-01", note: null, remindOn: null };
describe("today", () => {
  it("only declares all clear after a successful read with no positive counts", () => {
    expect(allClear({ ok: true, data: [] })).toBe(true);
    expect(allClear({ ok: false })).toBe(false);
    expect(pendingActions([{ id: "a", count: 0, label: "a", href: "/" }])).toEqual([]);
    expect(allClear({ ok: true, data: [{ id: "a", count: 2, label: "a", href: "/" }] })).toBe(false);
    expect(groupByDay([], "2026-12-31", "checkIn").every((g) => !g.rows.length)).toBe(true);
  });
  it("groups arrivals and departures across the year boundary", () => {
    const tomorrow = { ...stay, id: "2", checkIn: "2027-01-01", checkOut: "2027-01-02" };
    expect(groupByDay([tomorrow, stay], "2026-12-31", "checkIn").map((g) => g.rows.map((s) => s.id))).toEqual([["1"], ["2"]]);
    expect(groupByDay([stay, tomorrow], "2026-12-31", "checkOut").map((g) => g.rows.map((s) => s.id))).toEqual([[], ["1"]]);
  });
  it("labels missing names and links to the correct month or booking", () => {
    expect(stayName(stay)).toBe("Airbnb · sin nombre");
    expect(stayName({ ...stay, name: "Ana" })).toBe("Ana");
    expect(stayName({ ...stay, channel: "direct" })).toBe("Sin nombre");
    expect(stayHref(stay)).toBe("/app/calendar?month=2026-12");
    expect(stayHref({ ...stay, bookingId: "b" })).toBe("/app/bookings/b");
  });
  it("uses Lima's civil day before formatting the heading", () => {
    const day = todayInLima(new Date("2027-01-01T04:59:00Z"));
    expect(day).toBe("2026-12-31");
    expect(todayTitle(day)).toBe("Hoy · jueves 31 dic");
  });
  it("sorts by movement date, unit, and stable id without mutating input", () => {
    const rows = [{ ...stay, id: "2", unit: "Villa B" }, { ...stay, id: "3" }, stay];
    expect(sortStays(rows).map((s) => s.id)).toEqual(["1", "3", "2"]);
    expect(rows[0].id).toBe("2");
  });
  it("computes each balance in its booking currency using only approved payments", () => {
    const rows = outstandingBalances([
      { ...stay, id: "pen", currency: "PEN", totalCents: 10000, payments: [{ status: "approved", amountCents: 3000 }, { status: "pending_review", amountCents: 2000 }] },
      { ...stay, id: "usd", currency: "USD", totalCents: 5000, payments: [{ status: "approved", amountCents: 1000 }] },
      { ...stay, id: "paid", currency: "USD", totalCents: 1000, payments: [{ status: "approved", amountCents: 1500 }] },
    ]);
    expect(rows.map((r) => [r.currency, r.balanceCents])).toEqual([["PEN", 7000], ["USD", 4000]]);
  });
  it("caps positive balances at ten after sorting and removing paid bookings", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ ...stay, id: String(i).padStart(2, "0"), currency: "PEN" as const, totalCents: i === 0 ? 0 : 100, payments: [] }));
    const result = outstandingBalances(rows.reverse());
    expect(result).toHaveLength(10);
    expect(result.map((s) => s.id)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"]);
  });
});
