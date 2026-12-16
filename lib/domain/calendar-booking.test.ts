import { describe, expect, it } from "vitest";
import { calendarBookingError, calendarBookingPricingError, calendarBookingResultSchema, calendarBookingSchema, parseAgreedTotalToCents } from "./calendar-booking";

const base = {
  unitId: "2c19ef14-e784-4a6b-aafd-82af02488d42", checkIn: "2026-12-31", checkOut: "2027-01-02", guests: "2", lang: "es",
  bookingId: "9b2f7c3e-0c1d-4a55-9a42-6b1d3c4e5f60", paymentId: "5d1c3a52-5d57-4f7b-8f46-0d6a5a3b6c11",
  name: "", email: "", phone: "", agreedTotal: "", paid: "", method: "", reference: "", fxRate: "", note: "", remindOn: "",
};

describe("agreed total", () => {
  it("parses plain amounts, allows zero and rejects the rest", () => {
    expect(parseAgreedTotalToCents("250")).toBe(25000);
    expect(parseAgreedTotalToCents("250,5")).toBe(25050);
    expect(parseAgreedTotalToCents(" 0 ")).toBe(0);
    for (const bad of ["", "-5", "1e3", "12.345", "S/ 100", "99999999"]) expect(parseAgreedTotalToCents(bad)).toBeNull();
  });
});

describe("calendar booking input", () => {
  it("accepts nothing but the dates and the party size", () => {
    const parsed = calendarBookingSchema.parse(base);
    expect(parsed).toMatchObject({ name: null, email: null, phone: null, agreedTotal: null, paid: null, method: null, note: null, remindOn: null, guests: 2 });
  });
  it("defaults the channel and normalizes optional references", () => {
    expect(calendarBookingSchema.parse(base)).toMatchObject({ channel: "direct", channelRef: null });
    expect(calendarBookingSchema.parse({ ...base, channel: "airbnb", channelRef: " hmabc12345 " }))
      .toMatchObject({ channel: "airbnb", channelRef: "HMABC12345" });
    for (const channelRef of ["x", "A".repeat(41), "HM ABC", "😀😀😀"]) {
      expect(calendarBookingSchema.safeParse({ ...base, channelRef }).success).toBe(false);
    }
    expect(calendarBookingSchema.safeParse({ ...base, channel: "vrbo" }).success).toBe(false);
  });
  it("normalizes what is typed and converts money to cents", () => {
    const parsed = calendarBookingSchema.parse({ ...base, name: "  Ana Pérez ", email: " Ana@Example.COM ", phone: "+51 999 111 222", agreedTotal: "250", paid: "100,50", method: "yape", fxRate: "3,75", remindOn: "2026-12-30" });
    expect(parsed).toMatchObject({ name: "Ana Pérez", email: "ana@example.com", agreedTotal: 25000, paid: 10050, method: "yape", fxRate: 3.75, remindOn: "2026-12-30" });
  });
  it("matches the database limits: 90 nights, 1 000 000.00 and paid within the agreed total", () => {
    expect(calendarBookingSchema.safeParse({ ...base, checkOut: "2027-03-31" }).success).toBe(true); // 90 nights
    expect(calendarBookingSchema.safeParse({ ...base, agreedTotal: "1000000" }).success).toBe(true);
    expect(calendarBookingSchema.safeParse({ ...base, agreedTotal: "100", paid: "100", method: "cash" }).success).toBe(true);
  });
  it("keeps a zero agreed total (a free stay) distinct from 'not set'", () => {
    expect(calendarBookingSchema.parse({ ...base, agreedTotal: "0" }).agreedTotal).toBe(0);
    expect(calendarBookingSchema.parse({ ...base, agreedTotal: "" }).agreedTotal).toBeNull();
  });
  it("requires a method when something was paid", () => {
    expect(calendarBookingSchema.safeParse({ ...base, paid: "50" }).success).toBe(false);
    expect(calendarBookingSchema.safeParse({ ...base, paid: "50", method: "cash" }).success).toBe(true);
    expect(calendarBookingSchema.safeParse({ ...base, paid: "50", method: "mercado_pago" }).success).toBe(false);
  });
  it("rejects bad dates, party sizes, e-mails, phones, amounts and control characters", () => {
    for (const bad of [
      { checkOut: "2026-12-31" }, { checkOut: "2026-12-30" }, { checkIn: "31/12/2026" }, { guests: "0" }, { guests: "51" }, { email: "nope" },
      { phone: "abc" }, { agreedTotal: "-1" }, { agreedTotal: "1e3" }, { paid: "0" }, { fxRate: "0" }, { fxRate: "150" }, { name: "Ana\u202Eevil" },
      { note: "x".repeat(501) }, { unitId: "not-a-uuid" }, { paymentId: "" }, { bookingId: "" }, { lang: "fr" },
      { checkOut: "2027-04-01" }, { agreedTotal: "1000000.01" }, { agreedTotal: "100", paid: "100.01", method: "cash" },
    ]) expect(calendarBookingSchema.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
  it("never has a field the client could use to send a price for the system to trust", () => {
    expect(Object.keys(calendarBookingSchema.parse(base)).filter((k) => /price|total|amount/i.test(k))).toEqual(["agreedTotal"]);
  });
});

describe("outcomes", () => {
  it("validates the RPC answer", () => {
    const ok = { ok: true, booking_id: base.paymentId, total_cents: 25000, quoted_total_cents: 30000, paid_cents: 10000, currency: "PEN" };
    expect(calendarBookingResultSchema.safeParse(ok).success).toBe(true);
    expect(calendarBookingResultSchema.safeParse({ ...ok, quoted_total_cents: null }).success).toBe(true);
    expect(calendarBookingResultSchema.safeParse({ ok: false, error: "MIN_NIGHTS" }).success).toBe(true);
    expect(calendarBookingResultSchema.safeParse({ ok: true }).success).toBe(false);
  });
  it("maps database codes to screen messages without leaking database text", () => {
    expect(calendarBookingError("23P01")).toContain("ocupadas");
    expect(calendarBookingError("42501")).toContain("dueño");
    expect(calendarBookingError("22023")).toContain("Revisa los datos");
    expect(calendarBookingError("XX000")).toBe(calendarBookingError(undefined));
    expect(calendarBookingPricingError("MIN_NIGHTS")).toContain("mínimo de noches");
    expect(calendarBookingPricingError("MISSING_RATE")).toBe("Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.");
    expect(calendarBookingPricingError("SOMETHING_NEW")).toBe(calendarBookingError(undefined));
  });
});
