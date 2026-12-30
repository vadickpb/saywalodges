import "server-only";
import { requireActiveOrg } from "./organizations";
import { createClient } from "@/lib/supabase/server";
import { arrangeInformational, parseCalendarPeriod, visiblePeriod, type CalendarBlock, type ManualBlockInput } from "@/lib/domain/calendar";
import { EMPTY_STAY, icalEventUid, icalStayKey, type StayDetails } from "@/lib/domain/stay-details";
import { readStayDetails, stayMapKey } from "@/lib/dal/stay-details";

import { isBlockReason, type BlockReason } from "@/lib/domain/stay-kind";
import { MANAGE_UNAVAILABLE, mapCalendarOrigin } from "@/lib/domain/manage-calendar-blocks";

export const CALENDAR_ERROR = "No se pudo completar la operación del calendario. Intenta de nuevo.";
export const OVERLAP_ERROR = "Estas fechas ya están ocupadas. Elige otro rango.";

// Expand/contract (SD-1169): the code ships before the migration, so a missing block_reason column (42703) is read without it.
const BLOCK_COLUMNS = "id, unit_id, period, source, note, feed_id, derived_from, booking_id, external_uid, ical_blocked, is_echo, block_reason";
// Typed as the full list on purpose: block_reason is then undefined at run time, and reasonOf() checks the value.
const BLOCK_COLUMNS_BEFORE_REASON = BLOCK_COLUMNS.replace(", block_reason", "") as typeof BLOCK_COLUMNS;
const reasonOf = (value: unknown): BlockReason | undefined => (isBlockReason(value) ? value : undefined);

export async function getCalendarContext() {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("properties").select("id").eq("org_id", activeOrg.id).maybeSingle();
  if (error) {
    console.error("getCalendarContext failed:", error);
    throw new Error(CALENDAR_ERROR);
  }
  return data ? { supabase, orgId: activeOrg.id, propertyId: data.id, isOwner: activeOrg.role === "owner" } : null;
}
type Context = NonNullable<Awaited<ReturnType<typeof getCalendarContext>>>;

/** Blocks intersecting `months` consecutive months from `month` (SD-1135: two, so a stay can be picked across a month boundary). */
export async function readCalendar(ctx: Context, month: string, unitId?: string, months = 1) {
  const { supabase, orgId, propertyId } = ctx;
  const { data: units, error } = await supabase.from("units").select("id, name, active")
    .eq("org_id", orgId).eq("property_id", propertyId).order("created_at").order("id");
  if (error) {
    console.error("readCalendar units failed:", error);
    throw new Error(CALENDAR_ERROR);
  }
  if (unitId && !units.some((unit) => unit.id === unitId)) return { units, blocks: [], invalidUnit: true };
  const period = visiblePeriod(month, Math.min(Math.max(Math.trunc(months), 1), 3));
  const blocks: CalendarBlock[] = [];
  const feedOfBlock = new Map<string, string>();
  const originOfBlock = new Map<string, string>();
  // PostgREST caps a response at 1000 rows. Read all pages; never silently show occupied days as free.
  let withReason = true;
  const readPage = (offset: number) => {
    let query = supabase.from("calendar_blocks").select(withReason ? BLOCK_COLUMNS : BLOCK_COLUMNS_BEFORE_REASON)
      .eq("org_id", orgId).eq("property_id", propertyId).overlaps("period", period).order("id").range(offset, offset + 999);
    if (unitId) query = query.eq("unit_id", unitId);
    return query;
  };
  for (let offset = 0; ; offset += 1000) {
    let page = await readPage(offset);
    if (page.error?.code === "42703" && withReason) {
      withReason = false;
      page = await readPage(offset);
    }
    const { data, error: blockError } = page;
    if (blockError) {
      console.error("readCalendar blocks failed:", blockError);
      throw new Error(CALENDAR_ERROR);
    }
    try {
      blocks.push(...data.map((row) => ({ id: row.id, unitId: row.unit_id, ...parseCalendarPeriod(row.period), source: row.source, note: row.source === "manual" ? row.note : null, derived: row.derived_from !== null, icalBlocked: row.ical_blocked, reason: reasonOf(row.block_reason) })));
      for (const row of data) if (row.feed_id) feedOfBlock.set(row.id, row.feed_id);
      for (const row of data) if (row.derived_from) originOfBlock.set(row.id, row.derived_from);
      const byId = new Map(blocks.map((b) => [b.id, b]));
      for (const row of data) {
        const block = byId.get(row.id);
        if (!block) continue;
        if (row.source === "booking" && row.booking_id) block.stayKey = { kind: "booking", bookingId: row.booking_id };
        else if (row.source === "ical") {
          const key = icalStayKey(row.feed_id, row.external_uid);
          if (key) block.stayKey = key;
          if (row.external_uid && icalEventUid(row.external_uid).piece) block.piece = true;
          if (row.is_echo) block.informational = true;
        }
      }
    } catch (error) {
      console.error("readCalendar invalid period:", error);
      throw new Error(CALENDAR_ERROR);
    }
    if (data.length < 1000) break;
  }
  const origins = new Map<string, NonNullable<CalendarBlock["origin"]>>();
  const originIds = [...new Set(originOfBlock.values())];
  const unitNames = new Map(units.map((u) => [u.id, u.name]));
  for (let offset = 0; offset < originIds.length; offset += 500) {
    try {
      const { data, error: originError } = await supabase.from("calendar_blocks")
        .select(withReason ? BLOCK_COLUMNS : BLOCK_COLUMNS_BEFORE_REASON)
        .eq("org_id", orgId).eq("property_id", propertyId).in("id", originIds.slice(offset, offset + 500));
      if (originError) { console.error("readCalendar origins failed:", originError.code); continue; }
      for (const row of data ?? []) {
        try {
          const origin = mapCalendarOrigin(row, unitNames);
          if (origin) origins.set(row.id, origin);
          if (origin && row.feed_id) feedOfBlock.set(row.id, row.feed_id);
        } catch { console.error("readCalendar origins failed:", "INVALID_RESPONSE"); }
      }
    } catch { console.error("readCalendar origins failed:", "QUERY_FAILED"); }
  }
  const allBlocks = [...blocks, ...origins.values()];
  // Channel of each iCal feed (Airbnb, Booking, Vrbo). Feeds are owner-only (RLS): for staff this returns nothing
  // and iCal blocks stay "canal sin identificar". A failure here must never hide occupied dates, so it only
  // drops the label.
  if (feedOfBlock.size > 0) {
    const { data: feeds, error: feedError } = await supabase.from("ical_feeds").select("id, channel").eq("org_id", orgId);
    if (feedError) console.error("readCalendar feeds failed:", feedError);
    else {
      const channelByFeed = new Map(feeds.map((feed) => [feed.id, feed.channel]));
      for (const block of allBlocks) {
        const feedId = feedOfBlock.get(block.id);
        if (feedId) block.channel = channelByFeed.get(feedId) ?? null;
      }
    }
  }
  await attachStayDetails(supabase, orgId, allBlocks);
  for (const block of blocks) {
    const originId = originOfBlock.get(block.id);
    if (originId) block.origin = origins.get(originId);
  }
  return { units, blocks: arrangeInformational(blocks), invalidUnit: false };
}

export async function createManualBlock(ctx: Context, input: ManualBlockInput) {
  // No availability preflight: the exclusion constraint is the only overlap authority.
  const { data, error } = await ctx.supabase.rpc("create_manual_calendar_block", {
    p_org_id: ctx.orgId, p_unit_id: input.unitId, p_start: input.start, p_end: input.end, p_note: input.note || undefined,
    ...(input.reason ? { p_reason: input.reason } : {}),
  });
  // Only with a reason: the previous signature does not have it until the migration is deployed.
  if (error && input.reason && ["PGRST202", "42883"].includes(error.code)) return { ok: false, error: MANAGE_UNAVAILABLE } as const;
  if (error?.code === "23P01") return { ok: false, error: OVERLAP_ERROR } as const;
  if (error || !data) {
    console.error("createManualBlock failed:", error ?? "Missing block id");
    return { ok: false, error: CALENDAR_ERROR } as const;
  }
  return { ok: true } as const;
}

export async function deleteManualBlock(ctx: Context, id: string) {
  const { error } = await ctx.supabase.rpc("delete_manual_calendar_block", { p_org_id: ctx.orgId, p_block_id: id });
  if (error) {
    console.error("deleteManualBlock failed:", error);
    return { ok: false, error: CALENDAR_ERROR } as const;
  }
  return { ok: true } as const;
}

/**
 * SD-1129: what the owner saved for each stay of the month. For a web/manual booking with nothing saved yet, the form starts from
 * the booking's own data (name, phone, guests, language) so the owner only confirms. A failure here never hides occupied dates.
 */
async function attachStayDetails(supabase: Context["supabase"], orgId: string, blocks: CalendarBlock[]) {
  const withKey = blocks.filter((b) => b.stayKey);
  if (withKey.length === 0) return;
  const bookingIds = withKey.flatMap((b) => (b.stayKey?.kind === "booking" ? [b.stayKey.bookingId] : []));
  const externalUids = withKey.flatMap((b) => (b.stayKey?.kind === "ical" ? [b.stayKey.externalUid] : []));
  const [channelResult, saved] = await Promise.all([
    bookingIds.length > 0
      ? supabase.from("bookings").select("id, channel, channel_ref").eq("org_id", orgId).in("id", bookingIds)
      : Promise.resolve({ data: [], error: null }),
    readStayDetails(supabase, orgId, { bookingIds, externalUids }),
  ]);
  if (channelResult.error) console.error("readCalendar booking channels failed:", channelResult.error.code);
  const channels = new Map((channelResult.data ?? []).map((b) => [b.id, b]));
  for (const block of withKey) {
    if (block.stayKey?.kind !== "booking") continue;
    const row = channels.get(block.stayKey.bookingId);
    block.channel = row && row.channel !== "direct" ? row.channel : null;
    block.channelRef = row?.channel_ref ?? null;
  }
  const defaults = new Map<string, StayDetails>();
  if (bookingIds.length > 0) {
    const { data, error } = await supabase.from("bookings").select("id, guest_name, guest_phone, guests, email_lang, guest_id, status, total_cents, quoted_total_cents, currency").eq("org_id", orgId).in("id", bookingIds);
    if (error) console.error("readCalendar bookings failed:", error.code);
    const guestIds = [...new Set((data ?? []).flatMap((b) => (b.guest_id ? [b.guest_id] : [])))];
    const names = new Map<string, string>();
    const emails = new Map<string, string>();
    if (guestIds.length > 0) {
      const guests = await supabase.from("guests").select("id, name, email").eq("org_id", orgId).in("id", guestIds);
      for (const g of guests.data ?? []) { names.set(g.id, g.name); if (g.email) emails.set(g.id, g.email); }
    }
    // SD-1136: what has been paid, for the stay panel. A failure only hides the money, never the occupied dates.
    const paid = new Map<string, number>();
    let paymentsRead = true;
    const payments = await supabase.from("payments").select("booking_id, amount_cents").eq("org_id", orgId).eq("status", "approved").in("booking_id", bookingIds);
    if (payments.error) { console.error("readCalendar payments failed:", payments.error.code); paymentsRead = false; }
    for (const p of payments.data ?? []) paid.set(p.booking_id, (paid.get(p.booking_id) ?? 0) + p.amount_cents);
    // One summary per booking, shared by ALL its blocks (a combined unit has one block per part).
    const summaries = new Map<string, NonNullable<CalendarBlock["booking"]>>();
    for (const b of data ?? []) {
      summaries.set(b.id, {
        id: b.id, status: b.status, currency: b.currency, totalCents: b.total_cents, quotedTotalCents: b.quoted_total_cents,
        paidCents: paymentsRead ? paid.get(b.id) ?? 0 : null, email: b.guest_id ? emails.get(b.guest_id) ?? null : null,
      });
    }
    for (const block of blocks) if (block.stayKey?.kind === "booking") block.booking = summaries.get(block.stayKey.bookingId) ?? null;
    for (const b of data ?? []) {
      defaults.set(stayMapKey({ bookingId: b.id }), { ...EMPTY_STAY, name: b.guest_name ?? (b.guest_id ? names.get(b.guest_id) : undefined) ?? null, phone: b.guest_phone, party: b.guests, lang: b.email_lang === "en" ? "en" : "es" });
    }
  }
  for (const block of withKey) {
    const key = block.stayKey!;
    const mapKey = stayMapKey(key.kind === "booking" ? { bookingId: key.bookingId } : { feedId: key.feedId, externalUid: key.externalUid });
    block.stay = saved.get(mapKey) ?? defaults.get(mapKey) ?? EMPTY_STAY;
  }
}

export async function updateManualBlockNote(ctx: Context, input: { id: string; note: string; reason?: BlockReason | null }) {
  const { error } = await ctx.supabase.rpc("update_manual_calendar_block", {
    p_org_id: ctx.orgId, p_block_id: input.id, p_note: input.note,
    // Absent keeps the reason; an empty text clears it.
    ...(input.reason === undefined ? {} : { p_reason: input.reason ?? "" }),
  });
  if (error) {
    console.error("updateManualBlockNote failed:", error.code);
    return { ok: false, error: ["PGRST202", "42883"].includes(error.code) ? MANAGE_UNAVAILABLE : CALENDAR_ERROR } as const;
  }
  return { ok: true } as const;
}
