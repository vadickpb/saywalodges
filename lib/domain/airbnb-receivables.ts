import type { AirbnbExport, ExportReservation } from "./airbnb-export";

export type AirbnbReceivable = {
  refCode: string; unitId: string | null; stayStart: string; stayEnd: string;
  currency: "PEN" | "USD"; netCents: number; expectedOn: string | null;
};
export type AirbnbPaid = { ref: string | null; currency: "PEN" | "USD"; cents: number; occurredOn: string };

/** Dates are civil dates in Lima; paid references cover all years. */
export function summarizeAirbnb(receivables: AirbnbReceivable[], paid: AirbnbPaid[], today: string) {
  const paidRefs = new Set(paid.map((p) => p.ref));
  const pending = receivables.filter((r) => !paidRefs.has(`airbnb:${r.refCode}`)).map((r) => ({
    ...r, overdue: r.expectedOn !== null && r.expectedOn < today,
  }));
  const currencies: ("PEN" | "USD")[] = ["PEN", "USD"];
  return {
    pending,
    totals: currencies.map((currency) => {
      const rows = pending.filter((r) => r.currency === currency);
      const yearPaid = paid.filter((p) => p.currency === currency && p.occurredOn.slice(0, 4) === today.slice(0, 4));
      return { currency, pendingCents: rows.reduce((s, r) => s + r.netCents, 0), pendingCount: rows.length,
        nextOn: rows.flatMap((r) => r.expectedOn ? [r.expectedOn] : []).sort()[0] ?? null,
        paidCents: yearPaid.reduce((s, r) => s + r.cents, 0), paidCount: yearPaid.length };
    }),
  };
}

export function airbnbDateLabel(iso: string | null, withYear = false): string {
  if (!iso) return "sin fecha";
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}/${month}${withYear ? `/${year}` : ""}`;
}

/** The import result follows the same paid-ref exclusion as the finance card. */
export function summarizePendingImport(reservations: ExportReservation[], paidRefs: (string | null)[]) {
  const paid = new Set(paidRefs);
  const rows = reservations.filter((r) => !paid.has(`airbnb:${r.code}`));
  const totals: AirbnbExport["totals"] = {};
  for (const r of rows) {
    const total = totals[r.currency] ??= { gross: 0, fees: 0, deposited: 0 };
    total.gross += r.grossCents; total.fees += r.serviceFeeCents + r.fastPayFeeCents; total.deposited += r.depositedCents;
  }
  return { pending: rows.map((r) => ({ code: r.code, date: r.expectedPayoutDate, currency: r.currency })), totals };
}
