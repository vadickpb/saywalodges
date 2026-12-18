import { describe, expect, it } from "vitest";
import { AIRBNB_CSV_MAX_BYTES, parseAirbnbCsv, airbnbListings, airbnbMappingSchema } from "./airbnb-csv";

// Synthetic fixtures only. No owner exports, bank details, or real guest data.
const pending = ["Fecha", "Tipo", "Código de confirmación", "Estado de la reservación", "Fecha de la reservación", "Fecha de inicio", "Fecha de finalización", "Noches", "Huésped", "Contacto", "Adultos", "Niños", "Bebés", "Anuncio", "Detalles", "Código de referencia", "Moneda", "Monto", "Tarifa por servicio", "Tarifa de limpieza", "Ingresos brutos", "Impuestos liquidados por Airbnb", "Ingresos del año"];
const full = [...pending, "Llega en esta fecha", "Total pagado", "Tarifa de Pago rápido"];
const base: Record<string, string> = { Fecha: "12/15/2026", Tipo: "Reservación", "Código de confirmación": "HMTEST1234", "Estado de la reservación": "Confirmada", "Fecha de la reservación": "12/01/2026", "Fecha de inicio": "12/20/2026", "Fecha de finalización": "12/23/2026", Noches: "3", Huésped: "Huésped Sintético", Contacto: "+51 (999) 000-000", Adultos: "2", Niños: "1", Bebés: "2", Anuncio: "Villa de prueba", Moneda: "PEN", Monto: "100.50" };
const quote = (v: string) => `"${v.replaceAll('"', '""')}"`;
const csv = (rows: Record<string, string | undefined>[] = [{}], headers = pending) => "\ufeff" + [headers, ...rows.map((r) => headers.map((h) => ({ ...base, ...r })[h] ?? ""))].map((r) => r.map(quote).join(",")).join("\r\n");

describe("parseAirbnbCsv", () => {
  it.each([{ headers: pending }, { headers: full }])("accepts both Airbnb formats with BOM and ignores infants and money", ({ headers }) => {
    expect(parseAirbnbCsv(csv([{}], headers))).toEqual([{ line: 2, code: "HMTEST1234", status: "valid", listing: "Villa de prueba", start: "2026-12-20", end: "2026-12-23", guest: { code: "HMTEST1234", name: "Huésped Sintético", phone: "+51 (999) 000-000", party: 3 } }]);
  });
  it("accepts headers in arbitrary order and unicode, commas, escaped quotes", () => {
    const rows = parseAirbnbCsv(csv([{ Huésped: 'María, "Prueba" 山', Anuncio: "2 Casas" }], [...pending].reverse()));
    expect(rows[0]).toMatchObject({ status: "valid", guest: { name: 'María, "Prueba" 山', party: 3 } });
  });
  it("scans embedded newlines in ignored columns without retaining their values", () => {
    const text = csv([{ Detalles: 'texto\r\n"prueba", otro', Monto: "bad amount", Bebés: "unknown" }, { "Código de confirmación": "HMTEST5678" }]);
    expect(parseAirbnbCsv(text).map((r) => r.status)).toEqual(["valid", "valid"]);
    expect(JSON.stringify(parseAirbnbCsv(text))).not.toContain("texto");
  });
  it("ignores all non-reservation rows before validation and deduplicates reservations only", () => {
    const rows = parseAirbnbCsv(csv([
      { Tipo: "Payout", Huésped: "", Contacto: "invalid", Detalles: "SYNTHETIC SENSITIVE SENTINEL" },
      {}, { Tipo: "Tarifa de cancelación" }, { Tipo: "Reembolso de la tarifa de cancelación" }, { Tipo: "Ajuste" }, {},
    ]));
    expect(rows.map((r) => r.status)).toEqual(["ignored", "valid", "ignored", "ignored", "ignored", "ignored"]);
    expect(JSON.stringify(rows)).not.toContain("SENSITIVE");
  });
  it("ignores cancelled rows, without hiding a valid reservation with the same code", () => {
    expect(parseAirbnbCsv(csv([{ "Estado de la reservación": "Cancelado por Airbnb" }, {}])).map((r) => r.status)).toEqual(["ignored", "valid"]);
  });
  it.each([
    { "Fecha de inicio": "02/29/2027" }, { "Fecha de inicio": "2026-12-20" }, { "Fecha de finalización": "12/19/2026" },
    { "Fecha de la reservación": "13/01/2026" }, { "Código de confirmación": "HM<script>" },
  ])("isolates invalid row values %j without leaking them in the reason", (invalid) => {
    const rows = parseAirbnbCsv(csv([invalid, { "Código de confirmación": "HMOTHER123" }]));
    expect(rows[0]).toMatchObject({ status: "error" });
    expect(rows[0]).not.toHaveProperty("guest");
    expect(rows[1]).toMatchObject({ status: "valid" });
  });
  it.each([
    { values: { Contacto: "not a phone" }, omitted: "phone", warning: "sin teléfono" },
    { values: { Contacto: "1234" }, omitted: "phone", warning: "sin teléfono" },
    { values: { Contacto: "1".repeat(31) }, omitted: "phone", warning: "sin teléfono" },
    { values: { Huésped: "Synthetic\u0001Name" }, omitted: "name", warning: "sin nombre" },
    { values: { Huésped: "Test\nName" }, omitted: "name", warning: "sin nombre" },
    { values: { Huésped: "x".repeat(201) }, omitted: "name", warning: "sin nombre" },
    { values: { Adultos: "" }, omitted: "party", warning: "sin cantidad de huéspedes" },
    { values: { Niños: "" }, omitted: "party", warning: "sin cantidad de huéspedes" },
    { values: { Adultos: "60", Niños: "1" }, omitted: "party", warning: "sin cantidad de huéspedes" },
    { values: { Adultos: "0", Niños: "0" }, omitted: "party", warning: "sin cantidad de huéspedes" },
    { values: { Adultos: "1.5" }, omitted: "party", warning: "sin cantidad de huéspedes" },
    { values: { Niños: "-1" }, omitted: "party", warning: "sin cantidad de huéspedes" },
  ])("keeps useful fields and warns when $omitted is unusable", ({ values, omitted, warning }) => {
    const [row] = parseAirbnbCsv(csv([values]));
    expect(row).toMatchObject({ status: "valid", guest: { [omitted]: null }, warnings: [warning] });
    if (row.status === "valid" && omitted !== "name") expect(row.guest.name).toBe(base.Huésped);
    if (row.status === "valid" && omitted !== "phone") expect(row.guest.phone).toBe(base.Contacto);
  });
  it("rejects a row with no usable details", () => {
    const [row] = parseAirbnbCsv(csv([{ Huésped: "", Contacto: "bad", Adultos: "", Niños: "" }]));
    expect(row).toMatchObject({ status: "error", reason: expect.stringContaining("No hay datos aprovechables") });
    expect(row).not.toHaveProperty("guest");
  });
  it("does not accept a duplicate even when the first reservation has an error", () => {
    const rows = parseAirbnbCsv(csv([{ "Fecha de inicio": "invalid" }, {}]));
    expect(rows.map((r) => r.status)).toEqual(["error", "ignored"]);
    expect(rows[1]).toMatchObject({ reason: "Código duplicado." });
  });
  it("accepts a leap date and blank optional name/phone", () => {
    expect(parseAirbnbCsv(csv([{ "Fecha de inicio": "02/29/2028", "Fecha de finalización": "03/01/2028", Huésped: "", Contacto: "" }]))[0]).toMatchObject({ status: "valid", guest: { name: null, phone: null } });
  });
  it("ignores empty lines in CRLF and LF documents", () => {
    expect(parseAirbnbCsv(csv().replaceAll("\r\n", "\n\n") + "\n\n")).toHaveLength(1);
    expect(parseAirbnbCsv(csv() + '\r\n"","",  ,\r\n')).toHaveLength(1);
  });
  it("reports missing columns actionably and rejects duplicate headers", () => {
    expect(() => parseAirbnbCsv("Tipo\nReservación")).toThrow("Código de confirmación");
    expect(() => parseAirbnbCsv(csv([{}], [...pending, "Huésped"]))).toThrow("No se pudo leer");
  });
  it("accepts 100 header columns and rejects 101 before processing records", () => {
    const columns = [...pending, ...Array.from({ length: 100 - pending.length }, (_, i) => `Extra ${i}`)];
    expect(parseAirbnbCsv(csv([{}], columns))[0]).toMatchObject({ status: "valid" });
    expect(() => parseAirbnbCsv(csv([{}], [...columns, "Extra final"]))).toThrow("No se pudo leer el CSV");
  });
  it("rejects empty files and malformed quoting; isolates incorrect column counts", () => {
    expect(() => parseAirbnbCsv("\ufeff\r\n")).toThrow("vacío");
    expect(() => parseAirbnbCsv(csv() + '\n"unterminated')).toThrow("No se pudo leer");
    expect(() => parseAirbnbCsv(csv() + '\n"closed"bad')).toThrow("No se pudo leer");
    expect(() => parseAirbnbCsv(csv() + '\nun"quoted')).toThrow("No se pudo leer");
    expect(parseAirbnbCsv(csv() + ",extra")[0]).toMatchObject({ status: "error" });
  });
  it("enforces the byte and row limits including ignored rows", () => {
    expect(() => parseAirbnbCsv("é".repeat(AIRBNB_CSV_MAX_BYTES / 2 + 1))).toThrow("1 MB");
    expect(parseAirbnbCsv(csv(Array.from({ length: 2000 }, () => ({ Tipo: "Payout" }))))).toHaveLength(2000);
    expect(() => parseAirbnbCsv(csv(Array.from({ length: 2001 }, () => ({ Tipo: "Payout" }))))).toThrow("2000 filas");
  });
});

describe("listing mapping", () => {
  it("lists distinct CSV listings and retains dates without financial details", () => {
    const rows = parseAirbnbCsv(csv([{}, { Anuncio: "Casa completa", "Código de confirmación": "HMOTHER123" }, { "Código de confirmación": "HMTHIRD123" }]));
    expect(airbnbListings(rows)).toEqual(["Villa de prueba", "Casa completa"]);
    expect(rows[0]).toMatchObject({ listing: "Villa de prueba", start: "2026-12-20", end: "2026-12-23" });
    expect(JSON.stringify(rows)).not.toContain("100.50");
  });
  it("rejects duplicate listings, invalid UUIDs and extra keys", () => {
    const pair = { listing: "Villa", unitId: "22222222-2222-4222-8222-222222222222" };
    expect(airbnbMappingSchema.safeParse([pair, pair]).success).toBe(false);
    expect(airbnbMappingSchema.safeParse([{ ...pair, unitId: "bad" }]).success).toBe(false);
    expect(airbnbMappingSchema.safeParse([{ ...pair, extra: true }]).success).toBe(false);
  });
});
