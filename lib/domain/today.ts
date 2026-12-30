import { addDays, assertIsoDate, dayOfWeek, monthOf, todayInLima } from "./dates";
import { BOOKING_CHANNEL_LABEL } from "./calendar";
import { ICAL_CHANNEL_LABELS } from "./ical-feeds";
import type { StayKind } from "./stay-kind";

export type TodayStay = {
  kind: StayKind; id: string; bookingId: string | null; unit: string; name: string | null;
  phone: string | null; guests: number | null; channel: "direct" | keyof typeof ICAL_CHANNEL_LABELS | null;
  checkIn: string; checkOut: string; note: string | null; remindOn: string | null;
};
export type TodayBalance = TodayStay & { currency: "PEN" | "USD"; balanceCents: number };
export type TodayAction = { id: string; count: number; label: string; href: string };
export type Section<T> = { ok: true; data: T } | { ok: false };
export type TodayFeed = {
  id: string; unitName: string | null; channel: keyof typeof ICAL_CHANNEL_LABELS;
  lastSyncedAt: string | null; errorCode: string | null; isStale: boolean;
};
export type TodayConflictGroup = { feedId: string; unitId: string; count: number; dates: string[] };
export type TodayCalendarAlerts = { feeds: Section<TodayFeed[]>; conflicts: Section<TodayConflictGroup[]> };
export type TodayData = {
  calendarAlerts: TodayCalendarAlerts | null;
  today: string; isOwner: boolean; actions: Section<TodayAction[]>;
  arrivals: Section<TodayStay[]>; departures: Section<TodayStay[]>;
  reminders: Section<TodayStay[]>; balances: Section<TodayBalance[]>;
};

export const stayName = (stay: Pick<TodayStay, "name" | "channel">) =>
  stay.name ?? (stay.channel === "airbnb" ? "Airbnb · sin nombre" : "Sin nombre");
export const channelName = (channel: TodayStay["channel"]) => channel === "direct"
  ? BOOKING_CHANNEL_LABEL.direct : channel ? ICAL_CHANNEL_LABELS[channel] : "iCal · canal sin identificar";
export const stayHref = (stay: TodayStay) => stay.bookingId
  ? `/app/bookings/${stay.bookingId}` : `/app/calendar?month=${monthOf(stay.checkIn)}`;
export const sortStays = <T extends TodayStay>(rows: T[], field: "checkIn" | "checkOut" = "checkIn"): T[] =>
  [...rows].sort((a, b) => a[field].localeCompare(b[field]) || a.unit.localeCompare(b.unit, "es") || a.id.localeCompare(b.id));

export function groupByDay(rows: TodayStay[], today: string, field: "checkIn" | "checkOut") {
  return [today, addDays(today, 1)].map((date) => ({ date, label: date === today ? "Hoy" : "Mañana", rows: sortStays(rows.filter((s) => s[field] === date), field) }));
}
export const pendingActions = (actions: TodayAction[]) => actions.filter((a) => a.count > 0);
export const allClear = (actions: Section<TodayAction[]>) => actions.ok && pendingActions(actions.data).length === 0;

/** Payments are already in the booking currency, as in cron_claim_owner_digest; currencies are never added together. */
export function outstandingBalances(rows: (TodayStay & { currency: "PEN" | "USD"; totalCents: number; payments: { amountCents: number; status: string }[] })[]): TodayBalance[] {
  return sortStays(rows.map((row) => ({ ...row, balanceCents: row.totalCents - row.payments.reduce((sum, p) => sum + (p.status === "approved" ? p.amountCents : 0), 0) })))
    .filter((row) => row.balanceCents > 0).slice(0, 10);
}

export function todayTitle(today: string = todayInLima()) {
  const { day, month } = assertIsoDate(today);
  const weekdays = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `Hoy · ${weekdays[dayOfWeek(today)]} ${String(day).padStart(2, "0")} ${months[month - 1]}`;
}
