import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/dal/finance-airbnb-import", () => ({ syncAirbnbReceivables: vi.fn(), listImportUnits: vi.fn(), importAirbnbHistory: vi.fn(), listExistingAirbnbIncome: vi.fn() }));
vi.mock("@/lib/dal/airbnb-csv", () => ({ importAirbnbDetails: vi.fn() }));
vi.mock("../_lib/context", () => ({ getFinanceContext: vi.fn(), GENERIC_ERROR: "generic", NO_CONTEXT_ERROR: "no-context" }));
import { syncAirbnbReceivables, listImportUnits, importAirbnbHistory, listExistingAirbnbIncome } from "@/lib/dal/finance-airbnb-import";
import { importAirbnbDetails } from "@/lib/dal/airbnb-csv";
import { getFinanceContext } from "../_lib/context";
import { exportFixture, pendingHeader, paidHeader } from "@/lib/domain/airbnb-export.fixtures";
import { airbnbImportAction } from "./actions";
const ORG = "bf88f504-051f-4fdc-ab73-4fa12d715817";
const UNIT = "ee204001-0000-4000-8000-000000000001";
const supabase = {};
function form(mode = "preview", text = exportFixture()) {
  const data = new FormData(); data.set("mode", mode);
  data.set("file", new File([text], "synthetic.csv")); return data;
}
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
  vi.mocked(getFinanceContext).mockResolvedValue({ supabase, orgId: ORG, isOwner: true } as never);
  vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "Casa Prueba" }]);
  vi.mocked(listExistingAirbnbIncome).mockResolvedValue([]);
  vi.mocked(importAirbnbDetails).mockResolvedValue([{ line: 2, code: "HMTEST1234", status: "updated", reason: "Coincide por código" }]);
  vi.mocked(syncAirbnbReceivables).mockResolvedValue({ inserted: 1, updated: 0, removed: 0 });
  vi.mocked(importAirbnbHistory).mockResolvedValue({ ok: true, result: { inserted: 1, updated: 0, duplicates: 0, skippedFuture: 0, skippedOverlap: 0, commissions: 1 } });
});
afterEach(() => vi.useRealTimers());
describe("unified Airbnb action", () => {
  it("rejects non-owner before processing personal data", async () => {
    vi.mocked(getFinanceContext).mockResolvedValue({ supabase, orgId: ORG, isOwner: false } as never);
    expect(await airbnbImportAction(null, form())).toMatchObject({ ok: false });
    expect(listImportUnits).not.toHaveBeenCalled(); expect(importAirbnbDetails).not.toHaveBeenCalled();
  });
  it("previews without writing and prefills exact listing names", async () => {
    expect(await airbnbImportAction(null, form("preview", exportFixture(paidHeader)))).toMatchObject({ ok: true, mode: "preview", summary: { kind: "paid", mapping: { "Casa Prueba": UNIT } } });
    // Regression: a null-prototype object cannot cross the Server→Client Component boundary.
    const state = await airbnbImportAction(null, form("preview", exportFixture(paidHeader)));
    if (!state.ok || state.mode !== "preview") throw new Error("expected preview");
    const plain = (value: unknown): boolean => value === null || typeof value !== "object"
      || ((Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype) && Object.values(value).every(plain));
    expect(plain(state)).toBe(true);
    expect(importAirbnbDetails).toHaveBeenCalledWith(expect.any(Array), ORG, false, [{ listing: "Casa Prueba", unitId: UNIT }]);
    expect(importAirbnbHistory).not.toHaveBeenCalled();
  });
  it("blocks unmapped listings and foreign units before any write", async () => {
    vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "Other" }]);
    expect(await airbnbImportAction(null, form("import"))).toMatchObject({ ok: false, error: expect.stringContaining("Empareja") });
    const data = form("import"); data.set("mapping", JSON.stringify({ "Casa Prueba": ORG }));
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false });
    expect(importAirbnbDetails).not.toHaveBeenCalled(); expect(importAirbnbHistory).not.toHaveBeenCalled();
  });
  it("accepts a non-RFC guid in the org and rejects the same guid outside it", async () => {
    const guid = "11111111-1111-1111-1111-111111111111";
    const data = form("import");
    data.set("mapping", JSON.stringify({ "Casa Prueba": guid }));
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false, error: expect.stringContaining("esta organización") });
    expect(importAirbnbDetails).not.toHaveBeenCalled();
    vi.mocked(listImportUnits).mockResolvedValue([{ id: guid, name: "Different name" }]);
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: true, mode: "import", mapping: { "Casa Prueba": guid } });
    expect(importAirbnbDetails).toHaveBeenCalledWith(expect.any(Array), ORG, true, [{ listing: "Casa Prueba", unitId: guid }]);
  });
  type ExistingIncome = Awaited<ReturnType<typeof listExistingAirbnbIncome>>[number];
  const priorIncome: ExistingIncome = { external_ref: "airbnb:HMTEST1234", source: "airbnb_csv", amount_cents: 8500, stay_start: "2026-11-28", stay_end: "2026-11-30", unit_id: UNIT, occurred_on: "2026-12-01", currency: "PEN", fx_rate_pen: null };
  it.each([pendingHeader, paidHeader])("prefills a renamed listing from consistent prior CSV imports (%s)", async (header) => {
    vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "New calendar name" }]);
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([priorIncome, { ...priorIncome, external_ref: "airbnb:HMTEST5678" }]);
    const csv = exportFixture(header, [{}, { "Código de confirmación": "HMTEST5678" }]);
    expect(await airbnbImportAction(null, form("preview", csv))).toMatchObject({ summary: { mapping: { "Casa Prueba": UNIT } } });
    expect(listExistingAirbnbIncome).toHaveBeenCalledWith(supabase, ORG, ["HMTEST1234", "HMTEST5678"]);
    expect(importAirbnbHistory).not.toHaveBeenCalled();
  });
  it("does not infer a house when prior entries for a listing disagree", async () => {
    const otherUnit = "11111111-1111-1111-1111-111111111111";
    vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "New name" }, { id: otherUnit, name: "Other" }]);
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([priorIncome, { ...priorIncome, external_ref: "airbnb:HMTEST5678", unit_id: otherUnit }]);
    expect(await airbnbImportAction(null, form("preview", exportFixture(paidHeader, [{}, { "Código de confirmación": "HMTEST5678" }])))).toMatchObject({ summary: { mapping: {} } });
    expect(importAirbnbDetails).toHaveBeenCalledWith(expect.any(Array), ORG, false, []);
  });
  it("ignores other sources and units outside the org for historical prefill", async () => {
    vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "New name" }]);
    const entries: ExistingIncome[] = [{ ...priorIncome, source: "manual" }, { ...priorIncome, unit_id: ORG }, { ...priorIncome, unit_id: null }];
    for (const entry of entries) {
      vi.mocked(listExistingAirbnbIncome).mockResolvedValue([entry]);
      expect(await airbnbImportAction(null, form())).toMatchObject({ summary: { mapping: {} } });
    }
  });
  it("keeps the supplied mapping ahead of the historical suggestion", async () => {
    const otherUnit = "11111111-1111-1111-1111-111111111111";
    vi.mocked(listImportUnits).mockResolvedValue([{ id: UNIT, name: "New name" }, { id: otherUnit, name: "Other" }]);
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([priorIncome]);
    const data = form(); data.set("mapping", JSON.stringify({ "Casa Prueba": otherUnit }));
    expect(await airbnbImportAction(null, data)).toMatchObject({ summary: { mapping: { "Casa Prueba": otherUnit } } });
  });
  it("preserves an explicit clear across previews instead of restoring exact or historical prefill", async () => {
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([priorIncome]);
    expect(await airbnbImportAction(null, form())).toMatchObject({ summary: { mapping: { "Casa Prueba": UNIT } } });
    const data = form(); data.set("mapping", JSON.stringify({ "Casa Prueba": "" }));
    for (let i = 0; i < 2; i++) {
      const state = await airbnbImportAction(null, data);
      expect(state).toMatchObject({ ok: true, mode: "preview", summary: { mapping: { "Casa Prueba": "" } } });
      expect(importAirbnbDetails).toHaveBeenLastCalledWith(expect.any(Array), ORG, false, []);
      if (!state.ok || state.mode !== "preview") throw new Error("expected preview");
      data.set("mapping", JSON.stringify(state.summary.mapping));
    }
    vi.mocked(importAirbnbDetails).mockClear();
    data.set("mode", "import");
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false, error: expect.stringContaining("Empareja todos") });
    expect(importAirbnbDetails).not.toHaveBeenCalled();
    expect(importAirbnbHistory).not.toHaveBeenCalled();
  });
  it("never imports finance for pending files including USD", async () => {
    expect(await airbnbImportAction(null, form("import", exportFixture(pendingHeader, [{ Moneda: "USD" }])))).toMatchObject({ ok: true, mode: "import", result: { inserted: 0, calendar: 1, pending: [{ date: "2026-12-01" }] } });
    expect(importAirbnbDetails).toHaveBeenCalledWith(expect.any(Array), ORG, true, expect.any(Array));
    expect(importAirbnbHistory).not.toHaveBeenCalled();
  });
  it("excludes already paid references from the pending result totals", async () => {
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([priorIncome]);
    expect(await airbnbImportAction(null, form())).toMatchObject({ summary: { totals: {}, preview: [{ notes: ["Ya pagada: no se sumará a por cobrar."] }] } });
    expect(await airbnbImportAction(null, form("import"))).toMatchObject({ ok: true, result: { pending: [], totals: {} } });
  });
  it("can clear the entire snapshot with a valid empty pending export", async () => {
    vi.mocked(importAirbnbDetails).mockResolvedValue([]);
    vi.mocked(syncAirbnbReceivables).mockResolvedValue({ inserted: 0, updated: 0, removed: 2 });
    expect(await airbnbImportAction(null, form("import", pendingHeader))).toMatchObject({ ok: true, result: { pending: [], receivables: { removed: 2 } } });
    expect(syncAirbnbReceivables).toHaveBeenCalledWith(supabase, ORG, []);
  });
  it("saves a pending snapshot after details with server parsed amounts and no guest data", async () => {
    const data = form("import"); data.set("net_cents", "999999");
    expect(await airbnbImportAction(null, data)).toMatchObject({ result: { receivables: { inserted: 1, removed: 0 } } });
    expect(syncAirbnbReceivables).toHaveBeenCalledWith(supabase, ORG, [{ org_id: ORG, ref_code: "HMTEST1234", unit_id: UNIT, stay_start: "2026-11-28", stay_end: "2026-11-30", currency: "PEN", net_cents: 8500, gross_cents: 10000, fee_cents: 1500, expected_on: "2026-12-01" }]);
    expect(vi.mocked(importAirbnbDetails).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(syncAirbnbReceivables).mock.invocationCallOrder[0]);
  });
  it("never replaces a pending snapshot with a file containing invalid rows", async () => {
    expect(await airbnbImportAction(null, form("import", exportFixture(pendingHeader, [{}, { "Código de confirmación": "bad" }])))).toMatchObject({ ok: false });
    expect(syncAirbnbReceivables).not.toHaveBeenCalled();
    expect(importAirbnbDetails).not.toHaveBeenCalled();
  });
  it("keeps pending preview read only and hides RPC failures", async () => {
    expect(await airbnbImportAction(null, form())).toMatchObject({ summary: { preview: [{ status: "Se guardará como por cobrar" }] } });
    expect(syncAirbnbReceivables).not.toHaveBeenCalled();
    vi.mocked(syncAirbnbReceivables).mockResolvedValue(null);
    expect(await airbnbImportAction(null, form("import"))).toEqual({ ok: false, error: "generic" });
  });
  it("applies details before finance using server parsed deposited amount", async () => {
    const data = form("import", exportFixture(paidHeader, [{ Monto: "70.00" }])); data.set("net_cents", "999999");
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: true, mode: "import", result: { inserted: 1 } });
    expect(importAirbnbHistory).toHaveBeenCalledWith(supabase, ORG, [expect.objectContaining({ net_cents: 7000, gross_cents: 10000, fee_cents: 1500, guests: 3, unit_id: UNIT })], undefined);
    expect(vi.mocked(importAirbnbDetails).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(importAirbnbHistory).mock.invocationCallOrder[0]);
  });
  it("shows already imported and corrected income in preview", async () => {
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([{ external_ref: "airbnb:HMTEST1234", source: "airbnb_csv", amount_cents: 10000, stay_start: "2026-11-28", stay_end: "2026-11-30", unit_id: UNIT, occurred_on: "2026-12-01", currency: "PEN", fx_rate_pen: null }]);
    expect(await airbnbImportAction(null, form("preview", exportFixture(paidHeader)))).toMatchObject({ summary: { preview: [{ status: "Se actualizará" }] } });
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([{ external_ref: "airbnb:HMTEST1234", source: "airbnb_csv", amount_cents: 8500, stay_start: "2026-11-28", stay_end: "2026-11-30", unit_id: UNIT, occurred_on: "2026-12-01", currency: "PEN", fx_rate_pen: null }]);
    expect(await airbnbImportAction(null, form("preview", exportFixture(paidHeader)))).toMatchObject({ summary: { preview: [{ status: "Ya importada" }] } });
  });
  it("keeps past paid missing calendar matches informational", async () => {
    vi.mocked(importAirbnbDetails).mockResolvedValue([{ line: 2, code: "HMTEST1234", status: "missing", reason: "No está en el calendario" }]);
    expect(await airbnbImportAction(null, form("import", exportFixture(paidHeader)))).toMatchObject({ result: { inserted: 1, review: [], reviewCount: 0 } });
  });
  it("explains future paid stays", async () => {
    expect(await airbnbImportAction(null, form("preview", exportFixture(paidHeader, [{ "Fecha de inicio": "12/20/2026", "Fecha de finalización": "12/22/2026" }])))).toMatchObject({ summary: { preview: [{ status: "Se registrará al terminar la estadía", warnings: [], notes: ["Se registrará cuando termine la estadía"] }] } });
  });
  it("does not send informational notes or deferred income to manual review", async () => {
    const csv = exportFixture(paidHeader, [
      { Huésped: "", Contacto: "", Adultos: "", "Fecha de inicio": "12/20/2026", "Fecha de finalización": "12/22/2026" },
      { Tipo: "Ajuste", Monto: "-5" },
    ]);
    vi.mocked(importAirbnbHistory).mockResolvedValue({ ok: true, result: { inserted: 0, updated: 0, duplicates: 0, skippedFuture: 1, skippedOverlap: 0, commissions: 0 } });
    expect(await airbnbImportAction(null, form("preview", csv))).toMatchObject({ summary: { preview: [
      { status: "Se registrará al terminar la estadía", warnings: [], notes: ["sin nombre", "sin teléfono", "sin cantidad de huéspedes", expect.stringContaining("Ajuste"), "Se registrará cuando termine la estadía"] }, { status: "Ignorada" },
    ] } });
    expect(await airbnbImportAction(null, form("import", csv))).toMatchObject({ result: { review: [], reviewCount: 0, skippedFuture: 1 } });
  });
  it("preserves update status with a separate actionable warning and counts only review rows", async () => {
    vi.mocked(listExistingAirbnbIncome).mockResolvedValue([{ external_ref: "airbnb:HMTEST1234", source: "airbnb_csv", amount_cents: 10000, stay_start: "2026-11-28", stay_end: "2026-11-30", unit_id: UNIT, occurred_on: "2026-12-01", currency: "PEN", fx_rate_pen: null }]);
    const csv = exportFixture(paidHeader, [{ Monto: "70" }, { "Código de confirmación": "bad" }]);
    expect(await airbnbImportAction(null, form("preview", csv))).toMatchObject({ summary: { preview: [
      { status: "Se actualizará", warnings: [expect.stringContaining("Lo depositado no cuadra")] }, { status: "Error" },
    ] } });
    expect(await airbnbImportAction(null, form("import", csv))).toMatchObject({ result: { reviewCount: 2 } });
  });
  it("keeps missing pending calendar matches actionable", async () => {
    vi.mocked(importAirbnbDetails).mockResolvedValue([{ line: 2, code: "HMTEST1234", status: "missing", reason: "No está en el calendario" }]);
    expect(await airbnbImportAction(null, form("import"))).toMatchObject({ result: { reviewCount: 1, review: [{ status: "Se guardará como por cobrar", warnings: ["No está en el calendario"] }] } });
  });
  it("includes each skipped overlap in the review count", async () => {
    vi.mocked(importAirbnbHistory).mockResolvedValue({ ok: true, result: { inserted: 0, updated: 0, duplicates: 0, skippedFuture: 0, skippedOverlap: 2, commissions: 0 } });
    expect(await airbnbImportAction(null, form("import", exportFixture(paidHeader)))).toMatchObject({ result: { reviewCount: 2, review: [{ status: "Ignorada", warnings: [expect.stringContaining("ingresos existentes")] }] } });
  });
  it("requires FX for paid USD before applying details", async () => {
    const data = form("import", exportFixture(paidHeader, [{ Moneda: "USD" }]));
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false, error: expect.stringContaining("tipo de cambio") });
    expect(importAirbnbDetails).not.toHaveBeenCalled();
    data.set("fxRate", "3.7"); await airbnbImportAction(null, data);
    expect(importAirbnbHistory).toHaveBeenCalledWith(supabase, ORG, expect.any(Array), 3.7);
  });
  it("rejects non UTF-8 and oversized inputs", async () => {
    const data = form(); data.set("file", new File([new Uint8Array([0xff, 0xfe])], "invalid.csv"));
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false, error: expect.stringContaining("UTF-8") });
    data.set("file", new File(["x".repeat(2 * 1024 * 1024 + 1)], "large.csv"));
    expect(await airbnbImportAction(null, data)).toMatchObject({ ok: false, error: "El archivo supera 2 MB." });
  });
  it("hides database messages and explains partial calendar success", async () => {
    vi.mocked(importAirbnbHistory).mockResolvedValue({ ok: false });
    expect(await airbnbImportAction(null, form("import", exportFixture(paidHeader)))).toMatchObject({ ok: false, error: expect.stringContaining("El calendario se procesó") });
    vi.mocked(importAirbnbDetails).mockRejectedValue(new Error("private row and phone"));
    expect(await airbnbImportAction(null, form())).toEqual({ ok: false, error: "generic" });
  });
});
