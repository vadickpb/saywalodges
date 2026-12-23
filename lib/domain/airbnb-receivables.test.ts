import { describe, expect, it } from "vitest";
import { airbnbDateLabel, summarizeAirbnb, summarizePendingImport, type AirbnbReceivable } from "./airbnb-receivables";
import { parseAirbnbExport } from "./airbnb-export";
import { exportFixture, pendingHeader } from "./airbnb-export.fixtures";
import { todayInLima } from "./finance-view";

const row: AirbnbReceivable = { refCode: "HMTEST01", unitId: null, stayStart: "2026-12-20", stayEnd: "2026-12-22", currency: "PEN", netCents: 12345, expectedOn: "2026-12-23" };
describe("Airbnb overview", () => {
  it("excludes already paid reservations from the import result and sums remaining cents", () => {
    const parsed = parseAirbnbExport(exportFixture(pendingHeader, [{}, { "Código de confirmación": "HMTEST9999", Moneda: "USD" }]), "2026-12-23");
    const rows = parsed.rows.flatMap((r) => r.kind === "reservation" ? [r] : []);
    expect(summarizePendingImport(rows, ["airbnb:HMTEST1234"])).toEqual({ pending: [{ code: "HMTEST9999", date: "2026-12-01", currency: "USD" }], totals: { USD: { gross: 10000, fees: 1500, deposited: 8500 } } });
    expect(summarizePendingImport([], [])).toEqual({ pending: [], totals: {} });
  });
  it("totals currencies separately, finds next payout and marks only past dates overdue", () => {
    const result = summarizeAirbnb([row, { ...row, refCode: "HMTEST02", expectedOn: "2026-12-22" }, { ...row, refCode: "HMTEST03", currency: "USD", expectedOn: null }], [], "2026-12-23");
    expect(result.totals).toEqual([
      { currency: "PEN", pendingCents: 24690, pendingCount: 2, nextOn: "2026-12-22", paidCents: 0, paidCount: 0 },
      { currency: "USD", pendingCents: 12345, pendingCount: 1, nextOn: null, paidCents: 0, paidCount: 0 },
    ]);
    expect(result.pending.map((r) => r.overdue)).toEqual([false, true, false]);
  });
  it("excludes paid refs from every year and counts only this Lima year as paid", () => {
    const result = summarizeAirbnb([row], [
      { ref: "airbnb:HMTEST01", currency: "PEN", cents: 100, occurredOn: "2025-12-31" },
      { ref: "airbnb:HMTEST02", currency: "USD", cents: 250, occurredOn: "2026-01-01" },
    ], todayInLima(new Date("2027-01-01T04:59:00Z")));
    expect(result.pending).toEqual([]);
    expect(result.totals[0].paidCents).toBe(0);
    expect(result.totals[1].paidCents).toBe(250);
    expect(result.totals[1].paidCount).toBe(1);
  });
  it("handles empty lists and formats dates without timezone shifts", () => {
    expect(summarizeAirbnb([], [], "2026-12-23").totals.every((t) => t.nextOn === null && t.pendingCount === 0)).toBe(true);
    expect(airbnbDateLabel("2026-12-23", true)).toBe("23/12/2026");
    expect(airbnbDateLabel("2026-12-23")).toBe("23/12");
    expect(airbnbDateLabel(null)).toBe("sin fecha");
  });
});
