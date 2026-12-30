import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { requireActiveOrg } from "./organizations";
import { createClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";
import { addDays, todayInLima } from "@/lib/domain/dates";
import { parseCalendarPeriod } from "@/lib/domain/calendar";
import { icalEventUid } from "@/lib/domain/stay-details";
import { isStay, needsReview, stayKind } from "@/lib/domain/stay-kind";
import { stayKindDictionary } from "@/dictionaries/stay-kind";
import { outstandingBalances, pendingActions, sortStays, type Section, type TodayBalance, type TodayCalendarAlerts, type TodayData, type TodayFeed, type TodayStay } from "@/lib/domain/today";

type Client = SupabaseClient<Database>;
type Context = { supabase: Client; orgId: string; isOwner: boolean };
type Block = Pick<Database["public"]["Tables"]["calendar_blocks"]["Row"], "id" | "booking_id" | "feed_id" | "external_uid" | "unit_id" | "source" | "period" | "ical_blocked" | "is_echo">;
const BLOCK_COLUMNS = "id, booking_id, feed_id, external_uid, unit_id, source, period, ical_blocked, is_echo";
const DETAIL_COLUMNS = "booking_id, feed_id, external_uid, guest_name, guest_phone, party_size, note, remind_on, ref_code, phone_last4";

class TodayReadError extends Error {
  constructor(readonly code: string) { super("Today query failed"); }
}
type Result<T> = { data: T[] | null; error: { code?: string } | null };

// Page every bounded query, including hydration: PostgREST's row cap must not silently turn a busy day into "Todo al día".
async function pages<T>(query: (from: number, to: number) => PromiseLike<Result<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) {
    const result = await query(from, from + 499);
    if (result.error) throw new TodayReadError(result.error.code ?? "QUERY_FAILED");
    if (result.data === null) throw new TodayReadError("MISSING_ROWS");
    rows.push(...result.data);
    if (result.data.length < 500) return rows;
  }
}
async function section<T>(name: string, read: () => Promise<T>): Promise<Section<T>> {
  try { return { ok: true, data: await read() }; }
  catch (error) {
    log("error", "today.read_failed", { outcome: name, code: error instanceof TodayReadError ? error.code : "QUERY_FAILED" });
    return { ok: false };
  }
}
const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50));

async function hydrate(ctx: Context, blocks: Block[]): Promise<TodayStay[]> {
  if (!blocks.length) return [];
  const { supabase: db, orgId } = ctx;
  const bookingIds = [...new Set(blocks.flatMap((b) => b.booking_id ? [b.booking_id] : []))];
  const uids = [...new Set(blocks.flatMap((b) => b.external_uid ? [icalEventUid(b.external_uid).uid] : []))];
  const unitIds = [...new Set(blocks.map((b) => b.unit_id))];
  const feedIds = [...new Set(blocks.flatMap((b) => b.feed_id ? [b.feed_id] : []))];
  const [bookings, units, feeds, details] = await Promise.all([
    Promise.all(chunks(bookingIds).map((ids) => pages((a, z) => db.from("bookings").select("id, status, guest_name, guest_phone, guest_id, guests").eq("org_id", orgId).in("id", ids).order("id").range(a, z)))).then((r) => r.flat()),
    Promise.all(chunks(unitIds).map((ids) => pages((a, z) => db.from("units").select("id, name").eq("org_id", orgId).in("id", ids).order("id").range(a, z)))).then((r) => r.flat()),
    Promise.all(chunks(feedIds).map((ids) => pages((a, z) => db.from("ical_feeds").select("id, channel").eq("org_id", orgId).in("id", ids).order("id").range(a, z)))).then((r) => r.flat()),
    Promise.all([
      ...chunks(bookingIds).map((ids) => pages((a, z) => db.from("stay_details").select(DETAIL_COLUMNS).eq("org_id", orgId).in("booking_id", ids).order("id").range(a, z))),
      ...chunks(uids).map((ids) => pages((a, z) => db.from("stay_details").select(DETAIL_COLUMNS).eq("org_id", orgId).in("external_uid", ids).order("id").range(a, z))),
    ]).then((r) => r.flat()),
  ]);
  const guestIds = [...new Set(bookings.flatMap((b) => b.guest_id ? [b.guest_id] : []))];
  const guests = (await Promise.all(chunks(guestIds).map((ids) => pages((a, z) => db.from("guests").select("id, name").eq("org_id", orgId).in("id", ids).order("id").range(a, z))))).flat();
  const bookingById = new Map(bookings.map((b) => [b.id, b]));
  const unitById = new Map(units.map((u) => [u.id, u.name]));
  const feedById = new Map(feeds.map((f) => [f.id, f.channel]));
  const guestById = new Map(guests.map((g) => [g.id, g.name]));
  const key = (b: { booking_id: string | null; feed_id: string | null; external_uid: string | null }) => b.booking_id ? `b:${b.booking_id}` : `i:${b.feed_id}:${b.external_uid && icalEventUid(b.external_uid).uid}`;
  const detailByKey = new Map(details.map((d) => [key(d), d]));
  // Identical stay semantics to public.cron_claim_owner_digest (last defined in *_stay_kinds.sql):
  // source <> manual excludes shadows/echoes; booking-linked stays require confirmed; name coalesces saved → booking → guest;
  // booking channel is direct, otherwise the feed channel. One row per calendar block. Dates the channel calls "Not available" come
  // back as kind "mirror": never an arrival or a departure, but a reminder the owner wrote on them is still shown.
  return blocks.filter((b) => b.source !== "manual" && (!b.booking_id || bookingById.get(b.booking_id)?.status === "confirmed")).map((b) => {
    const booking = b.booking_id ? bookingById.get(b.booking_id) : undefined;
    const saved = detailByKey.get(key(b));
    const period = parseCalendarPeriod(b.period);
    return {
      kind: stayKind({ source: b.source, icalBlocked: b.ical_blocked, informational: b.is_echo, piece: b.external_uid !== null && icalEventUid(b.external_uid).piece, stay: { name: saved?.guest_name, refCode: saved?.ref_code, phoneLast4: saved?.phone_last4 } }),
      id: b.id, bookingId: b.booking_id, unit: unitById.get(b.unit_id) ?? "—",
      name: saved?.guest_name ?? booking?.guest_name ?? (booking?.guest_id ? guestById.get(booking.guest_id) : null) ?? null,
      phone: saved?.guest_phone ?? booking?.guest_phone ?? null, guests: saved?.party_size ?? booking?.guests ?? null,
      channel: b.source === "booking" ? "direct" : (b.feed_id ? feedById.get(b.feed_id) : null) ?? null,
      checkIn: period.start, checkOut: period.end, note: saved?.note ?? null, remindOn: saved?.remind_on ?? null,
    };
  });
}

async function readStays(ctx: Context, from: string, end: string) {
  const blocks = await pages((a, z) => ctx.supabase.from("calendar_blocks").select(BLOCK_COLUMNS).eq("org_id", ctx.orgId)
    .neq("source", "manual").overlaps("period", `[${from},${end})`).order("id").range(a, z));
  return hydrate(ctx, blocks);
}

async function readReminders(ctx: Context, today: string) {
  const { supabase: db, orgId } = ctx;
  const reminders = await pages((a, z) => db.from("stay_details").select("booking_id, external_uid").eq("org_id", orgId).eq("remind_on", today).order("id").range(a, z));
  const bookingIds = reminders.flatMap((d) => d.booking_id ? [d.booking_id] : []);
  const uids = reminders.flatMap((d) => d.external_uid ? [d.external_uid] : []);
  const blocks = (await Promise.all([
    ...chunks(bookingIds).map((ids) => pages((a, z) => db.from("calendar_blocks").select(BLOCK_COLUMNS).eq("org_id", orgId).neq("source", "manual").in("booking_id", ids).order("id").range(a, z))),
    ...chunks(uids).map((ids) => pages((a, z) => db.from("calendar_blocks").select(BLOCK_COLUMNS).eq("org_id", orgId).neq("source", "manual").in("external_uid", ids).order("id").range(a, z))),
  ])).flat();
  return sortStays((await hydrate(ctx, [...new Map(blocks.map((b) => [b.id, b])).values()])).filter((s) => s.remindOn === today));
}

async function readBalances(ctx: Context, today: string) {
  const { supabase: db, orgId } = ctx;
  const bookings = await pages((a, z) => db.from("bookings").select("id, check_in, check_out, guest_name, currency, total_cents, units(name), guest:guests(name)").eq("org_id", orgId)
    .eq("status", "confirmed").gte("check_out", today).order("check_in").order("id").range(a, z));
  const ids = bookings.map((b) => b.id);
  const [payments, details] = await Promise.all([
    Promise.all(chunks(ids).map((batch) => pages((a, z) => db.from("payments").select("booking_id, amount_cents, status").eq("org_id", orgId).eq("status", "approved").in("booking_id", batch).order("id").range(a, z)))).then((r) => r.flat()),
    Promise.all(chunks(ids).map((batch) => pages((a, z) => db.from("stay_details").select("booking_id, guest_name").eq("org_id", orgId).in("booking_id", batch).order("id").range(a, z)))).then((r) => r.flat()),
  ]);
  const nameByBooking = new Map(details.map((d) => [d.booking_id, d.guest_name]));
  const paymentsByBooking = new Map<string, { amountCents: number; status: string }[]>();
  for (const payment of payments) {
    const rows = paymentsByBooking.get(payment.booking_id) ?? [];
    rows.push({ amountCents: payment.amount_cents, status: payment.status });
    paymentsByBooking.set(payment.booking_id, rows);
  }
  return outstandingBalances(bookings.map((b) => ({
    kind: "reservation" as const, id: b.id, bookingId: b.id, unit: b.units?.name ?? "—", name: nameByBooking.get(b.id) ?? b.guest_name ?? b.guest?.name ?? null,
    phone: null, guests: null, channel: "direct", checkIn: b.check_in, checkOut: b.check_out, note: null, remindOn: null,
    currency: b.currency, totalCents: b.total_cents, payments: paymentsByBooking.get(b.id) ?? [],
  })));
}

async function readActions(ctx: Context, today: string, now: Date) {
  const { supabase: db, orgId } = ctx;
  const count = async (query: PromiseLike<{ count: number | null; error: { code?: string } | null }>) => {
    const r = await query;
    if (r.error) throw new TodayReadError(r.error.code ?? "QUERY_FAILED");
    return r.count ?? 0;
  };
  const [vouchers, waiting, upcoming] = await Promise.all([
    ctx.isOwner ? count(db.from("bookings").select("id, payments!inner(id)", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "pending_payment").eq("payments.status", "pending_review")) : 0,
    count(db.from("bookings").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "pending_payment").or(`expires_at.is.null,expires_at.gt.${now.toISOString()}`)),
    readStays(ctx, today, addDays(today, 30)),
  ]);
  const imported = sortStays(upcoming.filter((s) => !s.bookingId && s.checkIn >= today && s.checkIn < addDays(today, 30)));
  // Each imported stay asks for one thing only: an ambiguous one is reviewed, a known reservation is named.
  const unnamed = imported.filter((s) => s.kind === "reservation" && s.channel === "airbnb" && !s.name);
  const review = imported.filter((s) => needsReview(s.kind, s.note));
  return pendingActions([
    ...(ctx.isOwner ? [{ id: "vouchers", count: vouchers, label: `${vouchers} comprobantes por revisar`, href: "/app/bookings?estado=needs_review" }] : []),
    { id: "waiting", count: waiting, label: `${waiting} reservas esperando pago`, href: "/app/bookings?estado=pending_payment" },
    { id: "unnamed", count: unnamed.length, label: `${unnamed.length} reservas de Airbnb sin nombre (próximos 30 días)`, href: `/app/calendar?month=${unnamed[0]?.checkIn.slice(0, 7) ?? today.slice(0, 7)}` },
    { id: "review", count: review.length, label: stayKindDictionary.es.review(review.length), href: `/app/calendar?month=${review[0]?.checkIn.slice(0, 7) ?? today.slice(0, 7)}` },
  ]);
}

async function readCalendarAlerts(ctx: Context, now: Date): Promise<TodayCalendarAlerts> {
  const { supabase: db, orgId } = ctx;
  const [feeds, conflicts] = await Promise.all([
    section("feeds", async () => {
      // Export-only links have no scheduled import. Filter by import_url without returning it.
      const rows = await pages((a, z) => db.from("ical_feeds")
        .select("id, channel, units(name), created_at, last_synced_at, last_error")
        .eq("org_id", orgId).not("import_url", "is", null).order("id").range(a, z));
      return rows.map((feed): TodayFeed => ({
        id: feed.id,
        channel: feed.channel,
        unitName: feed.units?.name ?? null,
        lastSyncedAt: feed.last_synced_at,
        errorCode: feed.last_error,
        isStale: now.getTime() - Date.parse(feed.last_synced_at ?? feed.created_at) > 2 * 60 * 60_000,
      }));
    }),
    section("conflicts", async () => {
      const rows = await pages((a, z) => db.from("sync_conflicts")
        .select("feed_id, period, ical_feeds(unit_id)")
        .eq("org_id", orgId).order("id").range(a, z));
      const boundsByUnit = new Map<string, { start: string; end: string }>();
      const events = rows.map((row) => {
        if (!row.ical_feeds) throw new TodayReadError("MISSING_CONFLICT_FEED");
        const unitId = row.ical_feeds.unit_id;
        const period = parseCalendarPeriod(row.period);
        const bounds = boundsByUnit.get(unitId);
        boundsByUnit.set(unitId, {
          start: bounds && bounds.start < period.start ? bounds.start : period.start,
          end: bounds && bounds.end > period.end ? bounds.end : period.end,
        });
        return { feedId: row.feed_id, unitId, ...period };
      });
      const occupiedByUnit = new Map(await Promise.all([...boundsByUnit].map(async ([unitId, bounds]) => {
        const blocks = await pages((a, z) => db.from("calendar_blocks").select("period")
          .eq("org_id", orgId).eq("unit_id", unitId).overlaps("period", `[${bounds.start},${bounds.end})`)
          .order("period").order("id").range(a, z));
        return [unitId, blocks.map((block) => parseCalendarPeriod(block.period))] as const;
      })));
      const byFeed = new Map<string, { unitId: string; count: number; dates: Set<string> }>();
      for (const event of events) {
        // sync_conflicts records the incoming range. Start at its first occupied night,
        // or show the incoming date if the blocker has since been removed.
        const blocking = occupiedByUnit.get(event.unitId)?.find((block) => block.start < event.end && block.end > event.start);
        const date = blocking && blocking.start > event.start ? blocking.start : event.start;
        const group = byFeed.get(event.feedId) ?? { unitId: event.unitId, count: 0, dates: new Set<string>() };
        group.count += 1;
        group.dates.add(date);
        byFeed.set(event.feedId, group);
      }
      return Array.from(byFeed, ([feedId, group]) => ({
        feedId, unitId: group.unitId, count: group.count, dates: [...group.dates].sort(),
      }));
    }),
  ]);
  return { feeds, conflicts };
}

export async function readToday(ctx: Context, now: Date = new Date()): Promise<TodayData> {
  const today = todayInLima(now);
  const tomorrow = addDays(today, 1);
  const [movements, reminders, balances, actions, calendarAlerts] = await Promise.all([
    // Include yesterday so a checkout exactly today is not lost to the half-open range.
    section("movements", () => readStays(ctx, addDays(today, -1), addDays(today, 2))),
    section("reminders", () => readReminders(ctx, today)),
    ctx.isOwner ? section("balances", () => readBalances(ctx, today)) : Promise.resolve<Section<TodayBalance[]>>({ ok: true, data: [] }),
    section("actions", () => readActions(ctx, today, now)),
    ctx.isOwner ? readCalendarAlerts(ctx, now) : null,
  ]);
  return {
    today, isOwner: ctx.isOwner, actions, reminders, balances, calendarAlerts,
    arrivals: movements.ok ? { ok: true, data: sortStays(movements.data.filter((s) => isStay(s.kind)).filter((s) => s.checkIn === today || s.checkIn === tomorrow)) } : { ok: false },
    departures: movements.ok ? { ok: true, data: sortStays(movements.data.filter((s) => isStay(s.kind)).filter((s) => s.checkOut === today || s.checkOut === tomorrow), "checkOut") } : { ok: false },
  };
}

export async function getToday(): Promise<TodayData | null> {
  const { activeOrg } = await requireActiveOrg();
  if (!activeOrg) return null;
  return readToday({ supabase: await createClient(), orgId: activeOrg.id, isOwner: activeOrg.role === "owner" });
}
