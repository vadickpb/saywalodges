import "server-only";
import { finishWithFallback, type SnapshotEvent } from "./ical-finish";
import { parseCalendarPeriod } from "@/lib/domain/calendar";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import {
  fetchCalendar,
  parseCalendar,
  validateImportUrl,
  ImportError,
} from "@/lib/ical/import";

type Client = SupabaseClient<Database>;
const leaseSchema = z.object({ token: z.string().uuid(), url: z.string() });
export const SYNC_ERRORS: Record<string, string> = {
  URL: "El enlace o su destino no está permitido. Usa un enlace HTTPS de Airbnb, Booking.com o Vrbo.",
  NETWORK: "No se pudo descargar el calendario. Intenta de nuevo.",
  SIZE: "El calendario supera el tamaño permitido.",
  FORMAT:
    "El calendario no es válido. Se requieren eventos por fecha, sin recurrencias.",
};

export async function saveImportUrl(
  client: Client,
  orgId: string,
  id: string,
  value: string,
): Promise<boolean> {
  const url = value.trim();
  if (url) {
    try {
      validateImportUrl(url);
    } catch {
      return false;
    }
  }
  const { data, error } = await client
    .from("ical_feeds")
    .update({ import_url: url || null })
    .eq("org_id", orgId)
    .eq("id", id)
    .select("id");
  // Never log URLs, upstream errors, UID, body or database details.
  if (error) console.error("ical configure failed");
  return !error && data?.length === 1;
}

export type SyncErrorCode = "URL" | "NETWORK" | "SIZE" | "FORMAT";


// Shared by the owner's manual sync and the scheduled one (SD-307): the same SSRF-guarded fetch
// (allowlist, DNS/private-address checks, size and time limits) and the same parser. Never throws.
export async function downloadSnapshot(
  url: string,
): Promise<{ events: SnapshotEvent[]; code?: SyncErrorCode }> {
  try {
    return { events: parseCalendar(await fetchCalendar(url)) };
  } catch (error) {
    return { events: [], code: error instanceof ImportError ? error.code : "NETWORK" };
  }
}

export async function syncFeed(
  client: Client,
  orgId: string,
  id: string,
): Promise<boolean> {
  const started = await client.rpc("begin_ical_sync", {
    p_org_id: orgId,
    p_feed_id: id,
  });
  const lease = leaseSchema.safeParse(started.data);
  if (started.error || !lease.success) return false;
  const { events, code } = await downloadSnapshot(lease.data.url);
  const finished = await finishWithFallback((evts) => client.rpc("finish_ical_sync", {
    p_org_id: orgId,
    p_feed_id: id,
    p_token: lease.data.token,
    p_events: evts,
    ...(code ? { p_error: code } : {}),
  }), events);
  if (finished.error) console.error("ical sync persistence failed");
  return !finished.error && finished.data === true && !code;
}

export async function listSyncConflicts(client: Client, orgId: string) {
  // Max 2000 events per feed; paginate explicitly past PostgREST's row cap.
  const rows: {
    id: string;
    feedId: string;
    start: string;
    end: string;
    sources: string[];
  }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client
      .from("sync_conflicts")
      .select("id, feed_id, period, blocking_sources")
      .eq("org_id", orgId)
      .order("id")
      .range(offset, offset + 999);
    if (error) {
      console.error("ical conflicts read failed");
      throw new Error("No se pudieron cargar los conflictos.");
    }
    rows.push(
      ...data.map((r) => ({
        id: r.id,
        feedId: r.feed_id,
        ...parseCalendarPeriod(r.period),
        sources: r.blocking_sources,
      })),
    );
    if (data.length < 1000) return rows;
  }
}

export async function dismissConflict(client: Client, orgId: string, id: string) {
  const { data, error } = await client.rpc("dismiss_ical_conflict", {
    p_org_id: orgId, p_conflict_id: id,
  });
  if (error) console.error("ical conflict dismissal failed");
  return !error && data === true;
}

export async function restoreConflict(client: Client, orgId: string, id: string) {
  const { data, error } = await client.rpc("restore_ical_conflict", {
    p_org_id: orgId, p_dismissal_id: id,
  });
  if (error) console.error("ical conflict restore failed");
  return !error && data === true;
}

export async function listConflictDismissals(client: Client, orgId: string) {
  const rows: { id: string; feedId: string; start: string; end: string }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from("ical_conflict_dismissals")
      .select("id, feed_id, period").eq("org_id", orgId).order("id").range(offset, offset + 999);
    if (error) {
      // The app can deploy before the additive migration is approved.
      if (error.code === "42P01" || error.code === "PGRST205") return [];
      console.error("ical conflict dismissals read failed");
      throw new Error("No se pudieron cargar los conflictos ocultos.");
    }
    rows.push(...data.map((r) => ({ id: r.id, feedId: r.feed_id, ...parseCalendarPeriod(r.period) })));
    if (data.length < 1000) return rows;
  }
}
