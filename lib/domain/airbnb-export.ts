import { stayDetailsSchema } from "./stay-details";
import { formatAirbnbTotal } from "./airbnb-import-view";
export const MAX_AIRBNB_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_AIRBNB_CSV_ROWS = 5000;
const UNKNOWN_FILE = "No reconocemos este archivo. Exporta desde Airbnb → Ganancias → Pagados o Pendientes en CSV";
export class AirbnbCsvError extends Error {}
const formatError = () => new AirbnbCsvError("No se pudo leer el CSV. Exporta de nuevo el archivo de Airbnb en UTF-8.");
const normalizeHeader = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const aliases = {
  type: ["tipo", "type"], code: ["codigo de confirmacion", "confirmation code"],
  status: ["estado de la reservacion", "reservation status"],
  date: ["fecha", "date"], booked: ["fecha de la reservacion", "booking date"],
  start: ["fecha de inicio", "start date"], end: ["fecha de finalizacion", "end date"],
  nights: ["noches", "nights"], name: ["huesped", "guest"], phone: ["contacto", "contact"],
  adults: ["adultos", "adults"], children: ["ninos", "children"],
  listing: ["anuncio", "espacio", "listing"], currency: ["moneda", "currency"],
  amount: ["monto", "amount"], payout: ["total pagado", "ingresos recibidos", "paid out"],
  service: ["tarifa por servicio", "tarifa de servicio", "service fee"],
  fast: ["tarifa de pago rapido", "tarifa por pago rapido", "fast pay fee"],
  gross: ["ingresos brutos", "gross earnings"],
};
// Bank details/reference and every other unneeded column are scanned but never collected.
const wanted = new Set(Object.values(aliases).flat());
const required = ["tipo"];
type Base = { line: number; warnings: string[]; notes: string[] };
export type ExportReservation = Base & {
  kind: "reservation"; code: string; listing: string; start: string; end: string; nights: number;
  guest: { name: string | null; phone: string | null; party: number | null };
  currency: "PEN" | "USD"; grossCents: number; serviceFeeCents: number; fastPayFeeCents: number;
  depositedCents: number; adjustmentCents: number; occurredOn: string; expectedPayoutDate: string | null;
};
export type ExportRow = ExportReservation
  | (Base & { kind: "adjustment" | "cancellation"; code: string; cents: number; currency: "PEN" | "USD"; reason?: string })
  | (Base & { kind: "payout"; cents: number; currency: "PEN" | "USD" })
  | (Base & { kind: "ignored" | "error"; reason: string });
export type AirbnbExport = {
  kind: "pending" | "paid"; rows: ExportRow[]; listings: string[];
  counts: Record<string, number>;
  totals: Record<string, { gross: number; fees: number; deposited: number }>;
  reconciliation: { currency: string; payouts: number; transactions: number; difference: number; message: string }[];
};
/** M/D/YYYY (Airbnb) or YYYY-MM-DD → ISO date, or null when not a real calendar date. */
export function parseAirbnbDate(value: string): string | null {
  const v = value.trim();
  let y: number, m: number, d: number;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (us) { m = Number(us[1]); d = Number(us[2]); y = Number(us[3]); }
  else if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); }
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "1,366.21" / "1366.21" / "-12.5" → integer cents; null if not a plain amount. Empty → 0. */
export function parseAirbnbMoney(value: string): number | null {
  let v = value.replace(/[\s$]|S\/|PEN|USD/gi, "");
  if (v === "") return 0;
  if (v.includes(",") && v.includes(".")) v = v.replace(/,/g, "");
  else if (v.includes(",")) v = /,\d{1,2}$/.test(v) ? v.replace(",", ".") : v.replace(/,/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(v)) return null;
  const negative = v.startsWith("-");
  const [whole, frac = ""] = v.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > 2_000_000_000) return null;
  return negative ? -cents : cents;
}


/** RFC 4180 scanner. Only selected columns are collected after the header. */
function records(text: string): { headers: string[]; rows: Map<string, string>[] } {
  const rows: Map<string, string>[] = [];
  let headers: string[] | null = null;
  let selectedColumns = new Map<number, string>();
  let cells: string[] = [], cell = "", column = 0, quoted = false, closed = false, started = false, nonempty = false;
  const capture = () => headers === null || selectedColumns.has(column);
  const field = () => {
    if (headers === null && column >= 100) throw formatError();
    cells.push(cell); cell = ""; column++; closed = false; started = false;
  };
  const record = () => {
    field();
    if (nonempty) {
      if (!headers) {
        headers = cells.map(normalizeHeader);
        if (new Set(headers).size !== headers.length) throw formatError();
        selectedColumns = new Map(headers.flatMap((h, i) => wanted.has(h) ? [[i, h]] : []));
        const missing = required.filter((h) => !headers!.includes(h));
        if (missing.length) throw new AirbnbCsvError(UNKNOWN_FILE);
      } else {
        if (rows.length >= MAX_AIRBNB_CSV_ROWS) throw new AirbnbCsvError("El archivo supera las 5.000 filas. Exporta un período más corto.");
        const row = new Map<string, string>();
        if (cells.length !== headers.length) row.set("__invalid", "1");
        for (const [i, h] of selectedColumns) row.set(h, cells[i] ?? "");
        rows.push(row);
      }
    }
    cells = []; column = 0; nonempty = false;
  };
  text = text.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { nonempty = true; if (capture()) cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else { if (c.trim()) nonempty = true; if (capture()) cell += c; }
      continue;
    }
    if (c === ",") { field(); }
    else if (c === "\n" || c === "\r") { record(); if (c === "\r" && text[i + 1] === "\n") i++; }
    else if (c === '"' && !started && !closed) { quoted = true; started = true; }
    else {
      if (closed || c === '"') throw formatError();
      started = true; if (c.trim()) nonempty = true;
      if (capture()) cell += c;
    }
  }
  if (quoted) throw formatError();
  record();
  if (!headers) throw new AirbnbCsvError("El archivo está vacío. Selecciona un CSV de reservas de Airbnb.");
  return { headers, rows };
}

/** Pure parser. A bad row never prevents the other reservations being imported. */
export function parseAirbnbExport(text: string, today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" })): AirbnbExport {
  if (new TextEncoder().encode(text).length > MAX_AIRBNB_CSV_BYTES) throw new AirbnbCsvError("El archivo supera 2 MB.");
  const { headers, rows: records_ } = records(text);
  const get = (r: Map<string, string>, field: keyof typeof aliases) => {
    const key = aliases[field].find((h) => headers.includes(h));
    return key ? r.get(key)?.trim() ?? "" : "";
  };
  if (!["code", "start", "end", "gross", "currency", "amount", "listing"].every((f) => {
    const list = Object.entries(aliases).find(([k]) => k === f)?.[1] ?? [];
    return list.some((h) => headers.includes(h));
  })) throw new AirbnbCsvError(UNKNOWN_FILE);
  const kind = aliases.payout.some((h) => headers.includes(h)) || records_.some((r) => normalizeHeader(get(r, "type")) === "payout") ? "paid" : "pending";
  if (kind === "paid" && !records_.length) throw new AirbnbCsvError("El archivo no tiene filas.");
  if (kind === "pending" && records_.some((r) => normalizeHeader(get(r, "type")) !== "reservacion")) throw new AirbnbCsvError(UNKNOWN_FILE);
  const seen = new Set<string>();
  const limit = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`;
  const date = (raw: string) => { const d = parseAirbnbDate(raw); return d && d >= "2015-01-01" && d <= limit ? d : null; };
  const rows: ExportRow[] = records_.map((r, index): ExportRow => {
    const base = { line: index + 2, warnings: [] as string[], notes: [] as string[] };
    const error = (reason: string): ExportRow => ({ ...base, kind: "error", reason });
    const ignored = (reason: string): ExportRow => ({ ...base, kind: "ignored", reason });
    if (r.has("__invalid")) return error("La cantidad de columnas no coincide con el encabezado.");
    const rawType = normalizeHeader(get(r, "type"));
    const type = rawType === "comision de cancelacion" ? "tarifa de cancelacion" : rawType === "reembolso de comision por cancelacion" ? "reembolso de la tarifa de cancelacion" : rawType;
    if (type === "reservacion" && /cancel/i.test(get(r, "status"))) return ignored("Reservación cancelada");
    if (!["reservacion", "payout", "ajuste", "tarifa de cancelacion", "reembolso de la tarifa de cancelacion"].includes(type)) return ignored(`Tipo "${get(r, "type").slice(0, 100)}" no se importa`);
    const currency = get(r, "currency").toUpperCase();
    if (type === "payout") {
      if (!currency) return ignored("Pago sin moneda");
      if (currency !== "PEN" && currency !== "USD") return error("Moneda no soportada: solo PEN o USD.");
      const cents = parseAirbnbMoney(get(r, "payout") || get(r, "amount"));
      if (cents === 0) return ignored("Pago de S/ 0 (sin efecto)");
      return cents !== null && cents > 0 ? { ...base, kind: "payout", currency, cents } : error("Total pagado inválido.");
    }
    if (currency !== "PEN" && currency !== "USD") return error("Moneda no soportada: solo PEN o USD.");
    const code = get(r, "code");
    if (!/^HM[A-Z0-9]{6,18}$/.test(code)) return error("Código de confirmación inválido.");
    const amount = parseAirbnbMoney(get(r, "amount"));
    if (type !== "reservacion") {
      if (amount === null || (type === "ajuste" ? amount >= 0 : type === "tarifa de cancelacion" ? amount >= 0 : amount <= 0)) return error("Monto de ajuste o cancelación inválido.");
      return { ...base, kind: type === "ajuste" ? "adjustment" : "cancellation", code, cents: amount, currency };
    }
    if (seen.has(code)) return error("Código repetido en el archivo.");
    seen.add(code);
    const start = date(get(r, "start")), end = date(get(r, "end"));
    if (!start || !end || end <= start) return error("Fechas de estancia inválidas o fuera del rango permitido.");
    const nights = (Date.parse(end) - Date.parse(start)) / 86400000;
    if (nights > 365) return error("La estadía supera 365 noches.");
    if (!/^\d+$/.test(get(r, "nights")) || Number(get(r, "nights")) !== nights) return error("Noches no coincide con las fechas de la estadía.");
    const occurredOn = date(get(r, "date"));
    if (!occurredOn) return error("Fecha del movimiento inválida o fuera del rango permitido.");
    const booked = get(r, "booked");
    if (booked && !date(booked)) base.warnings.push("Fecha de reservación ilegible");
    if (booked && date(booked) && date(booked)! > start) base.warnings.push("La fecha de la reservación es posterior al inicio.");
    const gross = parseAirbnbMoney(get(r, "gross")), service = parseAirbnbMoney(get(r, "service")), fast = parseAirbnbMoney(get(r, "fast"));
    if (gross === null || gross <= 0 || service === null || fast === null || service < 0 || fast < 0 || service + fast >= gross || amount === null || amount <= 0 || amount > gross) return error("Montos inválidos: revisa bruto, comisiones y depositado.");
    if (Math.abs(amount - (gross - service - fast)) > 1) base.warnings.push(`Lo depositado no cuadra con bruto − comisión: se registra lo depositado (${formatAirbnbTotal(amount, currency)})`);
    const name = stayDetailsSchema.shape.name.safeParse(get(r, "name"));
    const phone = stayDetailsSchema.shape.phone.safeParse(get(r, "phone"));
    const adults = get(r, "adults"), children = get(r, "children");
    const sum = /^\d+$/.test(adults) && /^\d+$/.test(children) ? Number(adults) + Number(children) : 0;
    const guest = { name: name.success ? name.data : null, phone: phone.success ? phone.data : null, party: sum >= 1 && sum <= 50 ? sum : null };
    if (!guest.name) base.notes.push("sin nombre");
    if (!guest.phone) base.notes.push("sin teléfono");
    if (!guest.party) base.notes.push("sin cantidad de huéspedes");
    const listing = get(r, "listing");
    if (!listing || listing.length > 1000) return error("Anuncio vacío o demasiado largo.");
    return { ...base, kind: "reservation", code, listing, start, end, nights, guest, currency,
      grossCents: gross, serviceFeeCents: service, fastPayFeeCents: fast, depositedCents: amount, adjustmentCents: 0,
      occurredOn, expectedPayoutDate: kind === "pending" ? occurredOn : null };
  });
  const reservations = new Map(rows.flatMap((r) => r.kind === "reservation" ? [[r.code, r] as const] : []));
  const cancellationGroups = new Map<string, Extract<ExportRow, { kind: "adjustment" | "cancellation" }>[]>();
  rows.forEach((r, i) => {
    if (r.kind === "cancellation") { const key = `${r.code}:${r.currency}`; cancellationGroups.set(key, [...(cancellationGroups.get(key) ?? []), r]); }
    if (r.kind !== "adjustment") return;
    const reservation = reservations.get(r.code);
    if (!reservation || reservation.currency !== r.currency) { rows[i] = { line: r.line, warnings: [], notes: [], kind: "error", reason: "Ajuste de una reserva que no está en este archivo: revísalo a mano" }; return; }
    reservation.adjustmentCents += r.cents;
    reservation.depositedCents += r.cents;
    reservation.notes.push(`Ajuste −${formatAirbnbTotal(-r.cents, r.currency)}`);
    r.reason = "Incluido en la reserva";
  });
  rows.forEach((r, i) => {
    if (r.kind === "reservation" && r.depositedCents <= 0) rows[i] = { line: r.line, warnings: r.warnings, notes: r.notes, kind: "error", reason: "El ajuste deja la reserva en cero o negativo: revísalo a mano" };
    if (r.kind === "cancellation") {
      const sum = cancellationGroups.get(`${r.code}:${r.currency}`)!.reduce((a, b) => a + b.cents, 0);
      rows[i] = { line: r.line, warnings: [], notes: [], kind: sum === 0 ? "ignored" : "error", reason: sum === 0 ? "Cancelación sin costo" : "Cargo de cancelación: revísalo a mano" };
    }
  });
  // Folded adjustments are already included in valid reservations. Cancellation pairs net to zero;
  // errored transactions are excluded, so the reconciliation explains incomplete sums.
  const transactions: Record<string, number> = {}, payouts: Record<string, number> = {};
  for (const r of rows) {
    if (r.kind === "payout") payouts[r.currency] = (payouts[r.currency] ?? 0) + r.cents;
    else if (r.kind === "reservation") transactions[r.currency] = (transactions[r.currency] ?? 0) + r.depositedCents;
  }
  const transactionErrors = rows.filter((r, i) => r.kind === "error" && normalizeHeader(get(records_[i], "type")) !== "payout").length;
  const counts: Record<string, number> = {}, totals: AirbnbExport["totals"] = {};
  for (const r of rows) {
    counts[r.kind] = (counts[r.kind] ?? 0) + 1;
    if (r.kind !== "reservation") continue;
    const total = totals[r.currency] ??= { gross: 0, fees: 0, deposited: 0 };
    total.gross += r.grossCents; total.fees += r.serviceFeeCents + r.fastPayFeeCents; total.deposited += r.depositedCents;
  }
  return { kind, rows, counts, totals, listings: [...new Set(rows.flatMap((r) => r.kind === "reservation" ? [r.listing] : []))].sort(),
    reconciliation: kind === "pending" ? [] : [...new Set([...Object.keys(transactions), ...Object.keys(payouts)])].map((currency) => {
      const difference = (payouts[currency] ?? 0) - (transactions[currency] ?? 0);
      return { currency, payouts: payouts[currency] ?? 0, transactions: transactions[currency] ?? 0, difference,
        message: difference === 0 ? "Los depósitos cuadran" : transactionErrors ? `Diferencia de ${formatAirbnbTotal(Math.abs(difference), currency)}: hay ${transactionErrors} filas con error que no entran en la suma` : `Diferencia de ${formatAirbnbTotal(Math.abs(difference), currency)} (el archivo puede incluir pagos de otro período)` };
    }) };
}

