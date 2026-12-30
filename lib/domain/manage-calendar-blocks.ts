import { z } from "zod";
import { blockReasonSchema, parseCalendarPeriod, type CalendarBlock } from "./calendar";
import { icalEventUid, icalStayKey } from "./stay-details";
import { BLOCK_REASONS } from "./stay-kind";

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;
const text = (max: number) => z.string().trim().max(max).refine((value) => !CONTROL.test(value));
export const updateManualBlockNoteSchema = z.object({ id: z.uuid(), note: text(500), reason: blockReasonSchema.optional() });
export const cancelBookingFromCalendarSchema = z.object({ bookingId: z.uuid(), reason: text(200).default("") });
export const MANAGE_UNAVAILABLE = "Esta opción estará disponible en unos minutos. Inténtalo luego.";

export const calendarOriginRowSchema = z.object({
  id: z.uuid(), unit_id: z.uuid(), source: z.enum(["manual", "booking", "ical"]), period: z.unknown(),
  note: z.string().nullable(), booking_id: z.uuid().nullable(), feed_id: z.uuid().nullable(),
  external_uid: z.string().nullable(), derived_from: z.null(),
  // Optional: absent until the SD-1169 migration is deployed.
  ical_blocked: z.boolean().optional(), block_reason: z.enum(BLOCK_REASONS).nullish(),
});

export function mapCalendarOrigin(value: unknown, unitNames: Map<string, string>): CalendarBlock["origin"] {
  const row = calendarOriginRowSchema.parse(value);
  const unitName = unitNames.get(row.unit_id);
  if (!unitName) return undefined;
  return {
    id: row.id, unitId: row.unit_id, unitName, source: row.source, ...parseCalendarPeriod(row.period),
    note: row.source === "manual" ? row.note : null, derived: false,
    icalBlocked: row.ical_blocked, reason: row.block_reason ?? undefined,
    ...(row.source === "ical" && row.external_uid && icalEventUid(row.external_uid).piece ? { piece: true } : {}),
    stayKey: row.source === "booking" && row.booking_id ? { kind: "booking", bookingId: row.booking_id }
      : row.source === "ical" ? icalStayKey(row.feed_id, row.external_uid) : null,
  };
}

/** A missing origin fails closed: never mutate a shadow id or infer its origin from its note. */
export function calendarPanelTarget(block: CalendarBlock) {
  return block.derived ? block.origin ?? null : block;
}
