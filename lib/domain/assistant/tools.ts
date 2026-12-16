import { z } from "zod";
import { daysBetween, isIsoDate } from "../dates";
import { calendarBookingSchema } from "../calendar-booking";
import { MANUAL_METHODS } from "../manual-booking";

export const rangeSchema = z
  .strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    (v) => isIsoDate(v.from) && isIsoDate(v.to) && v.to >= v.from && daysBetween(v.from, v.to) < 62,
    "El rango admite hasta 62 días.",
  );
// Nullable fields are required in the wire schema, as required by strict tool use.
export const draftSchema = z
  .strictObject({
    channel: z.enum(["direct", "airbnb", "booking", "other"]).nullable(),
    channelRef: z.string().nullable(),
    unitId: z.uuid(),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    guests: z.number().int().min(1).max(50),
    name: z.string().max(200).nullable(),
    phone: z.string().max(30).nullable(),
    agreedTotal: z.string().max(12).nullable(),
    paid: z.string().max(12).nullable(),
    method: z.enum(MANUAL_METHODS).nullable(),
    note: z.string().max(500).nullable(),
  })
  .superRefine((v, ctx) => {
    if (!isIsoDate(v.checkIn) || !isIsoDate(v.checkOut)) {
      ctx.addIssue({ code: "custom", path: ["checkOut"], message: "Fechas inválidas." });
      return;
    }
    const parsed = calendarBookingSchema.safeParse(
      draftFormValues(v, "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"),
    );
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({ code: "custom", path: issue.path, message: "Revisa los datos de la reserva." });
      }
    }
  });
export type DraftInput = z.infer<typeof draftSchema>;
export function draftFormValues(v: DraftInput, bookingId: string, paymentId: string): Record<string, string> {
  return {
    channel: v.channel ?? "direct",
    channelRef: v.channelRef ?? "",
    unitId: v.unitId,
    checkIn: v.checkIn,
    checkOut: v.checkOut,
    guests: String(v.guests),
    name: v.name ?? "",
    phone: v.phone ?? "",
    agreedTotal: v.agreedTotal ?? "",
    paid: v.paid ?? "",
    method: v.method ?? "",
    note: v.note ?? "",
    email: "",
    lang: "es",
    reference: "",
    fxRate: "",
    remindOn: "",
    bookingId,
    paymentId,
  };
}
export const toolSchemas = {
  list_stays: rangeSchema.safeExtend({ unitId: z.uuid().nullable() }),
  get_balances: z.strictObject({}),
  get_reminders: rangeSchema,
  list_units: z.strictObject({}),
  draft_booking: draftSchema,
};
export const toolNameSchema = z.enum([
  "list_stays",
  "get_balances",
  "get_reminders",
  "list_units",
  "draft_booking",
]);
const descriptions = {
  list_stays:
    "Consulta llegadas, salidas y huéspedes alojados. Rango inclusivo de hasta 62 días; unitId null = todas.",
  get_balances: "Reservas directas confirmadas con saldo pendiente, en céntimos y con moneda.",
  get_reminders: "Recordatorios del alojamiento en el rango inclusivo indicado.",
  list_units: "Unidades disponibles para reservar: id, nombre y capacidad.",
  draft_booking: [
    "Prepara una reserva sin guardarla.",
    "Importes como texto decimal en soles o moneda de la unidad, nunca céntimos.",
    "Campos opcionales: null. El dueño debe confirmar la tarjeta.",
    "Usa channel airbnb, booking u other solo si el dueño menciona ese canal; de lo contrario null o direct.",
    "Completa channelRef solo si el dueño proporciona un código de reserva; de lo contrario null.",
  ].join(" "),
};
const unsupportedKeys = new Set([
  "$schema",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "uniqueItems",
  "contains",
  "minContains",
  "maxContains",
  "prefixItems",
  "unevaluatedItems",
]);
const schemaRecord = z.record(z.string(), z.unknown());
const wireSchema = z.object({
  type: z.literal("object"),
  properties: schemaRecord,
  required: z.array(z.string()),
  additionalProperties: z.literal(false),
}).catchall(z.unknown());

/** Provider wire constraints differ from local Zod validation, which remains unchanged. */
export function sanitizeToolSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeToolSchema);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  const entries = Object.entries(schemaRecord.parse(value));
  const clean = Object.fromEntries(
    entries
      .filter(([key]) => !unsupportedKeys.has(key))
      .map(([key, item]) => [key, sanitizeToolSchema(item)]),
  );
  if (clean.type === "object") {
    const properties = schemaRecord.parse(clean.properties ?? {});
    clean.properties = properties;
    clean.additionalProperties = false;
    clean.required = Object.keys(properties);
  }
  return clean;
}

export const assistantTools = toolNameSchema.options.map((name) => {
  const json = z.toJSONSchema(toolSchemas[name], { unrepresentable: "any" });
  return {
    name,
    description: descriptions[name],
    strict: true,
    input_schema: wireSchema.parse(sanitizeToolSchema(json)),
  };
});
