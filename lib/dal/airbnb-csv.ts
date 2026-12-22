import "server-only";
import { z } from "zod";
import { requireActiveOrg } from "@/lib/dal/organizations";
import { createClient } from "@/lib/supabase/server";
import { airbnbGuestSchema, airbnbMappingSchema, type AirbnbCsvRow, type AirbnbImportRow, type AirbnbListingMapping } from "@/lib/domain/airbnb-csv";

export const AIRBNB_IMPORT_ERROR = "No se pudo importar. Comprueba tu sesión de dueño y vuelve a intentarlo.";
export async function requireAirbnbImportOwner(expectedOrgId: string) {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg || activeOrg.role !== "owner" || activeOrg.id !== expectedOrgId) throw new Error(AIRBNB_IMPORT_ERROR);
  return activeOrg;
}
export async function listAirbnbImportUnits(orgId: string) {
  await requireAirbnbImportOwner(orgId);
  const client = await createClient();
  const { data, error } = await client.from("units").select("id, name").eq("org_id", orgId).order("name");
  const parsed = z.array(z.object({ id: z.guid(), name: z.string() })).safeParse(data);
  if (error || !parsed.success) throw new Error(AIRBNB_IMPORT_ERROR);
  return parsed.data;
}
const resultSchema = z.object({
  status: z.enum(["ready", "updated", "complete", "missing", "error"]),
  match: z.enum(["code", "dates", "unmapped", "missing", "ambiguous", "conflict", "error"]),
});
export async function importAirbnbDetails(rows: AirbnbCsvRow[], expectedOrgId: string, apply: boolean, mapping: AirbnbListingMapping = []): Promise<AirbnbImportRow[]> {
  const org = await requireAirbnbImportOwner(expectedOrgId);
  const units = await listAirbnbImportUnits(org.id);
  const pairs = airbnbMappingSchema.parse(mapping);
  if (pairs.some((p) => !units.some((u) => u.id === p.unitId))) throw new Error(AIRBNB_IMPORT_ERROR);
  const client = await createClient();
  const results = new Map<number, z.infer<typeof resultSchema>>();
  const valid = rows.filter((r) => r.status === "valid");
  for (let i = 0; i < valid.length; i += 50) {
    const batch = valid.slice(i, i + 50);
    const payload = batch.map((r) => ({ ...airbnbGuestSchema.parse(r.guest),
      unit: pairs.find((p) => p.listing === r.listing)?.unitId ?? null,
      start: z.iso.date().parse(r.start), end: z.iso.date().parse(r.end),
    }));
    const { data, error } = await client.rpc("match_airbnb_stay_details", { p_org_id: org.id, p_rows: payload, p_apply: apply });
    const parsed = z.array(resultSchema).length(batch.length).safeParse(data);
    if (!apply && (error || !parsed.success)) throw new Error(AIRBNB_IMPORT_ERROR);
    batch.forEach((r, j) => results.set(r.line, error || !parsed.success ? { status: "error", match: "error" } : parsed.data[j]));
  }
  return rows.map((r): AirbnbImportRow => {
    if (r.status !== "valid") return { line: r.line, code: r.code, status: r.status, reason: r.reason };
    const result = results.get(r.line) ?? { status: "error", match: "error" };
    const unit = units.find((u) => u.id === pairs.find((p) => p.listing === r.listing)?.unitId);
    const date = (value: string) => new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
    const reasons = {
      code: "Coincide por código", dates: "Coincide por unidad y fechas",
      unmapped: "Sin coincidencia: selecciona la unidad del anuncio y actualiza la vista previa.",
      missing: `Sin coincidencia: no hay reserva en ${unit?.name ?? "la unidad"} del ${date(r.start)} al ${date(r.end)} en el calendario`,
      ambiguous: "Coincidencia ambigua: hay varias reservas posibles. Revisa la sincronización.",
      conflict: "Sin coincidencia: el código no coincide con el de la reserva del calendario.",
      error: "No se pudo completar esta reserva. Revisa la sincronización e inténtalo de nuevo.",
    };
    return { line: r.line, code: r.code, name: r.guest.name, status: result.status, reason: reasons[result.match], ...(r.warnings ? { warnings: r.warnings } : {}) };
  });
}
