import { z } from "zod";
import { parseDateRange, type DateRange } from "./availability";
import { addDays, dayOfWeek, daysBetween, monthBounds, monthOf, type IsoMonth } from "./dates";
import type { StayDetails, StayKey } from "./stay-details";

export const MAX_MANUAL_NIGHTS = 366;
export const manualBlockSchema = z.object({
  unitId: z.uuid("Selecciona una unidad."),
  start: z.string(),
  end: z.string(),
  note: z.string().trim().max(500, "La nota admite hasta 500 caracteres."),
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
  /** SD-1129: identifies the stay (a web/manual booking, or an iCal reservation) and carries what the owner already saved. */
  stayKey?: StayKey | null; stay?: StayDetails | null;
};

// SD-301 has no channel metadata yet. Never infer channels from notes, UUIDs or external UIDs.
export const CALENDAR_SOURCES = {
  booking: { label: "Directa", short: "D", className: "bg-emerald-100 text-emerald-950 border-emerald-500" },
  airbnb: { label: "Airbnb", short: "A", className: "bg-rose-100 text-rose-950 border-rose-500" },
  bookingChannel: { label: "Booking", short: "B", className: "bg-blue-100 text-blue-950 border-blue-500" },
  manual: { label: "Manual", short: "M", className: "bg-amber-100 text-amber-950 border-amber-500" },
  vrbo: { label: "Vrbo", short: "V", className: "bg-cyan-100 text-cyan-950 border-cyan-500" },
  ical: { label: "iCal · canal sin identificar", short: "I", className: "bg-violet-100 text-violet-950 border-violet-500" },
};

/** Style of a block. iCal blocks take the channel of the feed that imported them (Airbnb, Booking, Vrbo). */
export function blockStyle(block: Pick<CalendarBlock, "source" | "channel">) {
  if (block.source === "ical") {
    if (block.channel === "airbnb") return CALENDAR_SOURCES.airbnb;
    if (block.channel === "booking") return CALENDAR_SOURCES.bookingChannel;
    if (block.channel === "vrbo") return CALENDAR_SOURCES.vrbo;
  }
  return CALENDAR_SOURCES[block.source];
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
