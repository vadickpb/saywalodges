import Link from "next/link";
import { calendarImportError, calendarStatusDictionary } from "@/dictionaries/calendar-status";
import { ICAL_CHANNEL_LABELS } from "@/lib/domain/ical-feeds";
import { monthOf } from "@/lib/domain/dates";
import type { TodayCalendarAlerts, TodayConflictGroup } from "@/lib/domain/today";

type Language = keyof typeof calendarStatusDictionary;
const actionStyle = "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted focus-visible:outline-2";

function ConflictNotice({ group, lang }: { group: TodayConflictGroup; lang: Language }) {
  const t = calendarStatusDictionary[lang];
  const day = new Intl.DateTimeFormat(lang === "es" ? "es-PE" : "en-US", {
    dateStyle: "medium", timeZone: "UTC",
  });
  return <div className="space-y-1">
    <p className="text-sm font-medium text-destructive">{t.conflictCount(group.count)}</p>
    <ul className="flex flex-wrap gap-2">{group.dates.map((date) =>
      <li key={date}>
        <Link className={actionStyle} href={`/app/calendar?${new URLSearchParams({ month: monthOf(date), unit: group.unitId })}#day-${date}`}>
          {t.viewDate(day.format(new Date(date)))}
        </Link>
      </li>)}</ul>
  </div>;
}

export function CalendarAlerts({ alerts, lang }: { alerts: TodayCalendarAlerts; lang: Language }) {
  const t = calendarStatusDictionary[lang];
  const stamp = new Intl.DateTimeFormat(lang === "es" ? "es-PE" : "en-US", {
    dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima",
  });
  const feeds = alerts.feeds.ok ? alerts.feeds.data : [];
  const conflicts = new Map((alerts.conflicts.ok ? alerts.conflicts.data : []).map((group) => [group.feedId, group]));
  const feedIds = new Set(feeds.map((feed) => feed.id));
  return <div className="space-y-3">
    {!alerts.feeds.ok && <p role="alert" className="text-sm text-destructive">{t.feedsUnavailable}</p>}
    {!alerts.conflicts.ok && <p role="alert" className="text-sm text-destructive">{t.conflictsUnavailable}</p>}
    {alerts.feeds.ok && !feeds.length && <p className="text-sm text-muted-foreground">{t.noFeeds}</p>}
    {(feeds.length > 0 || conflicts.size > 0) && <ul className="grid gap-3 lg:grid-cols-2">
      {feeds.map((feed) => {
        const group = conflicts.get(feed.id);
        const channel = feed.channel === "other" ? t.otherChannel : ICAL_CHANNEL_LABELS[feed.channel];
        const warning = feed.errorCode !== null ? calendarImportError(feed.errorCode, lang)
          : feed.isStale ? (feed.lastSyncedAt ? t.stale : t.firstReadPending) : null;
        return <li key={feed.id} className="min-w-0 space-y-2 rounded-lg border p-3">
          <h3 className="break-words font-medium">{feed.unitName ? `${feed.unitName} · ${channel}` : channel}</h3>
          <p className="text-sm text-muted-foreground">{t.lastSuccess} · {feed.lastSyncedAt
            ? <time dateTime={feed.lastSyncedAt}>{stamp.format(new Date(feed.lastSyncedAt))}</time>
            : t.never}</p>
          {warning && <div className="space-y-2">
            <p className="text-sm text-destructive">{warning}</p>
            <Link className={actionStyle} href={`/app/calendar/feeds#feed-${feed.id}`}>{t.checkFeed}</Link>
          </div>}
          {group && <ConflictNotice group={group} lang={lang} />}
        </li>;
      })}
      {[...conflicts.values()].filter((group) => !feedIds.has(group.feedId)).map((group) =>
        <li key={group.feedId} className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">{t.unknownFeed}</h3>
          <ConflictNotice group={group} lang={lang} />
        </li>)}
    </ul>}
  </div>;
}
