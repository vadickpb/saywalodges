import { z } from "zod";
import { addDays, daysBetween, isIsoDate, todayInLima } from "./dates";

export const MAX_BOOKING_NIGHTS = 90;
export const MAX_BOOKING_ADVANCE_DAYS = 731;
export const MAX_BOOKING_GUESTS = 50;
export const MAX_GUEST_NAME = 200;
export const MAX_BOOKING_EMAIL = 254;
export const MAX_BOOKING_NOTE = 500;
export const MAX_PAYMENT_REFERENCE = 200;
export const INVALID_BOOKING_MESSAGE = "No se pudo guardar: algún dato no es válido. Revisa fechas, teléfono, correo y montos.";
export const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;
// A blank OR absent field is "not provided": forms omit inputs that do not apply (e.g. the exchange rate when the property is in soles).
export const blankToNull = (v: unknown) => v === undefined || (typeof v === "string" && v.trim() === "" && !CONTROL.test(v)) ? null : v;
export const cleanText = (max: number, label: string, normalizeWhitespace = true) => z.string()
  .overwrite((v) => normalizeWhitespace ? v.replace(/[\n\r\t]/g, " ") : v)
  .refine((v) => !CONTROL.test(v), `${label}: elimina los caracteres de control o invisibles`)
  .trim().refine((v) => [...v].length <= max, `${label}: máximo ${max} caracteres`);
export const optionalText = (max: number, label: string) => z.preprocess(blankToNull, cleanText(max, label).nullable());
export const bookingEmail = z.preprocess((v) => blankToNull(v ?? null), cleanText(MAX_BOOKING_EMAIL, "Correo", false)
  .toLowerCase().regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Escribe un correo válido").nullable());
export const bookingPhone = z.string().trim().regex(/^([0-9+() -]{5,30})?$/, "El teléfono debe tener entre 5 y 30 caracteres: solo números, +, paréntesis, espacios o guiones");
export const bookingGuests = z.coerce.number().int("Indica un número entero de huéspedes").min(1, "Debe haber al menos 1 huésped").max(MAX_BOOKING_GUESTS, "Máximo 50 huéspedes");
export const bookingDate = z.string().refine(isIsoDate, "Escribe una fecha válida");
export function validateBookingDates(v: { checkIn: string; checkOut: string }, ctx: z.RefinementCtx, today: () => string = todayInLima) {
  if (!isIsoDate(v.checkIn) || !isIsoDate(v.checkOut)) return;
  const day = today();
  if (v.checkIn < addDays(day, -1)) ctx.addIssue({ code: "custom", path: ["checkIn"], message: "La entrada no puede ser anterior a ayer: elige desde ayer en adelante" });
  if (v.checkOut <= v.checkIn) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "La salida debe ser posterior a la entrada" });
  if (daysBetween(v.checkIn, v.checkOut) > MAX_BOOKING_NIGHTS) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "La estancia no puede superar 90 noches" });
  if (v.checkOut > addDays(day, MAX_BOOKING_ADVANCE_DAYS)) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "La salida no puede ser posterior a 731 días desde hoy" });
}
/** Multiple issues for a field are newline-separated; summaries render each as its own item. */
export type BookingFieldErrors = Record<string, string>;
export function bookingFieldErrors(error: z.ZodError): BookingFieldErrors {
  const fields = new Map<string, string>();
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "_form";
    // Keep multiple issues on the same field, including root issues.
    fields.set(field, [fields.get(field), issue.message].filter(Boolean).join("\n"));
  }
  return Object.fromEntries(fields);
}

/** Errors without a rendered control must still be shown at form level. */
export function unrenderedBookingErrors(errors: BookingFieldErrors, renderedFields: readonly string[]): BookingFieldErrors {
  return Object.fromEntries(Object.entries(errors).filter(([field]) => !renderedFields.includes(field)));
}

const BOOKING_FIELD_LABELS: Record<string, string> = {
  unitId: "Unidad", checkIn: "Llegada", checkOut: "Salida", guests: "Huéspedes", name: "Nombre",
  email: "Correo", phone: "Teléfono", lang: "Idioma", channel: "Canal", channelRef: "Código de reserva",
  agreedTotal: "Precio total acordado", paid: "Monto pagado", method: "Cómo pagó", reference: "Referencia",
  fxRate: "Tipo de cambio", note: "Nota", remindOn: "Recordatorio", replaceBlockId: "Bloqueo",
  bookingId: "Reserva", paymentId: "Pago",
};

export function bookingErrorSummary(errors: BookingFieldErrors, renderedFields: readonly string[], labels: Record<string, string> = {}) {
  const unrendered = unrenderedBookingErrors(errors, renderedFields);
  return Object.entries(errors).flatMap(([field, messages]) => messages.split("\n").map((message) => {
    const label = Object.hasOwn(labels, field) ? labels[field] : Object.hasOwn(BOOKING_FIELD_LABELS, field) ? BOOKING_FIELD_LABELS[field] : undefined;
    const text = field === "checkIn" && label === "Llegada" ? message.replace(/^La entrada\b/u, "La llegada") : message;
    const beginning = text.replace(/^(?:El|La|Los|Las) /u, "").toLocaleLowerCase("es");
    const alreadyLabeled = label && (beginning === label.toLocaleLowerCase("es")
      || [" ", ":"].some((separator) => beginning.startsWith(`${label.toLocaleLowerCase("es")}${separator}`)));
    return { field, message: label && !alreadyLabeled ? `${label}: ${text}` : text,
      focusable: !Object.hasOwn(unrendered, field) };
  }));
}

/** A validation instruction is only useful when accompanied by actual issues. */
export function bookingFailureMessage(error: string, errors: BookingFieldErrors | undefined, fallback: string): string {
  return !error.trim() || (/^Revisa los datos marcados[.:]?$/u.test(error.trim()) && !Object.keys(errors ?? {}).length)
    ? fallback : error;
}
// Only fixed schema keys reach logs; never caller-provided keys or values.
const BOOKING_FIELDS = ["unitId", "checkIn", "checkOut", "guests", "name", "email", "phone", "lang", "channel", "channelRef", "agreedTotal", "paid", "method", "reference", "fxRate", "note", "remindOn", "bookingId", "paymentId", "replaceBlockId"] as const;
export function nonEmptyBookingFields(input: object): string {
  return BOOKING_FIELDS.filter((key) => { const value = Reflect.get(input, key); return value !== null && value !== undefined && value !== ""; }).join(",");
}
