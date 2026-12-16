import { z } from "zod";
import { daysBetween } from "./dates";
import { MANUAL_METHODS, PRICING_ERROR_MESSAGE, parseMoneyToCents } from "./manual-booking";

// A booking registered from the owner calendar (SD-1137, ADR 0020). Pure: input validation, money parsing and error mapping.
// Everything but the dates and the party size is optional. The database prices the stay and is the authority on availability, owner-only
// access and payment limits; the only amount the owner may send is the total they AGREED (never a price for a guest).

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).refine((v) => !CONTROL.test(v.replace(/[\n\r\t]/g, " ")), "invalid").nullable());

/** Same bounds as the database (create_calendar_booking): a stay of up to 90 nights and an agreed total of up to 1 000 000.00. */
export const MAX_CALENDAR_BOOKING_NIGHTS = 90;
export const MAX_AGREED_TOTAL_CENTS = 100_000_000;

/** "0", "250", "250.5", "250,50" → cents. Unlike a payment, an agreed total may be zero (a free stay). Anything else is null. */
export function parseAgreedTotalToCents(value: string): number | null {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
}

export const calendarBookingSchema = z.object({
  replaceBlockId: z.uuid().optional(),
  channel: z.enum(["direct", "airbnb", "booking", "other"]).default("direct"),
  channelRef: z.preprocess(blankToNull,
    z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/).nullable()).optional().transform((v) => v ?? null),
  unitId: z.uuid(),
  checkIn: z.iso.date(),
  checkOut: z.iso.date(),
  guests: z.coerce.number().int().min(1).max(50),
  name: optionalText(200),
  email: z.preprocess(blankToNull, z.string().trim().toLowerCase().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/).nullable()),
  phone: z.preprocess(blankToNull, z.string().trim().regex(/^[0-9+() -]{5,30}$/).nullable()),
  lang: z.enum(["es", "en"]),
  // Blank = "let the system price it". A value = the total the owner agreed with the guest.
  agreedTotal: z.preprocess(blankToNull, z.string().transform((v, ctx) => {
    const cents = parseAgreedTotalToCents(v);
    if (cents === null || cents > MAX_AGREED_TOTAL_CENTS) ctx.addIssue({ code: "custom", message: "amount" });
    return cents ?? 0;
  }).nullable()),
  paid: z.preprocess(blankToNull, z.string().transform((v, ctx) => {
    const cents = parseMoneyToCents(v);
    if (cents === null) ctx.addIssue({ code: "custom", message: "amount" });
    return cents ?? 0;
  }).nullable()),
  method: z.preprocess(blankToNull, z.enum(MANUAL_METHODS).nullable()),
  reference: optionalText(200),
  fxRate: z.preprocess(blankToNull, z.string().trim().transform((v, ctx) => {
    const n = Number(v.replace(",", "."));
    if (!/^\d{1,2}(?:[.,]\d{1,4})?$/.test(v) || !(n > 0 && n < 100)) ctx.addIssue({ code: "custom", message: "fx" });
    return n;
  }).nullable()),
  // One id per form for the booking and one for its payment: a retry after a lost answer replays instead of duplicating or charging twice.
  bookingId: z.uuid(),
  paymentId: z.uuid(),
  note: optionalText(500),
  remindOn: z.preprocess(blankToNull, z.iso.date().nullable()),
}).refine((v) => v.checkOut > v.checkIn && daysBetween(v.checkIn, v.checkOut) <= MAX_CALENDAR_BOOKING_NIGHTS, { path: ["checkOut"], message: "dates" })
  .refine((v) => v.paid === null || v.agreedTotal === null || v.paid <= v.agreedTotal, { path: ["paid"], message: "paid" })
  .refine((v) => v.paid === null || v.method !== null, { path: ["method"], message: "method" });
export type CalendarBookingInput = z.output<typeof calendarBookingSchema>;

export const calendarBookingResultSchema = z.union([
  z.object({
    ok: z.literal(true), booking_id: z.uuid(), total_cents: z.number().int(), quoted_total_cents: z.number().int().nullable(),
    paid_cents: z.number().int(), currency: z.enum(["PEN", "USD"]), replayed: z.boolean().optional(),
  }),
  z.object({ ok: z.literal(false), error: z.string().max(40) }),
]);

/** Screen messages (Spanish) for the RPC outcomes. Never the database text. */
export function calendarBookingError(code: string | undefined): string {
  switch (code) {
    case "PGRST202":
    case "42883":
      return "Esta opción estará disponible en unos minutos; registra la reserva como Directo o inténtalo luego.";
    case "42501":
      return "Solo el dueño puede registrar reservas, o la unidad no existe.";
    case "23P01":
      return "Esas fechas ya están ocupadas en esa unidad. Actualiza el calendario.";
    case "22023":
      return "Revisa los datos: fechas desde ayer, hasta 90 noches, correo válido, que lo pagado no supere el total y, si es tu primer cobro en dólares, el tipo de cambio.";
    default:
      return "No se pudo registrar la reserva. Inténtalo de nuevo en unos minutos.";
  }
}

export function calendarBookingPricingError(code: string): string {
  if (code === "MISSING_RATE") return "Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.";
  return PRICING_ERROR_MESSAGE[code] ?? calendarBookingError(undefined);
}
