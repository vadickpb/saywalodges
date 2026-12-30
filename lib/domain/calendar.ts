import { z } from "zod";
import { parseDateRange, type DateRange } from "./availability";
import { addDays, dayOfWeek, daysBetween, monthBounds, monthOf, type IsoMonth } from "./dates";
import { firstName, type StayDetails, type StayKey } from "./stay-details";
import { BLOCK_REASONS, stayKind, type BlockReason } from "./stay-kind";
import { stayKindDictionary } from "@/dictionaries/stay-kind";

const kindText = stayKindDictionary.es;
/** An empty select means "no reason". */
export const blockReasonSchema = z.preprocess((value) => value === "" ? null : value, z.enum(BLOCK_REASONS, "Selecciona un motivo válido.").nullable());

export const MAX_MANUAL_NIGHTS = 366;
export const manualBlockSchema = z.object({
  unitId: z.uuid("Selecciona una unidad."),
  start: z.string(),
  end: z.string(),
  note: z.string().trim().max(500, "La nota admite hasta 500 caracteres."),
  reason: blockReasonSchema.optional(),
}).superRefine((input, ctx) => {
  const parsed = parseDateRange(input.start, input.end);
  if (!parsed.ok) ctx.addIssue({ code: "custom", path: ["end"], message: "Ingresa fechas válidas; la salida debe ser posterior al inicio." });
  else if (daysBetween(input.start, input.end) > MAX_MANUAL_NIGHTS) ctx.addIssue({ code: "custom", path: ["end"], message: "El bloqueo admite hasta 366 noches." });
});
export type ManualBlockInput = z.infer<typeof manualBlockSchema>;
export type CalendarSource = "booking" | "ical" | "manual";
export type CalendarChannel = "airbnb" | "booking" | "vrbo" | "other";
export type CalendarBlock = DateRange & {
  id: string; unitId: string; source: CalendarSource; note: string | null; derived: boolean; channel?: CalendarChannel | null;
  channelRef?: string | null;
  /** SD-1169: the channel itself says "Not available" (iCal), and why the owner closed the dates (manual). See stayKind(). */
  icalBlocked?: boolean; reason?: BlockReason | null; piece?: boolean;
  /** SD-1192: a "Not available" kept only for its note or reminder: other blocks already occupy its nights. */
  informational?: boolean;
  origin?: Omit<CalendarBlock, "origin"> & { unitName: string };
  /** SD-1129: identifies the stay (a web/manual booking, or an iCal reservation) and carries what the owner already saved. */
  stayKey?: StayKey | null; stay?: StayDetails | null;
  /** SD-1136: money and status of a web/manual booking, so the stay panel can show what Airbnb shows (total, paid, balance). */
  booking?: CalendarBooking | null;
};
export type CalendarBooking = {
  id: string; status: "pending_payment" | "confirmed" | "cancelled" | "expired"; currency: "PEN" | "USD";
  totalCents: number; quotedTotalCents: number | null; /** null when payments could not be read: never show a balance then. */ paidCents: number | null; email: string | null;
};

export const BOOKING_CHANNEL_LABEL = { direct: "Directo", airbnb: "Airbnb", booking: "Booking", other: "Otro" };

// Never infer channels from notes, UUIDs or external UIDs.
export const CALENDAR_SOURCES = {
  booking: { label: "Directa", short: "D", className: "bg-emerald-100 text-emerald-950 border-emerald-500", bar: "bg-emerald-700 text-white" },
  airbnb: { label: "Airbnb", short: "A", className: "bg-rose-100 text-rose-950 border-rose-500", bar: "bg-rose-700 text-white" },
  bookingChannel: { label: "Booking", short: "B", className: "bg-blue-100 text-blue-950 border-blue-500", bar: "bg-blue-600 text-white" },
  manual: { label: "Manual", short: "M", className: "bg-amber-100 text-amber-950 border-amber-500", bar: "bg-zinc-600 text-white" },
  vrbo: { label: "Vrbo", short: "V", className: "bg-cyan-100 text-cyan-950 border-cyan-500", bar: "bg-cyan-700 text-white" },
  other: { label: "Otro", short: "O", className: "bg-violet-100 text-violet-950 border-violet-500", bar: "bg-violet-600 text-white" },
  ical: { label: "iCal · canal sin identificar", short: "I", className: "bg-violet-100 text-violet-950 border-violet-500", bar: "bg-violet-600 text-white" },
};

/** Style of a block. iCal blocks take the channel of the feed that imported them (Airbnb, Booking, Vrbo). */
export function blockStyle(block: Pick<CalendarBlock, "source" | "channel">) {
  if (block.source === "ical" || block.source === "booking") {
    if (block.channel === "airbnb") return CALENDAR_SOURCES.airbnb;
    if (block.channel === "booking") return CALENDAR_SOURCES.bookingChannel;
    if (block.channel === "vrbo") return CALENDAR_SOURCES.vrbo;
    if (block.source === "booking" && block.channel === "other") return CALENDAR_SOURCES.other;
  }
  return CALENDAR_SOURCES[block.source];
}

const manualBlockLabel = (block: Pick<CalendarBlock, "reason">) => block.reason ? kindText.reasons[block.reason] : kindText.blocked;

/** Shadows are stored as manual blocks even when their origin is a reservation. Display the origin's current identity. */
export function calendarBlockPresentation(block: CalendarBlock) {
  const origin = block.derived && block.origin ? block.origin : block;
  const style = blockStyle(origin);
  const guest = firstName(origin.stay?.name ?? null);
  return { style, guest, label: guest ?? (origin.source === "manual" ? manualBlockLabel(origin) : origin.source === "booking" ? "Reserva" : style.label) };
}

/** Shared by bars, month cells, compact overview and list. Fade backgrounds, never text. */
export function calendarBlockVisual(block: CalendarBlock) {
  const { style } = calendarBlockPresentation(block);
  const pattern = block.derived ? "calendar-shadow border border-dotted" : "border border-solid";
  return {
    className: `${style.className} ${pattern}`,
    cell: `${style.className.split(" ").filter((token) => !token.startsWith("border")).join(" ")}${block.derived ? " calendar-shadow" : ""}`,
    bar: `${block.derived ? style.className : style.bar} ${pattern}`,
  };
}

/** Name an origin in the legend only when it describes every visible shadow. */
export function calendarShadowOriginName(blocks: readonly CalendarBlock[]): string | null {
  const origins = new Map(blocks.filter((block) => block.derived)
    .map((block) => [block.origin?.unitId, block.origin?.unitName]));
  return origins.size === 1 ? origins.values().next().value?.trim() || null : null;
}

/** Put the origin first; a one-night own stay uses its first name to fit narrow bars. */
export function calendarBlockBarLabel(block: CalendarBlock): string {
  if (block.derived) {
    const guest = firstName(block.origin?.stay?.name ?? null);
    return `↳ ${block.origin?.unitName?.trim() || "otra unidad"}${guest ? ` · ${guest}` : ""}`;
  }
  if (block.source !== "manual" && daysBetween(block.start, block.end) === 1) {
    return firstName(block.stay?.name ?? null) ?? blockStyle(block).label;
  }
  return calendarBlockLabel(block, "", { includeUnit: false });
}

/** iCal never supplies a guest name; invite the owner to record it in the stay panel. */
export function calendarNeedsGuestName(block: CalendarBlock): boolean {
  return !block.derived && block.source === "ical" && !block.icalBlocked && !block.piece && block.channel === "airbnb" && !block.stay?.name?.trim();
}

/** Plain text only: render with React text children, including owner-defined unit and guest names. */
export function calendarBlockLabel(block: CalendarBlock, unitName: string, {
  includeUnit = true, inviteGuestName = false,
}: { includeUnit?: boolean; inviteGuestName?: boolean } = {}): string {
  let label: string;
  if (block.derived) {
    const guest = block.origin?.stay?.name?.trim();
    label = `Ocupada por ${block.origin?.unitName ?? "otra unidad"}${guest ? ` · ${guest}` : ""}`;
  } else {
    label = block.source === "manual" ? manualBlockLabel(block) : block.stay?.name?.trim() || blockStyle(block).label;
    if (stayKind(block) === "mirror") label += ` · ${kindText.unavailable}`;
    if (inviteGuestName && calendarNeedsGuestName(block)) label += " · añadir nombre";
  }
  return includeUnit ? `${unitName} · ${label}` : label;
}

/** Decode the finite canonical date range returned by PostgREST; fail closed on unexpected data. */
export function parseCalendarPeriod(value: unknown): DateRange {
  const match = typeof value === "string" && /^\["?(\d{4}-\d{2}-\d{2})"?,"?(\d{4}-\d{2}-\d{2})"?\)$/.exec(value);
  const result = match && parseDateRange(match[1], match[2]);
  if (!result || !result.ok) throw new Error("Invalid calendar period");
  return result.range;
}

export function calendarMonth(month: IsoMonth) {
  const bounds = monthBounds(month);
  return {
    ...bounds,
    dates: Array.from({ length: bounds.days }, (_, i) => addDays(bounds.start, i)),
    offset: (dayOfWeek(bounds.start) + 6) % 7,
    previous: month === "0001-01" ? null : monthOf(addDays(bounds.start, -1)),
    next: bounds.endExclusive ? monthOf(bounds.endExclusive) : null,
  };
}

// SD-1135: the owner calendar shows consecutive months so a stay can cross a month boundary (31 dic → 2 ene).
export const VISIBLE_MONTHS = 2;

/** `count` consecutive months starting at `month`; stops at the end of the supported calendar. */
export function visibleMonths(month: IsoMonth, count: number = VISIBLE_MONTHS): IsoMonth[] {
  const months: IsoMonth[] = [month];
  while (months.length < count) {
    const next = calendarMonth(months[months.length - 1]).next;
    if (!next) break;
    months.push(next);
  }
  return months;
}

/** The `[start, end)` period covered by `count` months from `month`, as a Postgres daterange literal. */
export function visiblePeriod(month: IsoMonth, count: number = VISIBLE_MONTHS): string {
  const months = visibleMonths(month, count);
  const last = monthBounds(months[months.length - 1]);
  const start = monthBounds(month).start;
  return last.endExclusive ? `[${start},${last.endExclusive})` : `[${start},9999-12-31]`;
}

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "2026-12" → "diciembre 2026". Fixed table: never depends on the host locale. */
export function monthLabel(month: IsoMonth): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${Number(month.slice(0, 4))}`;
}

/** "2026-12-31" → "31 dic". */
export function shortDateLabel(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTH_NAMES[Number(date.slice(5, 7)) - 1].slice(0, 3)}`;
}

/** Display-only sum of the nightly prices of `[start, end)`; null when any night has no known price. */
export function rangeTotal(prices: Readonly<Record<string, number | null>>, start: string, end: string): number | null {
  let total = 0;
  for (let date = start; date < end; date = addDays(date, 1)) {
    const price = prices[date];
    if (typeof price !== "number") return null;
    total += price;
  }
  return total;
}

// SD-1136: the Airbnb-style month. Each week is a row of 7 cells (null = a day of another month) and each stay is ONE bar per week,
// from the middle of the arrival day to the middle of the departure day (the departure day is free for the next guest).
export type WeekBar = { block: CalendarBlock; left: number; right: number; opensHere: boolean; closesHere: boolean };

export function monthWeeks(month: IsoMonth): (string | null)[][] {
  const m = calendarMonth(month);
  const cells: (string | null)[] = [...Array<null>(m.offset).fill(null), ...m.dates];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/**
 * SD-1192: an informational row shares its nights with the shadows that cover them, and the calendar shows the first block of a day. Real stays go
 * first, then the row that carries the note, then the shadows; a shadow entirely inside that row is left out, so two bars are not drawn on top of
 * each other (weekBars paints the note over a longer one). Without informational rows the list is returned as it is.
 */
export function arrangeInformational(blocks: CalendarBlock[]): CalendarBlock[] {
  const notes = blocks.filter((block) => block.informational);
  if (notes.length === 0) return blocks;
  const rank = (block: CalendarBlock) => block.informational ? 1 : block.derived ? 2 : 0;
  return blocks
    .filter((block) => !block.derived || !notes.some((n) => n.unitId === block.unitId && n.start <= block.start && block.end <= n.end))
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * SD-1192: dates closed by hand on Airbnb do not close the other listings there. In an exclusive property the owner can put a Saywa block on them,
 * which does. create_manual_calendar_block displaces exactly these blocks.
 */
export function canBlockOverMirror(block: CalendarBlock, exclusive: boolean, today: string): boolean {
  return exclusive && block.source === "ical" && block.channel === "airbnb" && !!block.icalBlocked && !block.informational
    && !block.stay?.name?.trim() && block.end > today;
}

/** Bars of one week, in column units (0..7). A bar that continues into another week or month stays open on that side. */
export function weekBars(blocks: readonly CalendarBlock[], week: readonly (string | null)[]): WeekBar[] {
  const used = week.flatMap((d, i) => (d ? [i] : []));
  if (used.length === 0) return [];
  const first = used[0];
  const last = used[used.length - 1];
  const weekStart = addDays(week[first] as string, -first);
  const bars: WeekBar[] = [];
  for (const block of blocks) {
    const startCol = daysBetween(weekStart, block.start);
    const endCol = daysBetween(weekStart, block.end);
    if (endCol < first || startCol > last) continue;
    const opensHere = startCol >= first;
    const closesHere = endCol <= last;
    const left = opensHere ? startCol + 0.5 : first;
    const right = closesHere ? endCol + 0.5 : last + 1;
    if (right > left) bars.push({ block, left, right, opensHere, closesHere });
  }
  // Later bars are painted on top: the row that carries a note stays visible over a longer shadow.
  return bars.sort((a, b) => Number(!!a.block.informational) - Number(!!b.block.informational));
}

export const BOOKING_STATUS_LABEL: Record<CalendarBooking["status"], string> = {
  pending_payment: "Pendiente de pago", confirmed: "Confirmada", cancelled: "Cancelada", expired: "Vencida",
};

/** "$220" / "S/220": the nightly price inside a calendar cell, short enough not to be cut off. Whole units only. */
export function compactPrice(cents: number, currency: "PEN" | "USD"): string {
  return `${currency === "PEN" ? "S/" : "$"}${Math.round(cents / 100).toLocaleString("en-US")}`;
}
