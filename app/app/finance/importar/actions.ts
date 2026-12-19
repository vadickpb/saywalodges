"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { importAirbnbHistory, listImportUnits, listExistingAirbnbIncome, type AirbnbImportResult } from "@/lib/dal/finance-airbnb-import";
import { importAirbnbDetails } from "@/lib/dal/airbnb-csv";
import { MAX_AIRBNB_CSV_BYTES, AirbnbCsvError, parseAirbnbExport, type AirbnbExport, type ExportReservation } from "@/lib/domain/airbnb-export";
import type { AirbnbCsvRow } from "@/lib/domain/airbnb-csv";
import { GENERIC_ERROR, NO_CONTEXT_ERROR, getFinanceContext } from "../_lib/context";

export type PreviewRow = { line: number; code?: string; status: "Se importará" | "Ya importada" | "Se actualizará" | "Con advertencia" | "Error" | "Ignorada"; reason: string; warnings: string[] };
export type AirbnbImportState =
  | { ok: false; error: string }
  | { ok: true; mode: "preview"; summary: AirbnbExport & { preview: PreviewRow[]; mapping: Record<string, string>; needsFxRate: boolean } }
  | { ok: true; mode: "import"; result: AirbnbImportResult & { calendar: number; review: PreviewRow[]; pending: { code: string; date: string | null; currency: string }[]; totals: AirbnbExport["totals"] } };
const optionsSchema = z.object({ mode: z.enum(["preview", "import"]), mapping: z.record(z.string().max(1000), z.uuid()), fxRate: z.string().trim().max(12).optional() });
const fail = (error: string): AirbnbImportState => ({ ok: false, error });
const emptyResult: AirbnbImportResult = { inserted: 0, updated: 0, duplicates: 0, skippedFuture: 0, skippedOverlap: 0, commissions: 0 };

export async function airbnbImportAction(_prev: AirbnbImportState | null, formData: FormData): Promise<AirbnbImportState> {
  const ctx = await getFinanceContext();
  if (!ctx) return fail(NO_CONTEXT_ERROR);
  if (!ctx.isOwner) return fail("Solo el dueño puede importar de Airbnb.");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Elige el archivo CSV de Airbnb.");
  if (file.size > MAX_AIRBNB_CSV_BYTES) return fail("El archivo supera 2 MB.");
  const rawMapping = formData.get("mapping") ?? "{}";
  if (typeof rawMapping !== "string" || rawMapping.length > MAX_AIRBNB_CSV_BYTES) return fail("Emparejamiento inválido.");
  let mappingInput: unknown;
  try { mappingInput = JSON.parse(rawMapping); } catch { return fail("Emparejamiento inválido."); }
  const options = optionsSchema.safeParse({ mode: formData.get("mode"), mapping: mappingInput, fxRate: formData.get("fxRate") ?? undefined });
  if (!options.success) return fail("Revisa los datos del formulario.");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
  catch { return fail("El archivo debe estar en UTF-8. Exporta de nuevo el CSV de Airbnb."); }
  try {
    // Re-parse every request: the client never supplies amounts or trusted guest data.
    const parsed = parseAirbnbExport(text);
    const reservations = parsed.rows.filter((r): r is ExportReservation => r.kind === "reservation");
    const units = await listImportUnits(ctx.supabase, ctx.orgId);
    const mapping: Record<string, string> = Object.create(null);
    for (const listing of parsed.listings) {
      const supplied = Object.hasOwn(options.data.mapping, listing) ? options.data.mapping[listing] : undefined;
      if (supplied && !units.some((u) => u.id === supplied)) return fail("Empareja cada anuncio con una casa de esta organización.");
      const exact = units.filter((u) => u.name === listing);
      const unitId = supplied ?? (exact.length === 1 ? exact[0].id : undefined);
      if (unitId) mapping[listing] = unitId;
    }
    const apply = options.data.mode === "import";
    if (apply && parsed.listings.some((l) => !mapping[l])) return fail("Empareja todos los anuncios con una casa antes de importar.");
    if (apply && reservations.length === 0) return fail("No hay reservas para importar.");
    const needsFxRate = parsed.kind === "paid" && reservations.some((r) => r.currency === "USD");
    const fx = options.data.fxRate ? Number(options.data.fxRate.replace(",", ".")) : undefined;
    if (fx !== undefined && !(fx > 0 && fx < 100)) return fail("Tipo de cambio inválido (entre 0 y 100).");
    if (apply && needsFxRate && fx === undefined) return fail("Hay reservas en USD: indica el tipo de cambio (S/ por 1 USD).");
    const detailRows: AirbnbCsvRow[] = reservations.map((r) => ({ line: r.line, code: r.code, status: "valid", guest: { ...r.guest, code: r.code }, listing: r.listing, start: r.start, end: r.end, warnings: r.warnings }));
    const pairs = Object.entries(mapping).map(([listing, unitId]) => ({ listing, unitId }));
    // Preview RPC is read-only; applying details always precedes writing finance.
    const existing = parsed.kind === "paid" ? await listExistingAirbnbIncome(ctx.supabase, ctx.orgId, reservations.map((r) => r.code)) : [];
    const details = await importAirbnbDetails(detailRows, ctx.orgId, apply, pairs);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    const preview = parsed.rows.map((r): PreviewRow => {
      if (r.kind !== "reservation") return { line: r.line, status: r.kind === "error" ? "Error" : "Ignorada", reason: "reason" in r ? r.reason ?? "Incluido en la reserva" : "Transferencia al banco: no se registra como ingreso", warnings: r.warnings };
      const detail = details.find((d) => d.line === r.line);
      const warnings = [...r.warnings];
      if (detail && (detail.status === "missing" || detail.status === "error")) warnings.push(detail.reason ?? "Revisa el calendario.");
      const old = existing.find((e) => e.external_ref === `airbnb:${r.code}`);
      const changed = old?.source === "airbnb_csv" && (old.amount_cents !== r.depositedCents || old.unit_id !== mapping[r.listing] || old.stay_start !== r.start || old.stay_end !== r.end);
      const future = parsed.kind === "paid" && r.end > today;
      if (future) warnings.push("Se registrará cuando termine la estadía");
      const complete = parsed.kind === "pending" && detail?.status === "complete";
      return { line: r.line, code: r.code, status: warnings.length ? "Con advertencia" : old ? changed ? "Se actualizará" : "Ya importada" : complete ? "Ya importada" : "Se importará",
        reason: future ? "Se registrará cuando termine la estadía" : old ? changed ? "Se corregirá el ingreso previo de Airbnb" : "El ingreso ya estaba registrado" : detail?.reason ?? "Reserva validada", warnings };
    });
    if (!apply) return { ok: true, mode: "preview", summary: { ...parsed, preview, mapping, needsFxRate } };
    let result = emptyResult;
    if (parsed.kind === "paid") {
      const finance = await importAirbnbHistory(ctx.supabase, ctx.orgId, reservations.map((r) => ({
        ref: r.code, unit_id: mapping[r.listing], stay_start: r.start, stay_end: r.end, occurred_on: r.occurredOn,
        guest: r.guest.name, guests: r.guest.party, currency: r.currency, gross_cents: r.grossCents,
        fee_cents: r.serviceFeeCents + r.fastPayFeeCents, fast_fee_cents: r.fastPayFeeCents, net_cents: r.depositedCents, adjust_cents: r.adjustmentCents,
      })), fx);
      if (!finance.ok) {
        revalidatePath("/app/calendar", "layout");
        return fail("El calendario se procesó, pero no se pudieron registrar los ingresos. Vuelve a importar el archivo para reintentarlo sin duplicados.");
      }
      result = finance.result;
    }
    const review = preview.filter((r) => r.status === "Error" || r.status === "Con advertencia");
    if (result.skippedOverlap) review.push({ line: 0, status: "Con advertencia", warnings: [], reason: `${result.skippedOverlap} ingresos omitidos por coincidencia de unidad y fechas: revisa Dinero antes de registrar a mano.` });
    revalidatePath("/app/finance", "layout");
    revalidatePath("/app/calendar", "layout");
    return { ok: true, mode: "import", result: { ...result, calendar: details.filter((d) => d.status === "updated" || d.status === "complete").length, review,
      pending: parsed.kind === "pending" ? reservations.map((r) => ({ code: r.code, date: r.expectedPayoutDate, currency: r.currency })) : [], totals: parsed.totals } };
  } catch (error) {
    unstable_rethrow(error);
    return fail(error instanceof AirbnbCsvError ? error.message : GENERIC_ERROR);
  }
}
