import { addDays } from "./dates";
import { calendarPanelTarget } from "./manage-calendar-blocks";
import { bookingFieldErrors, INVALID_BOOKING_MESSAGE, nonEmptyBookingFields } from "./booking-validation";
import { manualActionError } from "./manual-booking";
import { describe, expect, it } from "vitest";
import { calendarBookingError, calendarBookingPricingError, calendarBookingResultSchema, conversionCheckIn, createCalendarBookingSchema, parseAgreedTotalToCents } from "./calendar-booking";

const calendarBookingSchema = createCalendarBookingSchema({ today: () => "2026-12-16" });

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
  it("treats fields the form does not render as not provided (soles has no exchange-rate input)", () => {
    const { fxRate, email, phone, agreedTotal, paid, method, reference, note, remindOn, name, ...required } = base;
    void [fxRate, email, phone, agreedTotal, paid, method, reference, note, remindOn, name];
    const parsed = calendarBookingSchema.safeParse(required);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({ fxRate: null, phone: null, paid: null, method: null, agreedTotal: null });
    expect(createCalendarBookingSchema({ today: () => "2026-12-16", currency: "PEN" }).safeParse({ ...required, paid: "50", method: "yape" }).success).toBe(true);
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
      { phone: "abc" }, { agreedTotal: "-1" }, { agreedTotal: "1e3" }, { fxRate: "0" }, { fxRate: "150" }, { name: "Ana\u202Eevil" },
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
    expect(calendarBookingError("22023")).toContain("algún dato no es válido");
    expect(calendarBookingError("XX000")).toBe(calendarBookingError(undefined));
    expect(calendarBookingPricingError("MIN_NIGHTS")).toContain("mínimo de noches");
    expect(calendarBookingPricingError("MISSING_RATE")).toBe("Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.");
    expect(calendarBookingPricingError("SOMETHING_NEW")).toBe(calendarBookingError(undefined));
  });
});


describe("field errors (SD-1148)", () => {
  const day = "2026-12-16";
  function errors(values: Record<string, unknown>, context: Parameters<typeof createCalendarBookingSchema>[0] = {}) {
    const parsed = createCalendarBookingSchema({ today: () => day, ...context }).safeParse({ ...base, ...values });
    return parsed.success ? {} : bookingFieldErrors(parsed.error);
  }
  it.each([
    ["checkIn", "2026-12-14", "La entrada no puede ser anterior a ayer"],
    ["checkOut", base.checkIn, "La salida debe ser posterior a la entrada"],
    ["checkOut", "2027-04-01", "La estancia no puede superar 90 noches"],
    ["guests", "0", "Debe haber al menos 1 huésped"],
    ["guests", "51", "Máximo 50 huéspedes"],
    ["guests", "1.5", "Indica un número entero de huéspedes"],
    ["name", "a".repeat(201), "Nombre: máximo 200 caracteres"],
    ["email", "invalid", "Escribe un correo válido"],
    ["email", "a".repeat(250) + "@x.pe", "Correo: máximo 254 caracteres"],
    ["phone", "1234", "El teléfono debe tener entre 5 y 30 caracteres"],
    ["phone", "1".repeat(31), "El teléfono debe tener entre 5 y 30 caracteres"],
    ["phone", "123a5", "El teléfono debe tener entre 5 y 30 caracteres"],
    ["note", "a".repeat(501), "Nota: máximo 500 caracteres"],
    ["reference", "a".repeat(201), "Referencia: máximo 200 caracteres"],
    ["agreedTotal", "-0.01", "Escribe un total entre 0 y 1 000 000.00"],
    ["agreedTotal", "1000000.01", "Escribe un total entre 0 y 1 000 000.00"],
    ["paid", "-1", "Escribe un monto desde 0"],
    ["method", "mercado_pago", "Elige un medio de pago manual"],
    ["channelRef", "AB", "El código debe tener entre 3 y 40"],
    ["fxRate", "100", "El tipo de cambio debe ser mayor que 0 y menor que 100"],
  ])("maps invalid %s to its Spanish field message", (field, value, message) => {
    expect(errors({ [field]: value })[field]).toContain(message);
  });
  it("accepts inclusive date, guest, text and amount bounds", () => {
    for (const values of [
      { checkIn: addDays(day, -1), checkOut: day },
      { checkIn: day, checkOut: addDays(day, 90) },
      { checkIn: addDays(day, 730), checkOut: addDays(day, 731) },
      { guests: "1" }, { guests: "50" }, { name: "a".repeat(200) },
      { email: "a".repeat(249) + "@x.pe" }, { phone: "12345" }, { phone: "1".repeat(30) },
      { phone: "+51 (999) 111-222" }, { note: "a".repeat(500) }, { reference: "a".repeat(200) },
      { agreedTotal: "0" }, { agreedTotal: "1000000.00" }, { fxRate: "0.0001" }, { fxRate: "99.9999" },
    ]) expect(errors(values), JSON.stringify(values)).toEqual({});
    expect(errors({ checkIn: addDays(day, 731), checkOut: addDays(day, 732) })).toEqual({ checkOut: "La salida no puede ser posterior a 731 días desde hoy" });
  });
  it("rejects control and invisible characters even at trimmed edges", () => {
    for (const field of ["name", "email", "note", "reference"]) {
      for (const char of ["\u0000", "\u007f", "\u00ad", "\u200b", "\u202e", "\u2066", "\ufeff"]) {
        expect(errors({ [field]: `${char}Ana@x.pe` })[field]).toContain("caracteres de control o invisibles");
      }
    }
  });
  it("compares paid only against an agreed total, including zero", () => {
    expect(errors({ paid: "0" }, { suggested: 0, currency: "USD", lastFxRate: null })).toEqual({});
    expect(errors({ paid: "100", method: "cash" }, { suggested: 10000 })).toEqual({});
    expect(errors({ paid: "100.01", method: "cash" }, { suggested: 10000 })).toEqual({});
    expect(errors({ agreedTotal: "200", paid: "150", method: "cash" }, { suggested: 10000 })).toEqual({});
    expect(errors({ agreedTotal: "0", paid: "0.01", method: "cash" }, { suggested: 10000 })).toHaveProperty("paid");
    expect(errors({ paid: "0.01", method: "cash" }, { suggested: 0 })).toEqual({});
    expect(errors({ paid: "100", method: "cash" }, { suggested: null })).toEqual({});
    expect(errors({ paid: "100", method: "" })).toEqual({ method: "Elige cómo pagó el huésped" });
  });
  it("allows paying nightly prices plus cleaning fees without an agreed total", () => {
    const nightlyCents = 10000;
    const cleaningCents = 3500;
    const paid = ((nightlyCents + cleaningCents) / 100).toFixed(2);
    expect(errors({ paid, method: "cash" }, { suggested: nightlyCents })).toEqual({});
    // An explicit agreed total still takes precedence over all calculated prices.
    expect(errors({ paid, method: "cash", agreedTotal: "100" }, { suggested: nightlyCents })).toHaveProperty("paid");
  });
  it("normalizes newlines and tabs in notes, references and names before validation", () => {
    const parsed = calendarBookingSchema.parse({ ...base, note: "Primera línea\nSegunda línea\rTercera\tCuarta", name: "Ana\nPérez", reference: "Recibo\t123" });
    expect(parsed).toMatchObject({ note: "Primera línea Segunda línea Tercera Cuarta", name: "Ana Pérez", reference: "Recibo 123" });
    for (const email of ["\nana@x.pe", "ana\t@x.pe", "ana@x.pe\r"]) expect(errors({ email })).toHaveProperty("email");
  });
  it("counts Unicode code points like PostgreSQL rather than UTF-16 units", () => {
    for (const [field, max] of [["name", 200], ["reference", 200], ["note", 500]] as const) {
      expect(errors({ [field]: "😀".repeat(max) })).toEqual({});
      expect(errors({ [field]: "😀".repeat(max + 1) })).toHaveProperty(field);
    }
    // The domain mirrors the database email format and length checks, including supplementary characters.
    expect(errors({ email: "😀".repeat(249) + "@x.pe" })).toEqual({});
    expect(errors({ email: "😀".repeat(250) + "@x.pe" })).toHaveProperty("email");
  });
  it("requires FX only for a USD payment without a prior rate", () => {
    const payment = { paid: "10", method: "cash" };
    expect(errors(payment, { currency: "USD", lastFxRate: null })).toEqual({ fxRate: "Indica el tipo de cambio para tu primer cobro en dólares" });
    for (const context of [{ currency: "PEN" as const, lastFxRate: null }, { currency: "USD" as const, lastFxRate: 3.75 }]) {
      expect(errors(payment, context)).toEqual({});
    }
    expect(errors({}, { currency: "USD", lastFxRate: null })).toEqual({});
    expect(errors({ ...payment, fxRate: "3.75" }, { currency: "USD", lastFxRate: null })).toEqual({});
    // Unknown prior rate is left to the server, never guessed from client props.
    expect(errors(payment, { currency: "USD" })).toEqual({});
  });
  it("maps conversion dates to their own fields when outside the original block", () => {
    const block = { start: base.checkIn, end: base.checkOut, unitId: base.unitId };
    expect(errors({}, { block })).toEqual({});
    expect(errors({ checkIn: "2026-12-30" }, { block })).toHaveProperty("checkIn");
    expect(errors({ checkOut: "2027-01-03" }, { block })).toHaveProperty("checkOut");
  });
  it("uses honest fallback messages and logs only fixed field names", () => {
    expect(calendarBookingError("22023")).toBe(INVALID_BOOKING_MESSAGE);
    expect(manualActionError("booking", "22023")).toBe(INVALID_BOOKING_MESSAGE);
    expect(nonEmptyBookingFields({ email: "secret@example.com", name: "Ana", paid: 0, phone: null, note: "", secret: "value" })).toBe("name,email,paid");
  });
});

describe("manual block conversion (SD-1149)", () => {
  const block = { start: base.checkIn, end: base.checkOut, unitId: base.unitId };
  const input = { ...base, replaceBlockId: base.bookingId };
  it.each([
    ["2026-12-01", "2026-12-20", "2026-12-15"],
    ["2026-12-15", "2026-12-16", "2026-12-15"],
    ["2026-12-16", "2026-12-20", "2026-12-16"],
    ["2026-12-20", "2026-12-25", "2026-12-20"],
    ["2026-12-01", "2026-12-15", "2026-12-01"],
    ["2026-12-01", "2026-12-14", "2026-12-01"],
  ])("prefills conversion %s to %s within its remaining nights", (start, end, expected) => {
    expect(conversionCheckIn(start, end, () => "2026-12-16")).toBe(expected);
    expect(conversionCheckIn(start, end, () => "2026-12-16") < end).toBe(true);
  });
  function errors(values = {}, origin = block) {
    const parsed = createCalendarBookingSchema({ today: () => "2026-12-16", block: origin }).safeParse({ ...input, ...values });
    return parsed.success ? {} : bookingFieldErrors(parsed.error);
  }
  it("converts a normal block and identifies a missing block in Spanish", () => {
    expect(errors()).toEqual({});
    expect(errors({ replaceBlockId: "" })).toEqual({ replaceBlockId: "No se pudo identificar el bloqueo; cierra y vuelve a abrir el panel" });
  });
  it("matches the RPC yesterday bound and allows converting only the remaining nights", () => {
    const oldBlock = { ...block, start: "2026-12-01", end: "2026-12-20" };
    expect(errors({ checkIn: oldBlock.start, checkOut: oldBlock.end }, oldBlock)).toEqual({
      checkIn: "La entrada no puede ser anterior a ayer: elige desde ayer en adelante",
    });
    for (const checkIn of ["2026-12-15", "2026-12-16"]) {
      expect(errors({ checkIn, checkOut: oldBlock.end }, oldBlock)).toEqual({});
    }
  });
  it("converts a combined-unit shadow using the real origin, rejecting a mismatched hidden unit", () => {
    const origin = { ...block, id: input.replaceBlockId, source: "manual" as const, derived: false, unitName: "Villa", note: null };
    const shadow = { ...origin, id: base.paymentId, unitId: base.paymentId, derived: true, origin };
    const target = calendarPanelTarget(shadow)!;
    expect(target.unitId).not.toBe(shadow.unitId);
    expect(errors({ unitId: target.unitId, replaceBlockId: target.id }, target)).toEqual({});
    expect(errors({ unitId: shadow.unitId }, target)).toEqual({ unitId: "La unidad del bloqueo no coincide; cierra y vuelve a abrir el panel" });
  });
  it("explains a copied long note without silently truncating it", () => {
    expect(errors({ note: "a".repeat(500) })).toEqual({});
    expect(errors({ note: "a".repeat(501) })).toEqual({ note: "Nota: máximo 500 caracteres" });
  });
  it("explains blocks exceeding the booking limits and accepts a valid subset", () => {
    const longBlock = { ...block, start: "2026-12-16", end: "2029-01-01" };
    expect(errors({ checkIn: longBlock.start, checkOut: "2027-03-17" }, longBlock)).toEqual({ checkOut: "La estancia no puede superar 90 noches" });
    expect(errors({ checkIn: "2028-12-15", checkOut: "2028-12-17" }, longBlock)).toEqual({ checkOut: "La salida no puede ser posterior a 731 días desde hoy" });
    expect(errors({ checkIn: "2026-12-16", checkOut: "2027-01-01" }, longBlock)).toEqual({});
  });
  it.each(["unitId", "lang", "bookingId", "paymentId"])("gives hidden %s failures a human recovery message", (field) => {
    expect(errors({ [field]: "bad" })[field]).toContain("cierra y vuelve a abrir el panel");
  });
});
