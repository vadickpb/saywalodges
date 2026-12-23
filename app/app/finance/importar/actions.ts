"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { syncAirbnbReceivables, importAirbnbHistory, listImportUnits, listExistingAirbnbIncome, type AirbnbImportResult } from "@/lib/dal/finance-airbnb-import";
import { importAirbnbDetails } from "@/lib/dal/airbnb-csv";
import { MAX_AIRBNB_CSV_BYTES, AirbnbCsvError, parseAirbnbExport, type AirbnbExport, type ExportReservation } from "@/lib/domain/airbnb-export";
import { summarizePendingImport } from "@/lib/domain/airbnb-receivables";
import type { AirbnbCsvRow } from "@/lib/domain/airbnb-csv";
import { GENERIC_ERROR, NO_CONTEXT_ERROR, getFinanceContext } from "../_lib/context";

export type PreviewRow = { line: number; code?: string; status: "Se guardará como por cobrar" | "Se importará" | "Ya importada" | "Se actualizará" | "Se registrará al terminar la estadía" | "Error" | "Ignorada"; reason: string; warnings: string[]; notes: string[] };
export type AirbnbImportState =
  | { ok: false; error: string }
  | { ok: true; mode: "preview"; summary: AirbnbExport & { preview: PreviewRow[]; mapping: Record<string, string>; needsFxRate: boolean } }
  | { ok: true; mode: "import"; mapping: Record<string, string>; result: AirbnbImportResult & { receivables: { inserted: number; updated: number; removed: number } | null; calendar: number; review: PreviewRow[]; reviewCount: number; pending: { code: string; date: string | null; currency: string }[]; totals: AirbnbExport["totals"] } };
const optionsSchema = z.object({ mode: z.enum(["preview", "import"]), mapping: z.record(z.string().max(1000), z.union([z.guid(), z.literal("")])).refine((mapping) => Object.keys(mapping).length <= 5000), fxRate: z.string().trim().max(12).optional() });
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
    const unitIds = new Set(units.map((u) => u.id));
    // Read-only, session/RLS and org-scoped. Pending exports can also reuse a previous paid import.
    const existing = await listExistingAirbnbIncome(ctx.supabase, ctx.orgId, reservations.map((r) => r.code));
    const listingByRef = new Map(reservations.map((r) => [`airbnb:${r.code}`, r.listing]));
    const historicalUnits = new Map<string, Set<string | null>>();
    for (const entry of existing) {
      const listing = entry.external_ref ? listingByRef.get(entry.external_ref) : undefined;
      if (listing === undefined || entry.source !== "airbnb_csv") continue;
      const ids = historicalUnits.get(listing) ?? new Set<string | null>();
      ids.add(entry.unit_id);
      historicalUnits.set(listing, ids);
    }
    const unitsByName = new Map<string, string[]>();
    for (const u of units) unitsByName.set(u.name, [...(unitsByName.get(u.name) ?? []), u.id]);
    // Plain object (not a null prototype): it is returned to a Client Component and must be serializable.
    // Keys only ever come from parsed.listings and are read with Object.hasOwn, so no prototype lookups happen.
    const mapping: Record<string, string> = {};
    for (const listing of parsed.listings) {
      const supplied = Object.hasOwn(options.data.mapping, listing) ? options.data.mapping[listing] : undefined;
      if (supplied && !unitIds.has(supplied)) return fail("Empareja cada anuncio con una casa de esta organización.");
      const exact = unitsByName.get(listing) ?? [];
      const historical = historicalUnits.get(listing);
      const prior = historical?.size === 1 ? [...historical][0] : undefined;
      const unitId = supplied ?? (prior && unitIds.has(prior) ? prior : exact.length === 1 ? exact[0] : undefined);
      // An explicit empty choice suppresses prefill and survives subsequent previews in this session.
      if (unitId !== undefined) Object.defineProperty(mapping, listing, { value: unitId, enumerable: true, writable: true, configurable: true });
    }
    const unitFor = (listing: string) => (Object.hasOwn(mapping, listing) ? mapping[listing] : undefined);
    const apply = options.data.mode === "import";
    if (apply && parsed.listings.some((l) => !unitFor(l))) return fail("Empareja todos los anuncios con una casa antes de importar.");
    if (apply && parsed.kind === "paid" && reservations.length === 0) return fail("No hay reservas para importar.");
    if (apply && parsed.kind === "pending" && parsed.rows.some((r) => r.kind === "error")) return fail("Corrige las filas con error antes de reemplazar lo por cobrar.");
    const needsFxRate = parsed.kind === "paid" && reservations.some((r) => r.currency === "USD");
    const fx = options.data.fxRate ? Number(options.data.fxRate.replace(",", ".")) : undefined;
    if (fx !== undefined && !(fx > 0 && fx < 100)) return fail("Tipo de cambio inválido (entre 0 y 100).");
    if (apply && needsFxRate && fx === undefined) return fail("Hay reservas en USD: indica el tipo de cambio (S/ por 1 USD).");
    const detailRows: AirbnbCsvRow[] = reservations.map((r) => ({ line: r.line, code: r.code, status: "valid", guest: { ...r.guest, code: r.code }, listing: r.listing, start: r.start, end: r.end, warnings: r.warnings }));
    const pairs = Object.entries(mapping).filter(([, unitId]) => unitId !== "").map(([listing, unitId]) => ({ listing, unitId }));
    // Preview RPC is read-only; applying details always precedes writing finance.
    const details = await importAirbnbDetails(detailRows, ctx.orgId, apply, pairs);
    const detailsByLine = new Map(details.map((d) => [d.line, d]));
    const existingByRef = new Map((parsed.kind === "paid" ? existing : []).map((e) => [e.external_ref, e]));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    const pendingSummary = summarizePendingImport(parsed.kind === "pending" ? reservations : [], existing.filter((e) => e.source === "airbnb_csv").map((e) => e.external_ref));
    const pendingCodes = new Set(pendingSummary.pending.map((r) => r.code));
    const preview = parsed.rows.map((r): PreviewRow => {
      if (r.kind !== "reservation") return { line: r.line, status: r.kind === "error" ? "Error" : "Ignorada", reason: "reason" in r ? r.reason ?? "Incluido en la reserva" : "Transferencia al banco: no se registra como ingreso", warnings: r.warnings, notes: r.notes };
      const detail = detailsByLine.get(r.line);
      const warnings = [...r.warnings];
      const notes = [...r.notes];
      if (parsed.kind === "pending" && !pendingCodes.has(r.code)) notes.push("Ya pagada: no se sumará a por cobrar.");
      if (detail && (detail.status === "missing" || detail.status === "error")) {
        const message = detail.reason ?? "Revisa el calendario.";
        if (detail.status === "missing" && parsed.kind === "paid" && r.end <= today) notes.push(message);
        else warnings.push(message);
      }
      const old = existingByRef.get(`airbnb:${r.code}`);
      const changed = old?.source === "airbnb_csv" && (old.amount_cents !== r.depositedCents || old.unit_id !== unitFor(r.listing) || old.stay_start !== r.start || old.stay_end !== r.end
        || old.occurred_on !== r.occurredOn || old.currency !== r.currency || (r.currency === "USD" && fx !== undefined && old.fx_rate_pen !== fx));
      const future = parsed.kind === "paid" && r.end > today;
      if (future) notes.push("Se registrará cuando termine la estadía");
      if (old && old.source !== "airbnb_csv") warnings.push("Ya hay un ingreso de otra fuente con esta referencia: revisa Dinero; no se modificará.");
      const complete = parsed.kind === "pending" && detail?.status === "complete";
      return { line: r.line, code: r.code, status: parsed.kind === "pending" ? "Se guardará como por cobrar" : future ? "Se registrará al terminar la estadía" : old ? changed ? "Se actualizará" : "Ya importada" : complete ? "Ya importada" : "Se importará",
        reason: future ? "Se registrará cuando termine la estadía" : old ? changed ? "Se corregirá el ingreso previo de Airbnb" : "El ingreso ya estaba registrado" : detail?.reason ?? "Reserva validada", warnings, notes };
    });
    if (!apply) return { ok: true, mode: "preview", summary: { ...parsed, totals: parsed.kind === "pending" ? pendingSummary.totals : parsed.totals, preview, mapping, needsFxRate } };
    let result = emptyResult;
    let receivables = null;
    if (parsed.kind === "pending") {
      receivables = await syncAirbnbReceivables(ctx.supabase, ctx.orgId, reservations.map((r) => ({
        org_id: ctx.orgId, ref_code: r.code, unit_id: unitFor(r.listing), stay_start: r.start, stay_end: r.end,
        currency: r.currency, net_cents: r.depositedCents, gross_cents: r.grossCents, fee_cents: r.serviceFeeCents + r.fastPayFeeCents, expected_on: r.expectedPayoutDate,
      })));
      if (!receivables) { revalidatePath("/app/calendar", "layout"); return fail(GENERIC_ERROR); }
    }
    if (parsed.kind === "paid") {
      const finance = await importAirbnbHistory(ctx.supabase, ctx.orgId, reservations.map((r) => ({
        ref: r.code, unit_id: unitFor(r.listing), stay_start: r.start, stay_end: r.end, occurred_on: r.occurredOn,
        guest: r.guest.name, guests: r.guest.party, currency: r.currency, gross_cents: r.grossCents,
        fee_cents: r.serviceFeeCents + r.fastPayFeeCents, fast_fee_cents: r.fastPayFeeCents, net_cents: r.depositedCents, adjust_cents: r.adjustmentCents,
      })), fx);
      if (!finance.ok) {
        revalidatePath("/app/calendar", "layout");
        return fail("El calendario se procesó, pero no se pudieron registrar los ingresos. Vuelve a importar el archivo para reintentarlo sin duplicados.");
      }
      result = finance.result;
    }
    const review = preview.filter((r) => r.status === "Error" || r.warnings.length > 0);
    const reviewCount = review.length + result.skippedOverlap;
    if (result.skippedOverlap) review.push({ line: 0, status: "Ignorada", notes: [], warnings: ["Coincidencia con ingresos existentes: revisa Dinero antes de registrar a mano."], reason: `${result.skippedOverlap} ingresos omitidos por coincidencia de unidad y fechas.` });
    revalidatePath("/app/finance", "layout");
    revalidatePath("/app/calendar", "layout");
    return { ok: true, mode: "import", mapping, result: { ...result, receivables, calendar: details.filter((d) => d.status === "updated" || d.status === "complete").length, review, reviewCount,
      pending: pendingSummary.pending, totals: parsed.kind === "pending" ? pendingSummary.totals : parsed.totals } };
  } catch (error) {
    unstable_rethrow(error);
    return fail(error instanceof AirbnbCsvError ? error.message : GENERIC_ERROR);
  }
}
