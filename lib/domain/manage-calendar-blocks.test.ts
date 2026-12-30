import { describe, expect, it } from "vitest";
import { calendarBookingSchema } from "./calendar-booking";
import {
  calendarPanelTarget, cancelBookingFromCalendarSchema, mapCalendarOrigin, updateManualBlockNoteSchema,
} from "./manage-calendar-blocks";
import type { CalendarBlock } from "./calendar";

const id = "ee114400-0000-4000-8000-000000000001";
const unitId = "ee114400-0000-4000-8000-000000000002";
const row = { id, unit_id: unitId, source: "manual", period: "[2027-01-02,2027-01-05)", note: "Reparar",
  booking_id: null, feed_id: null, external_uid: null, derived_from: null };
describe("manage calendar blocks", () => {
  it("trims notes, accepts blank, rejects controls, bidi and oversized text", () => {
    expect(updateManualBlockNoteSchema.parse({ id, note: "  Nota  " }).note).toBe("Nota");
    expect(updateManualBlockNoteSchema.parse({ id, note: `  ${"a".repeat(500)}  ` }).note).toBe("a".repeat(500));
    expect(updateManualBlockNoteSchema.parse({ id, note: "  " }).note).toBe("");
    for (const note of ["a\nb", "a\tb", "\u202e", "\u0000", "a".repeat(501)]) {
      expect(updateManualBlockNoteSchema.safeParse({ id, note }).success).toBe(false);
    }
    expect(updateManualBlockNoteSchema.safeParse({ id: "bad", note: "" }).success).toBe(false);
  });
  it("allows an optional cancellation reason of at most 200 characters", () => {
    expect(cancelBookingFromCalendarSchema.parse({ bookingId: id }).reason).toBe("");
    expect(cancelBookingFromCalendarSchema.safeParse({ bookingId: id, reason: "a".repeat(200) }).success).toBe(true);
    expect(cancelBookingFromCalendarSchema.safeParse({ bookingId: id, reason: "a".repeat(201) }).success).toBe(false);
  });
  it("reuses booking validation and requires a UUID for replacement", () => {
    const value = { unitId, checkIn: "2027-01-02", checkOut: "2027-01-05", guests: 2, lang: "es", bookingId: id,
      paymentId: id, name: "", email: "", phone: "", agreedTotal: "", paid: "", method: "", reference: "",
      fxRate: "", note: "", remindOn: "", replaceBlockId: id };
    expect(calendarBookingSchema.safeParse(value).success).toBe(true);
    expect(calendarBookingSchema.safeParse({ ...value, replaceBlockId: "bad" }).success).toBe(false);
    expect(calendarBookingSchema.safeParse({ ...value, checkOut: value.checkIn }).success).toBe(false);
  });
  it("maps an origin with its real unit, dates and source, never from shadow text", () => {
    expect(mapCalendarOrigin(row, new Map([[unitId, "Villa"]]))).toMatchObject({
      id, unitId, unitName: "Villa", start: "2027-01-02", end: "2027-01-05", source: "manual", note: "Reparar",
    });
    expect(mapCalendarOrigin(row, new Map())).toBeUndefined();
    expect(() => mapCalendarOrigin({ ...row, period: "bad" }, new Map([[unitId, "Villa"]]))).toThrow();
    expect(() => mapCalendarOrigin({ ...row, derived_from: id }, new Map([[unitId, "Villa"]]))).toThrow();
    const origin = mapCalendarOrigin({ ...row, source: "booking", booking_id: id }, new Map([[unitId, "Villa"]]));
    expect(origin).toMatchObject({ note: null, stayKey: { kind: "booking", bookingId: id } });
  });
  it("ties every piece of an iCal event to the event's own uid (SD-1192)", () => {
    const uid = "a".repeat(64);
    const ical = { ...row, source: "ical", feed_id: id, note: null };
    const units = new Map([[unitId, "Villa"]]);
    const stayKey = { kind: "ical", feedId: id, externalUid: uid };
    expect(mapCalendarOrigin({ ...ical, external_uid: uid }, units)).toMatchObject({ stayKey });
    expect(mapCalendarOrigin({ ...ical, external_uid: uid }, units)?.piece).toBeUndefined();
    expect(mapCalendarOrigin({ ...ical, external_uid: `${uid}#2027-01-02` }, units)).toMatchObject({ stayKey, piece: true });
    expect(mapCalendarOrigin({ ...ical, external_uid: `${uid}#x` }, units)?.stayKey).toBeNull();
  });
  it("targets real manual/booking/ical origins and fails closed without an origin", () => {
    const shadow: CalendarBlock = { id, unitId, start: "2027-01-02", end: "2027-01-05",
      source: "manual", derived: true, note: "Ocupada por Villa" };
    expect(calendarPanelTarget(shadow)).toBeNull();
    for (const source of ["manual", "booking", "ical"] as const) {
      const origin = mapCalendarOrigin({ ...row, source }, new Map([[unitId, "Villa"]]));
      expect(calendarPanelTarget({ ...shadow, origin })).toBe(origin);
    }
    const real = { ...shadow, derived: false };
    expect(calendarPanelTarget(real)).toBe(real);
  });
});
