import { z } from "zod";
import { addDays, todayInLima } from "./dates";
import { bookingDate, bookingGuests, bookingEmail, bookingPhone, optionalText, blankToNull, validateBookingDates, MAX_BOOKING_NIGHTS, MAX_GUEST_NAME, MAX_BOOKING_NOTE, MAX_PAYMENT_REFERENCE, INVALID_BOOKING_MESSAGE, type BookingFieldErrors } from "./booking-validation";
import { MANUAL_METHODS, PRICING_ERROR_MESSAGE } from "./manual-booking";

// A booking registered from the owner calendar (SD-1137, ADR 0020). Pure: input validation, money parsing and error mapping.
// Everything but the dates and the party size is optional. The database prices the stay and is the authority on availability, owner-only
// access and payment limits; the only amount the owner may send is the total they AGREED (never a price for a guest).

/** Same bounds as the database (create_calendar_booking): a stay of up to 90 nights and an agreed total of up to 1 000 000.00. */
export const MAX_CALENDAR_BOOKING_NIGHTS = MAX_BOOKING_NIGHTS;
export const MAX_AGREED_TOTAL_CENTS = 100_000_000;

/** Keep at least one night inside the block; expired blocks retain their dates for an honest validation error. */
export function conversionCheckIn(start: string, end: string, today: () => string = todayInLima): string {
  const yesterday = addDays(today(), -1);
  if (yesterday > addDays(end, -1)) return start;
  return start > yesterday ? start : yesterday;
}

/** "0", "250", "250.5", "250,50" → cents. Unlike a payment, an agreed total may be zero (a free stay). Anything else is null. */
export function parseAgreedTotalToCents(value: string): number | null {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
}

export function createCalendarBookingSchema(context: { today?: () => string; suggested?: number | null; currency?: "PEN" | "USD"; lastFxRate?: number | null; block?: { start: string; end: string; unitId: string } } = {}) {
  return z.object({
    replaceBlockId: z.uuid({ error: "No se pudo identificar el bloqueo; cierra y vuelve a abrir el panel" }).optional(),
    channel: z.enum(["direct", "airbnb", "booking", "other"]).default("direct"),
    channelRef: z.preprocess(blankToNull,
      z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, "El código debe tener entre 3 y 40 letras, números o guiones").nullable()).optional().transform((v) => v ?? null),
    unitId: z.uuid({ error: "No se pudo identificar la unidad; cierra y vuelve a abrir el panel" }),
    checkIn: bookingDate,
    checkOut: bookingDate,
    guests: bookingGuests,
    name: optionalText(MAX_GUEST_NAME, "Nombre"),
    email: bookingEmail,
    phone: z.preprocess(blankToNull, bookingPhone.nullable()),
    lang: z.enum(["es", "en"], { error: "No se pudo identificar el idioma; cierra y vuelve a abrir el panel" }),
    // Blank = "let the system price it". A value = the total the owner agreed with the guest.
    agreedTotal: z.preprocess(blankToNull, z.string().transform((v, ctx) => {
      const cents = parseAgreedTotalToCents(v);
      if (cents === null || cents > MAX_AGREED_TOTAL_CENTS) ctx.addIssue({ code: "custom", message: "Escribe un total entre 0 y 1 000 000.00" });
      return cents ?? 0;
    }).nullable()),
    paid: z.preprocess(blankToNull, z.string().transform((v, ctx) => {
      const cents = parseAgreedTotalToCents(v);
      if (cents === null) ctx.addIssue({ code: "custom", message: "Escribe un monto desde 0 con hasta dos decimales" });
      return cents ?? 0;
    }).nullable()),
    method: z.preprocess(blankToNull, z.enum(MANUAL_METHODS, { error: "Elige un medio de pago manual; Mercado Pago no está permitido" }).nullable()),
    reference: optionalText(MAX_PAYMENT_REFERENCE, "Referencia"),
    fxRate: z.preprocess(blankToNull, z.string().trim().transform((v, ctx) => {
      const n = Number(v.replace(",", "."));
      if (!/^\d{1,2}(?:[.,]\d{1,4})?$/.test(v) || !(n > 0 && n < 100)) ctx.addIssue({ code: "custom", message: "El tipo de cambio debe ser mayor que 0 y menor que 100, con hasta cuatro decimales" });
      return n;
    }).nullable()),
    // One id per form for the booking and one for its payment: a retry after a lost answer replays instead of duplicating or charging twice.
    bookingId: z.uuid({ error: "No se pudo identificar la reserva; cierra y vuelve a abrir el panel" }),
    paymentId: z.uuid({ error: "No se pudo identificar el pago; cierra y vuelve a abrir el panel" }),
    note: optionalText(MAX_BOOKING_NOTE, "Nota"),
    remindOn: z.preprocess(blankToNull, z.iso.date({ error: "Escribe una fecha válida" }).nullable()),
  }).superRefine((v, ctx) => {
    validateBookingDates(v, ctx, context.today ?? todayInLima);
    if (context.block) {
      if (v.unitId !== context.block.unitId) ctx.addIssue({ code: "custom", path: ["unitId"], message: "La unidad del bloqueo no coincide; cierra y vuelve a abrir el panel" });
      if (v.checkIn < context.block.start) ctx.addIssue({ code: "custom", path: ["checkIn"], message: "La entrada debe quedar dentro del bloqueo" });
      if (v.checkOut > context.block.end) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "La salida debe quedar dentro del bloqueo" });
    }
    for (const [field, message] of Object.entries(calendarPaymentFieldErrors(v, context))) {
      ctx.addIssue({ code: "custom", path: [field], message });
    }
  });
}
/** Context is trusted server data or a display-only suggestion; it never becomes an RPC amount. */
export function calendarPaymentFieldErrors(
  v: { agreedTotal: number | null; paid: number | null; method: string | null; fxRate: number | null },
  context: { suggested?: number | null; currency?: "PEN" | "USD"; lastFxRate?: number | null },
): BookingFieldErrors {
  const errors: BookingFieldErrors = {};
  // Nightly suggestions exclude fees and extra guests; only an agreed total can bound the payment here.
  const total = v.agreedTotal;
  if (v.paid !== null && total != null && v.paid > total) errors.paid = "Lo pagado no puede superar el precio total";
  if (v.paid !== null && v.paid > 0 && !v.method) errors.method = "Elige cómo pagó el huésped";
  if (v.paid !== null && v.paid > 0 && context.currency === "USD" && !v.fxRate && context.lastFxRate === null) errors.fxRate = "Indica el tipo de cambio para tu primer cobro en dólares";
  return errors;
}
export const calendarBookingSchema = createCalendarBookingSchema();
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
      return INVALID_BOOKING_MESSAGE;
    default:
      return "No se pudo registrar la reserva. Inténtalo de nuevo en unos minutos.";
  }
}

export function calendarBookingPricingError(code: string): string {
  if (code === "MISSING_RATE") return "Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.";
  return PRICING_ERROR_MESSAGE[code] ?? calendarBookingError(undefined);
}
