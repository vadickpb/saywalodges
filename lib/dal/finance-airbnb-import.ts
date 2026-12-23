import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/database.types";
import { summarizeAirbnb, type AirbnbPaid, type AirbnbReceivable } from "@/lib/domain/airbnb-receivables";

// SD-419: writes the parsed Airbnb history into the ledger through the owner-only RPC (role and org are
// checked inside the database; RLS-free definer function, session client only). Failures are logged and
// reported as a generic {ok:false}; the database error text never reaches the client.

type Client = SupabaseClient<Database>;

const resultSchema = z.object({
  inserted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  skipped_future: z.number().int().nonnegative(),
  skipped_overlap: z.number().int().nonnegative(),
  commissions: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative().default(0),
});
export type AirbnbImportResult = { inserted: number; updated: number; duplicates: number; skippedFuture: number; skippedOverlap: number; commissions: number };

export async function listImportUnits(supabase: Client, orgId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from("units").select("id, name").eq("org_id", orgId).order("name");
  if (error) {
    console.error("listImportUnits failed");
    throw new Error("No se pudieron cargar las casas.");
  }
  return data;
}

export async function importAirbnbHistory(
  supabase: Client, orgId: string, rows: Record<string, unknown>[], fxRate: number | undefined,
): Promise<{ ok: true; result: AirbnbImportResult } | { ok: false }> {
  const { data, error } = await supabase.rpc("import_airbnb_history", {
    p_org_id: orgId,
    p_rows: JSON.parse(JSON.stringify(rows)),
    p_fx_rate_pen: fxRate,
  });
  const parsed = resultSchema.safeParse(data);
  if (error || !parsed.success) {
    console.error("importAirbnbHistory failed");
    return { ok: false };
  }
  const r = parsed.data;
  return { ok: true, result: { inserted: r.inserted, updated: r.updated, duplicates: r.duplicates, skippedFuture: r.skipped_future, skippedOverlap: r.skipped_overlap, commissions: r.commissions } };
}

/** Session/RLS scoped reads for the preview; no personal or bank details returned. */
export async function listExistingAirbnbIncome(supabase: Client, orgId: string, refs: string[]) {
  const entries = [];
  for (let i = 0; i < refs.length; i += 100) {
    const { data, error } = await supabase.from("finance_entries")
      .select("external_ref, source, amount_cents, stay_start, stay_end, unit_id, occurred_on, currency, fx_rate_pen")
      .eq("org_id", orgId).in("external_ref", refs.slice(i, i + 100).map((ref) => `airbnb:${ref}`));
    if (error) throw new Error("No se pudo consultar el historial.");
    entries.push(...data);
  }
  return entries;
}

const syncResultSchema = z.object({ inserted: z.number().int().nonnegative(), updated: z.number().int().nonnegative(), removed: z.number().int().nonnegative() });
export async function syncAirbnbReceivables(supabase: Client, orgId: string, rows: Database["public"]["Tables"]["airbnb_receivables"]["Insert"][]) {
  const { data, error } = await supabase.rpc("sync_airbnb_receivables", { p_org_id: orgId, p_rows: rows.map((r) => ({
    ref_code: r.ref_code, unit_id: r.unit_id ?? null, stay_start: r.stay_start, stay_end: r.stay_end,
    currency: r.currency, net_cents: r.net_cents, gross_cents: r.gross_cents, fee_cents: r.fee_cents, expected_on: r.expected_on ?? null,
  })) });
  const result = syncResultSchema.safeParse(data);
  if (error || !result.success) { console.error("syncAirbnbReceivables failed"); return null; }
  return result.data;
}

/** Caller uses the session client and organization context; independently enforce owner access. */
export async function getAirbnbOverview(supabase: Client, orgId: string, today: string) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: owner, error: ownerError } = await supabase.from("memberships").select("role")
    .eq("org_id", orgId).eq("user_id", auth.user.id).eq("role", "owner").maybeSingle();
  if (ownerError || !owner) return null;
  const pending: AirbnbReceivable[] = [];
  const paid: AirbnbPaid[] = [];
  let lastImport: string | null = null;
  const track = (date: string) => { if (!lastImport || date > lastImport) lastImport = date; };
  // Supabase caps responses: paginate both sets so old paid refs cannot reappear as pending.
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from("airbnb_receivables").select("*").eq("org_id", orgId).order("id").range(offset, offset + 999);
    if (error) { console.error("getAirbnbOverview receivables failed"); return null; }
    for (const r of data) {
      const currency = z.enum(["PEN", "USD"]).parse(r.currency);
      pending.push({ refCode: r.ref_code, unitId: r.unit_id, stayStart: r.stay_start, stayEnd: r.stay_end, currency, netCents: r.net_cents, expectedOn: r.expected_on });
      track(r.updated_at); track(r.created_at);
    }
    if (data.length < 1000) break;
  }
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from("finance_entries").select("external_ref, currency, amount_cents, occurred_on, created_at, updated_at, kind")
      .eq("org_id", orgId).eq("source", "airbnb_csv").order("id").range(offset, offset + 999);
    if (error) { console.error("getAirbnbOverview paid failed"); return null; }
    for (const r of data) { if (r.kind === "income") paid.push({ ref: r.external_ref, currency: r.currency, cents: r.amount_cents, occurredOn: r.occurred_on }); track(r.updated_at); track(r.created_at); }
    if (data.length < 1000) break;
  }
  return { ...summarizeAirbnb(pending, paid, today), lastImport };
}
