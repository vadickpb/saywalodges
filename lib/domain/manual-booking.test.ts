import { describe, expect, it } from "vitest";
import { createManualBookingSchema, PRICING_ERROR_MESSAGE, manualActionError, manualPaymentSchema, parseMoneyToCents, snapshotDiffers }
  from "./manual-booking";
import { addDays, todayInLima } from "./dates";

const manualBookingSchema = createManualBookingSchema(() => "2030-01-10");

const U = "ee204001-0000-4000-8000-000000000001";
const B = "b2000000-0000-4000-8000-000000000001";
const P = "a4130000-0000-4000-8000-000000000001";
const booking = { unitId: U, checkIn: "2030-01-10", checkOut: "2030-01-12", guests: "2", name: " Ana Pérez ", email: " ANA@Example.com ", phone: "+51 999 111 222", lang: "es" };

describe("manualBookingSchema", () => {
  it("matches database date limits using the injected Lima day", () => {
    const day = "2030-01-10";
    for (const dates of [
      { checkIn: addDays(day, -1), checkOut: day },
      { checkIn: day, checkOut: addDays(day, 90) },
      { checkIn: addDays(day, 730), checkOut: addDays(day, 731) },
    ]) expect(manualBookingSchema.safeParse({ ...booking, email: null, ...dates }).success).toBe(true);
    for (const dates of [
      { checkIn: addDays(day, -2), checkOut: day },
      { checkIn: day, checkOut: addDays(day, 91) },
      { checkIn: addDays(day, 730), checkOut: addDays(day, 732) },
    ]) expect(manualBookingSchema.safeParse({ ...booking, email: null, ...dates }).success).toBe(false);
    // UTC has already changed day, but Lima has not.
    const lima = createManualBookingSchema(() => todayInLima(new Date("2030-01-11T04:59:59Z")));
    expect(lima.safeParse({ ...booking, checkIn: "2030-01-09", checkOut: day }).success).toBe(true);
  });
  it("enforces the database phone bounds when a phone is provided", () => {
    for (const phone of ["1234", "1".repeat(31)]) {
      expect(manualBookingSchema.safeParse({ ...booking, phone, email: null }).success).toBe(false);
    }
    for (const phone of ["", "12345", "1".repeat(30)]) {
      expect(manualBookingSchema.safeParse({ ...booking, phone, email: null }).success).toBe(true);
    }
  });
  it("rejects invisible, bidi and control characters in e-mail before trimming", () => {
    for (const email of ["a\u200b@x.pe", "a\u202e@x.pe", "a\u0001@x.pe", "\ufeffa@x.pe"]) {
      expect(manualBookingSchema.safeParse({ ...booking, email }).success).toBe(false);
    }
  });
  it("trims, lower-cases the e-mail and carries no price field", () => {
    const r = manualBookingSchema.parse(booking);
    expect(r).toMatchObject({ name: "Ana Pérez", email: "ana@example.com", guests: 2 });
    expect(Object.keys(r)).not.toContain("total");
  });
  it("refuses bad dates, order, e-mail, phone, invisible characters and capacity of zero", () => {
    for (const bad of [{ checkIn: "2030-02-30" }, { checkOut: "2030-01-10" }, { email: "nope" }, { phone: "abc" }, { name: "A‮B" }, { guests: "0" }, { lang: "fr" }, { unitId: "x" }]) {
      expect(manualBookingSchema.safeParse({ ...booking, ...bad }).success).toBe(false);
    }
  });
  it("normalizes name whitespace and counts its code points", () => {
    expect(manualBookingSchema.parse({ ...booking, name: "Ana\nPérez\tLópez" }).name).toBe("Ana Pérez López");
    expect(manualBookingSchema.parse({ ...booking, name: "😀".repeat(200) }).name).toBe("😀".repeat(200));
    expect(manualBookingSchema.safeParse({ ...booking, name: "😀".repeat(201) }).success).toBe(false);
  });
  it("accepts an empty phone", () => expect(manualBookingSchema.safeParse({ ...booking, phone: "" }).success).toBe(true));
  it("normalizes omitted, null and blank e-mail to null while keeping the name required", () => {
    for (const email of [undefined, null, "", "   "]) {
      expect(manualBookingSchema.parse({ ...booking, email }).email).toBeNull();
    }
    for (const bad of [{ name: " " }, { email: "a".repeat(250) + "@x.pe" }, { email: "a b@x.pe" }]) {
      expect(manualBookingSchema.safeParse({ ...booking, ...bad }).success).toBe(false);
    }
  });
});

describe("parseMoneyToCents", () => {
  it("reads plain amounts with a dot or a comma", () => {
    expect(parseMoneyToCents("150")).toBe(15000);
    expect(parseMoneyToCents("150.5")).toBe(15050);
    expect(parseMoneyToCents("150,25")).toBe(15025);
    expect(parseMoneyToCents(" 0.01 ")).toBe(1);
  });
  it("refuses everything else", () => {
    for (const bad of ["", "0", "0.00", "-5", "1e3", "12.345", "abc", "1 000", "99999999"]) expect(parseMoneyToCents(bad)).toBeNull();
  });
});

describe("manualPaymentSchema", () => {
  const ok = { bookingId: B, paymentId: P, amount: "150", method: "cash", reference: " recibo 1 ", fxRate: "" };
  it("turns the amount into cents and an empty rate into null", () => {
    expect(manualPaymentSchema.parse(ok)).toMatchObject({ amount: 15000, fxRate: null, reference: "recibo 1" });
    expect(manualPaymentSchema.parse({ ...ok, fxRate: "3,75" }).fxRate).toBe(3.75);
  });
  it("refuses Mercado Pago, a bad amount, a bad rate and a missing idempotency id", () => {
    for (const bad of [{ method: "mercado_pago" }, { amount: "0" }, { fxRate: "100" }, { fxRate: "abc" }, { paymentId: "" }]) {
      expect(manualPaymentSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });
});

describe("manualActionError / snapshotDiffers", () => {
  it("maps known codes and never anything else", () => {
    expect(manualActionError("booking", "23P01")).toMatch(/ocupadas/);
    expect(manualActionError("payment", "22023")).toMatch(/monto/);
    expect(manualActionError("payment", "XX000 secret table name")).not.toMatch(/secret/);
  });
  it("flags only real differences, ignoring spacing and case", () => {
    const guest = { name: "Ana Perez", phone: "+51 999 111 222" };
    expect(snapshotDiffers({ name: "ana perez", phone: "+51999111222" }, guest)).toBe(false);
    expect(snapshotDiffers({ name: "Ana Perez", phone: "+51 900 000 000" }, guest)).toBe(true);
    expect(snapshotDiffers({ name: null, phone: null }, guest)).toBe(false);
  });
});

it("directs manual bookings without rates to calendar pricing or rate configuration", () => {
  expect(PRICING_ERROR_MESSAGE.MISSING_RATE).toBe("Esa noche no tiene tarifa. Configúrala en Tarifas o registra la reserva desde el calendario con tu precio.");
});
