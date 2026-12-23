import { describe, it, expect } from "vitest";
import { parseAirbnbExport, parseAirbnbMoney } from "./airbnb-export";
import { exportFixture, pendingHeader, paidHeader, oldHeader } from "./airbnb-export.fixtures";
const parse = (csv: string) => parseAirbnbExport(csv, "2026-12-18");
const adjustment = (code = "HMTEST1234", amount = "-5.00") => ({ Tipo: "Ajuste", "Código de confirmación": code, Monto: amount });

describe("Airbnb export", () => {
  it("accepts a fully validated empty pending export for clearing the snapshot", () => {
    expect(parse(pendingHeader)).toMatchObject({ kind: "pending", rows: [], listings: [] });
    expect(() => parse(paidHeader)).toThrow("El archivo no tiene filas");
    expect(() => parse("Fecha,Tipo,Código de confirmación")).toThrow();
  });
  it.each([pendingHeader, paidHeader, oldHeader])("recognizes fees and deposited income in format %s", (header) => {
    const result = parse(exportFixture(header));
    expect(result.kind).toBe(header === pendingHeader ? "pending" : "paid");
    expect(result.rows[0]).toMatchObject({ kind: "reservation", code: "HMTEST1234", grossCents: 10000, serviceFeeCents: 1500, depositedCents: 8500, guest: { party: 3 } });
    expect(result.totals.PEN).toEqual({ gross: 10000, fees: 1500, deposited: 8500 });
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC");
  });
  it("keeps expected payout date on pending files", () => {
    expect(parse(exportFixture()).rows[0]).toMatchObject({ expectedPayoutDate: "2026-12-01" });
  });
  it("ignores zero and currency-less payouts but rejects invalid payouts", () => {
    const result = parse(exportFixture(paidHeader, [
      { Tipo: "Payout", "Total pagado": "0.00" },
      { Tipo: "Payout", "Total pagado": "10", Moneda: "" },
      { Tipo: "Payout", "Total pagado": "-10" },
      { Tipo: "Payout", "Total pagado": "bad" },
      { Tipo: "Payout", "Total pagado": "10", Moneda: "EUR" },
    ]));
    expect(result.rows).toMatchObject([
      { kind: "ignored", reason: "Pago de S/ 0 (sin efecto)" },
      { kind: "ignored", reason: "Pago sin moneda" },
      { kind: "error", reason: "Total pagado inválido." },
      { kind: "error", reason: "Total pagado inválido." },
      { kind: "error", reason: expect.stringContaining("Moneda") },
    ]);
  });
  it("pairs old-format cancellation commission types by code and currency", () => {
    const fee = { Tipo: "Comisión de cancelación", Monto: "-15" };
    const refund = { Tipo: "Reembolso de comisión por cancelación", Monto: "15" };
    expect(parse(exportFixture(oldHeader, [fee, refund])).rows).toMatchObject([
      { kind: "ignored", reason: "Cancelación sin costo" }, { kind: "ignored", reason: "Cancelación sin costo" },
    ]);
    expect(parse(exportFixture(oldHeader, [fee, { ...refund, Moneda: "USD" }])).rows.map((r) => r.kind)).toEqual(["error", "error"]);
  });
  it("keeps illegible booking dates as actionable warnings", () => {
    expect(parse(exportFixture(pendingHeader, [{ "Fecha de la reservación": "bad" }])).rows[0]).toMatchObject({ kind: "reservation", warnings: ["Fecha de reservación ilegible"] });
  });
  it("excludes errored transactions and explains incomplete reconciliation", () => {
    const result = parse(exportFixture(paidHeader, [
      {}, { "Código de confirmación": "HMERROR123", Noches: "99" }, adjustment("HMORPHAN12"),
      { Tipo: "Tarifa de cancelación", Monto: "-15" }, { Tipo: "Payout", "Total pagado": "100" },
    ]));
    expect(result.reconciliation[0]).toMatchObject({ transactions: 8500, payouts: 10000, difference: 1500, message: expect.stringContaining("hay 3 filas con error que no entran en la suma") });
    expect(result.reconciliation[0].message).not.toContain("otro período");
  });
  it.each([paidHeader, oldHeader])("reads payout from paid-out column and fast pay alias", (header) => {
    const result = parse(exportFixture(header, [{ Monto: "83", "Tarifa de Pago rápido": "2", "Tarifa por Pago rápido": "2" },
      { Tipo: "Payout", Monto: "", "Código de confirmación": "", "Total pagado": "83", "Ingresos recibidos": "83" }]));
    expect(result.rows[0]).toMatchObject({ fastPayFeeCents: 200, depositedCents: 8300, warnings: [] });
    expect(result.rows[1]).toEqual({ kind: "payout", line: 3, warnings: [], notes: [], currency: "PEN", cents: 8300 });
    expect(result.reconciliation[0]).toMatchObject({ difference: 0, message: "Los depósitos cuadran" });
  });
  it("detects paid by payout even without payout header", () => {
    expect(parse(exportFixture(pendingHeader, [{ Tipo: "Payout" }])).kind).toBe("paid");
  });
  it("folds adjustments exactly once and reconciles raw paid transactions", () => {
    const result = parse(exportFixture(paidHeader, [{}, adjustment(), { Tipo: "Payout", "Total pagado": "80" }]));
    expect(result.rows[0]).toMatchObject({ kind: "reservation", depositedCents: 8000, adjustmentCents: -500, notes: [expect.stringMatching(/Ajuste −S\/\s5\.00/)] });
    expect(result.reconciliation[0]).toMatchObject({ payouts: 8000, transactions: 8000, difference: 0 });
    expect(result.totals.PEN.deposited).toBe(8000);
  });
  it("handles multiple adjustments in either order", () => {
    const result = parse(exportFixture(paidHeader, [adjustment(), {}, adjustment("HMTEST1234", "-1.00")]));
    expect(result.rows[1]).toMatchObject({ depositedCents: 7900, adjustmentCents: -600 });
  });
  it("rejects orphan, wrong-currency, positive and excessive adjustments", () => {
    expect(parse(exportFixture(paidHeader, [adjustment("HMOTHER123")])).rows[0]).toMatchObject({ kind: "error", reason: expect.stringContaining("no está") });
    expect(parse(exportFixture(paidHeader, [{}, { ...adjustment(), Moneda: "USD" }])).rows[1].kind).toBe("error");
    expect(parse(exportFixture(paidHeader, [{}, adjustment("HMTEST1234", "1")])).rows[1].kind).toBe("error");
    expect(parse(exportFixture(paidHeader, [{}, adjustment("HMTEST1234", "-85")])).rows[0]).toMatchObject({ kind: "error", reason: expect.stringContaining("cero o negativo") });
  });
  it("ignores fee/refund pairs and reports unpaired cancellation charges", () => {
    const fee = { Tipo: "Tarifa de cancelación", Monto: "-15" };
    const refund = { Tipo: "Reembolso de la tarifa de cancelación", Monto: "15" };
    expect(parse(exportFixture(paidHeader, [fee, refund])).rows.map((r) => r.kind)).toEqual(["ignored", "ignored"]);
    expect(parse(exportFixture(paidHeader, [fee])).rows[0]).toMatchObject({ kind: "error", reason: "Cargo de cancelación: revísalo a mano" });
    expect(parse(exportFixture(paidHeader, [fee, { ...refund, Moneda: "USD" }])).rows.map((r) => r.kind)).toEqual(["error", "error"]);
  });
  it("ignores cancelled reservations and unknown types", () => {
    expect(parse(exportFixture(paidHeader, [{ "Estado de la reservación": "Cancelado por Airbnb" }, { Tipo: "Otro" }])).rows).toMatchObject([
      { kind: "ignored", reason: "Reservación cancelada" }, { kind: "ignored", reason: 'Tipo "Otro" no se importa' },
    ]);
  });
  it("trusts deposited amount despite gross minus fees mismatch", () => {
    const result = parse(exportFixture(paidHeader, [{ Monto: "40.37" }]));
    expect(result.rows[0]).toMatchObject({ depositedCents: 4037, warnings: [expect.stringContaining("se registra lo depositado")] });
    expect(result.reconciliation[0].message).toContain("el archivo puede incluir pagos de otro período");
  });
  it.each([
    [{ Noches: "3" }, "Noches"], [{ "Fecha de inicio": "02/30/2026" }, "Fechas"],
    [{ "Fecha de finalización": "11/28/2026" }, "Fechas"], [{ Moneda: "EUR" }, "Moneda"],
    [{ "Código de confirmación": "invalid" }, "Código"], [{ Monto: "-1" }, "Montos"],
    [{ "Ingresos brutos": "0" }, "Montos"], [{ "Tarifa por servicio": "-1" }, "Montos"],
    [{ Monto: "101" }, "Montos"], [{ Fecha: "bad" }, "Fecha"],
    [{ "Fecha de inicio": "01/01/2014" }, "Fechas"], [{ "Fecha de finalización": "12/19/2028" }, "Fechas"],
    [{ "Fecha de inicio": "01/01/2025" }, "365"],
  ])("rejects invalid reservation %j and keeps other rows", (change, reason) => {
    const result = parse(exportFixture(pendingHeader, [change, { "Código de confirmación": "HMOTHER123" }]));
    expect(result.rows[0]).toMatchObject({ kind: "error", reason: expect.stringContaining(reason) });
    expect(result.rows[1].kind).toBe("reservation");
  });
  it("errors on the second duplicate reservation without rejecting legitimate adjustment codes", () => {
    expect(parse(exportFixture(paidHeader, [{}, {}, adjustment()])).rows.map((r) => r.kind)).toEqual(["reservation", "error", "adjustment"]);
  });
  it("keeps useful details with invalid optional phone, name or party", () => {
    const r = parse(exportFixture(pendingHeader, [{ Contacto: "email@example.invalid", Adultos: "-1", Huésped: "x".repeat(201) }])).rows[0];
    expect(r).toMatchObject({ kind: "reservation", guest: { name: null, phone: null, party: null }, notes: ["sin nombre", "sin teléfono", "sin cantidad de huéspedes"] });
    expect(parse(exportFixture(pendingHeader, [{ Adultos: "51" }])).rows[0]).toMatchObject({ guest: { party: null } });
  });
  it("warns if booked after arrival", () => {
    expect(parse(exportFixture(pendingHeader, [{ "Fecha de la reservación": "12/01/2026" }])).rows[0].warnings).toContain("La fecha de la reservación es posterior al inicio.");
  });
  it("handles BOM, CRLF, quoted commas, escaped quotes, normalized headers and quoted newlines", () => {
    const csv = "\ufeff" + exportFixture(pendingHeader, [{ Huésped: 'Persona, "Ejemplo"', Detalles: 'fake, bank\n"private"' }]).replace(/\n/g, "\r\n");
    expect(parse(csv).rows[0]).toMatchObject({ guest: { name: 'Persona, "Ejemplo"' } });
    expect(parse(exportFixture().replace("Tarifa por servicio", " TARIFA POR SERVICIO ").replace("Código", "Codigo")).rows[0]).toMatchObject({ serviceFeeCents: 1500 });
  });
  it("rejects unknown, malformed and oversized files", () => {
    expect(() => parse("a,b\nx,y")).toThrow("No reconocemos");
    expect(() => parse(exportFixture(pendingHeader, [{ Tipo: "Otro" }]))).toThrow("No reconocemos");
    expect(() => parse(exportFixture() + '\n"unterminated')).toThrow("No se pudo leer");
    expect(() => parse("x".repeat(2 * 1024 * 1024 + 1))).toThrow("2 MB");
    expect(() => parse(exportFixture(pendingHeader, Array.from({ length: 5001 }, () => ({}))))).toThrow("5.000 filas");
  });
  it("parses cents without floating point errors", () => {
    expect(parseAirbnbMoney("1,366.21")).toBe(136621);
    expect(parseAirbnbMoney("-12.5")).toBe(-1250);
    expect(parseAirbnbMoney("12.999")).toBeNull();
  });
});
