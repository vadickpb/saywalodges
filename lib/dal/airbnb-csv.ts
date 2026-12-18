import "server-only";
import { z } from "zod";
import { requireActiveOrg } from "@/lib/dal/organizations";
import { createClient } from "@/lib/supabase/server";
import { airbnbGuestSchema, type AirbnbCsvRow, type AirbnbImportRow } from "@/lib/domain/airbnb-csv";

const savedSchema = z.object({
  feed_id: z.uuid(), external_uid: z.string(), ref_code: z.string(),
  guest_name: z.string().nullable(), guest_phone: z.string().nullable(), party_size: z.number().nullable(),
});
export const AIRBNB_IMPORT_ERROR = "No se pudo importar. Comprueba tu sesión de dueño y vuelve a intentarlo.";

/** Session organization only; the expected org binds confirmation to its preview. */
export async function requireAirbnbImportOwner(expectedOrgId: string) {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg || activeOrg.role !== "owner" || activeOrg.id !== expectedOrgId) throw new Error(AIRBNB_IMPORT_ERROR);
  return activeOrg;
}

export async function importAirbnbDetails(rows: AirbnbCsvRow[], expectedOrgId: string, apply: boolean): Promise<AirbnbImportRow[]> {
  const org = await requireAirbnbImportOwner(expectedOrgId);
  const client = await createClient();
  const saved = new Map<string, z.infer<typeof savedSchema>[]>();
  const applied = new Map<number, "updated" | "complete" | "missing" | "error">();
  if (apply) {
    const valid = rows.filter((r) => r.status === "valid");
    for (let i = 0; i < valid.length; i += 50) {
      const batch = valid.slice(i, i + 50);
      const guests = batch.map((r) => airbnbGuestSchema.parse(r.guest));
      // Codes are resolved and values merged under row locks in the database.
      const { data, error } = await client.rpc("import_airbnb_stay_details", { p_org_id: org.id, p_rows: guests });
      const statuses = z.array(z.enum(["updated", "complete", "missing", "error"])).length(batch.length).safeParse(data);
      batch.forEach((r, j) => applied.set(r.line, error || !statuses.success ? "error" : statuses.data[j]));
    }
  }
  if (!apply) {
    const codes = rows.flatMap((r) => r.status === "valid" ? [r.guest.code] : []);
    for (let i = 0; i < codes.length; i += 50) {
      const { data, error } = await client.from("stay_details")
        .select("feed_id, external_uid, ref_code, guest_name, guest_phone, party_size, ical_feeds!inner(channel)")
        .eq("org_id", org.id).eq("ical_feeds.channel", "airbnb").in("ref_code", codes.slice(i, i + 50));
      const parsed = z.array(savedSchema).safeParse(data);
      if (error || !parsed.success) throw new Error(AIRBNB_IMPORT_ERROR);
      const uids = parsed.data.map((s) => s.external_uid);
      if (!uids.length) continue;
      const blocks = await client.from("calendar_blocks").select("feed_id, external_uid").eq("org_id", org.id).in("external_uid", uids);
      const validBlocks = z.array(z.object({ feed_id: z.string().nullable(), external_uid: z.string().nullable() })).safeParse(blocks.data);
      if (blocks.error || !validBlocks.success) throw new Error(AIRBNB_IMPORT_ERROR);
      const live = new Set(validBlocks.data.map((b) => `${b.feed_id}:${b.external_uid}`));
      for (const s of parsed.data) {
        if (live.has(`${s.feed_id}:${s.external_uid}`)) saved.set(s.ref_code, [...(saved.get(s.ref_code) ?? []), s]);
      }
    }
  }
  const result: AirbnbImportRow[] = [];
  for (const row of rows) {
    if (row.status !== "valid") { result.push({ line: row.line, code: row.code, status: row.status, reason: row.reason }); continue; }
    const guest = airbnbGuestSchema.parse(row.guest);
    const base = { line: row.line, code: guest.code, name: guest.name, ...(row.warnings?.length ? { warnings: row.warnings } : {}) };
    if (apply) {
      const status = applied.get(row.line) ?? "error";
      result.push({ ...base, status,
        ...(status === "error" ? { reason: "No se pudo completar esta reserva. Revisa la sincronización e inténtalo de nuevo." } : {}) });
    } else {
      const matches = saved.get(guest.code) ?? [];
      const s = matches[0];
      const status = matches.length > 1 ? "error" : !s ? "missing" :
        ((!s.guest_name && guest.name) || (!s.guest_phone && guest.phone) || (s.party_size === null && guest.party !== null)) ? "ready" : "complete";
      result.push({ ...base, status, ...(matches.length > 1 ? { reason: "Código presente en varios calendarios. Revisa la sincronización." } : {}) });
    }
  }
  return result;
}
