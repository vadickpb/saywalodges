import "server-only";
import { z } from "zod";
import { requireActiveOrg } from "@/lib/dal/organizations";
import { createClient } from "@/lib/supabase/server";

const resultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), enabled: z.boolean() }),
  z.object({
    ok: z.literal(false),
    total: z.number().int().positive(),
    conflicts: z.array(z.object({ starts: z.iso.date(), ends: z.iso.date(), units: z.tuple([z.string(), z.string()]) })).min(1),
  }),
]);
export type OccupancyConflict = { starts: string; ends: string; units: [string, string] };
export type SetExclusiveOccupancyResult =
  | { ok: true; enabled: boolean }
  | { ok: false; reason: "conflicts"; total: number; conflicts: OccupancyConflict[] }
  | { ok: false; reason: "owner" | "unavailable" | "error" };

/** Current mode, or null when it cannot be read (for example, the code is deployed and the migration is not yet). */
export async function getExclusiveOccupancy(): Promise<boolean | null> {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("properties").select("exclusive_occupancy").eq("org_id", activeOrg.id).maybeSingle();
  if (error) console.error("getExclusiveOccupancy failed:", error.code ?? "UNKNOWN");
  return data?.exclusive_occupancy ?? null;
}

/** The database checks ownership again, finds the conflicts and changes everything or nothing. */
export async function setExclusiveOccupancy(enabled: boolean): Promise<SetExclusiveOccupancyResult> {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg || activeOrg.role !== "owner") return { ok: false, reason: "owner" };
  const supabase = await createClient();
  const property = await supabase.from("properties").select("id").eq("org_id", activeOrg.id).maybeSingle();
  if (property.error || !property.data) {
    console.error("setExclusiveOccupancy property failed:", property.error?.code ?? "NO_ROW");
    return { ok: false, reason: "error" };
  }
  const { data, error } = await supabase.rpc("set_exclusive_occupancy", {
    p_org_id: activeOrg.id, p_property_id: property.data.id, p_enabled: enabled,
  });
  if (error) {
    console.error("setExclusiveOccupancy failed:", error.code ?? "UNKNOWN");
    return { ok: false, reason: ["PGRST202", "42883"].includes(error.code) ? "unavailable" : "error" };
  }
  const parsed = resultSchema.safeParse(data);
  if (!parsed.success) {
    console.error("setExclusiveOccupancy failed:", "INVALID_RESPONSE");
    return { ok: false, reason: "error" };
  }
  return parsed.data.ok ? parsed.data : { ok: false, reason: "conflicts", total: parsed.data.total, conflicts: parsed.data.conflicts };
}
