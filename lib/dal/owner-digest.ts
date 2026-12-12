import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { parseEmailConfig } from "@/lib/email/config";
import { sendEmail } from "@/lib/email/send";

// SD-1138. Only called by the authenticated cron. The claim commits BEFORE contacting the provider; the database allows one digest per
// organization and Lima day, retries transient failures up to three times and releases an abandoned claim after 30 minutes.
const text = (max: number) => z.string().max(max);
const stay = z.object({
  date: z.iso.date(), unit: text(200), name: text(200).nullable(), phone: text(30).nullable(),
  guests: z.number().int().min(1).nullable(), channel: text(30).nullable(),
});
const claimSchema = z.object({
  orgId: z.uuid(), date: z.iso.date(), attempt: z.number().int().min(1).max(3), lang: z.enum(["es", "en"]),
  recipients: z.array(z.email().max(254)).max(20),
  arrivals: z.array(stay).max(25), departures: z.array(stay).max(25),
  reminders: z.array(z.object({ date: z.iso.date(), unit: text(200), name: text(200).nullable(), phone: text(30).nullable(), note: text(500).nullable() })).max(25),
  balances: z.array(z.object({
    checkIn: z.iso.date(), checkOut: z.iso.date(), unit: text(200), name: text(200).nullable(),
    currency: z.enum(["PEN", "USD"]), balanceCents: z.number().int(),
  })).max(25),
});

export async function deliverOwnerDigests(client = getSupabaseAdmin(), send = sendEmail, source: Record<string, string | undefined> = process.env) {
  if (parseEmailConfig(source).mode === "disabled") {
    log("error", "cron.owner_digest.not_configured");
    throw new Error("Email configuration unavailable");
  }
  const summary = { sent: 0, failed: 0, skipped: 0 };
  const deadline = Date.now() + 20_000;
  for (let i = 0; i < 20 && Date.now() < deadline; i++) {
    const claim = await client.rpc("cron_claim_owner_digest");
    if (claim.error) throw new Error("Digest claim failed");
    if (claim.data === null) break;
    if (z.object({ skip: z.literal(true) }).safeParse(claim.data).success) { summary.skipped++; continue; }
    const parsed = claimSchema.safeParse(claim.data);
    const identity = z.object({ orgId: z.uuid(), date: z.iso.date(), attempt: z.number().int() }).safeParse(claim.data);
    if (!parsed.success) {
      log("error", "cron.owner_digest.invalid_claim");
      if (identity.success) {
        const settled = await client.rpc("cron_settle_owner_digest", { p_org_id: identity.data.orgId, p_date: identity.data.date, p_attempt: identity.data.attempt, p_outcome: "failed" });
        if (settled.error) throw new Error("Digest settle failed");
      }
      summary.failed++;
      continue;
    }
    const digest = parsed.data;
    let failed = digest.recipients.length === 0;
    let retryable = false;
    let simulated = false;
    await Promise.all(digest.recipients.map(async (to) => {
      try {
        const result = await send({
          template: "ownerDigest", lang: digest.lang, to,
          // Keyed by the recipient (hashed), not by its position: the owner list may change between a try and its retry.
          idempotencyKey: `owner-digest:${digest.orgId}:${digest.date}:${createHash("sha256").update(to).digest("hex").slice(0, 16)}`,
          props: { date: digest.date, arrivals: digest.arrivals, departures: digest.departures, reminders: digest.reminders, balances: digest.balances },
        }, { log: (level, name, fields) => log(level, name, { outcome: fields.reason }) });
        if (!result.ok) { failed = true; retryable ||= result.reason === "unavailable"; }
        else simulated ||= result.simulated;
      } catch {
        failed = true;
        retryable = true;
      }
    }));
    const outcome = failed ? (retryable ? "retry" : "failed") : simulated ? "simulated" : "sent";
    const settled = await client.rpc("cron_settle_owner_digest", { p_org_id: digest.orgId, p_date: digest.date, p_attempt: digest.attempt, p_outcome: outcome });
    if (settled.error) {
      log("error", "cron.owner_digest.settle_failed", { code: settled.error.code });
      throw new Error("Digest settle failed");
    }
    summary[failed ? "failed" : "sent"]++;
    log(failed ? "error" : "info", "cron.owner_digest.delivery", { outcome });
  }
  return summary;
}
