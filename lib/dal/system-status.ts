import "server-only";
import { cache } from "react";
import { z } from "zod";
import { notFound } from "next/navigation";
import { requireActiveOrg } from "@/lib/dal/organizations";
import { createClient } from "@/lib/supabase/server";
import { parseEmailConfig } from "@/lib/email/config";
import { parseWhatsappConfig } from "@/lib/whatsapp/config";
import { env } from "@/lib/env";
import { siteHostFor } from "@/lib/domain/host-routing";
import { getSiteUrl } from "@/lib/dal/public/site";
import { log } from "@/lib/log";
import { evaluateSystemStatus, type Check, type EmailStatus } from "@/lib/domain/system-status";

// Do not log thrown messages, source data or configuration objects.
async function check<T>(name: string, read: () => Promise<T> | T): Promise<Check<T>> {
  try { return { ok: true, data: await read() }; }
  catch (error) {
    const parsed = z.object({ code: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/) }).safeParse(error);
    log("warn", `system_status.${name}.failed`, { code: parsed.success ? parsed.data.code : "READ_FAILED" });
    return { ok: false };
  }
}

export const getSystemStatus = cache(async () => {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg || activeOrg.role !== "owner") notFound();
  // A client creation failure also degrades each database check independently.
  const client = check("client", () => createClient());
  async function db() {
    const result = await client;
    if (!result.ok) throw { code: "CLIENT_UNAVAILABLE" };
    return result.data;
  }
  const [email, feeds, conflicts, whatsapp, payments, site] = await Promise.all([
    check<EmailStatus>("email", () => {
      const config = parseEmailConfig();
      return config.mode === "disabled" ? { mode: config.mode, reason: config.reason } : { mode: config.mode };
    }),
    check("feeds", async () => {
      const supabase = await db();
      const [feeds, units] = await Promise.all([
        supabase.from("ical_feeds").select("id, unit_id, channel, created_at, last_synced_at, last_error")
          .eq("org_id", activeOrg.id).not("import_url", "is", null).order("created_at"),
        supabase.from("units").select("id, name").eq("org_id", activeOrg.id),
      ]);
      if (feeds.error) throw feeds.error;
      if (units.error) throw units.error;
      const unitNames = new Map((units.data ?? []).map((unit) => [unit.id, unit.name]));
      return (feeds.data ?? []).map((feed) => ({ ...feed, unitName: unitNames.get(feed.unit_id) ?? "Casa" }));
    }),
    check("conflicts", async () => {
      const { count, error } = await (await db()).from("sync_conflicts").select("id", { count: "exact", head: true }).eq("org_id", activeOrg.id);
      if (error || count === null) throw error ?? { code: "MISSING_COUNT" };
      return count;
    }),
    check("whatsapp", () => parseWhatsappConfig().mode === "live"),
    check("payments", async () => {
      const { data, error } = await (await db()).from("property_payment_accounts").select("id").eq("org_id", activeOrg.id).eq("active", true).limit(1);
      if (error) throw error;
      return !!data?.length;
    }),
    check("site", async () => {
      const { data, error } = await (await db()).from("properties").select("published, subdomain, custom_domain").eq("org_id", activeOrg.id).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const host = siteHostFor({ mode: env.DEPLOYMENT_MODE, rootDomain: env.ROOT_DOMAIN, subdomain: data.subdomain, customDomain: data.custom_domain });
      // A stored custom domain must not become an arbitrary URL scheme or path.
      const valid = /^[a-z0-9.-]+(?::[0-9]+)?$/i.test(host);
      return { published: data.published, url: valid && (data.subdomain.trim() || data.custom_domain?.trim()) ? getSiteUrl(host) : null };
    }),
  ]);
  // owner_digest_runs and booking_email_events revoke authenticated SELECT and
  // have no owner read policy (20261212120000 / 20261105120000). Do not query
  // them, use service-role, or imply that configuration proves delivery.
  return evaluateSystemStatus({ email, feeds, conflicts, whatsapp, payments, site }, Date.now());
});
