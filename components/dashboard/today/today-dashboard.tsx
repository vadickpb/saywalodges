import Link from "next/link";
import { CalendarAlerts } from "./calendar-alerts";
import { SystemStatusBanner } from "./system-status-banner";
import { calendarStatusDictionary } from "@/dictionaries/calendar-status";
import { Suspense, type ReactNode } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { BookingBadge } from "@/components/dashboard/booking-badge";
import { formatPrice } from "@/lib/domain/rates-management";
import { showDate } from "@/lib/domain/booking-format";
import { allClear, channelName, groupByDay, stayHref, stayName, todayTitle, type Section, type TodayData, type TodayStay } from "@/lib/domain/today";

const ERROR = "No se pudo cargar esta sección";
function TodaySection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title}><Card className="gap-4"><CardHeader><h2 className="text-lg font-semibold">{title}</h2></CardHeader><CardContent>{children}</CardContent></Card></section>;
}
function StayRow({ stay, note = false }: { stay: TodayStay; note?: boolean }) {
  const dialablePhone = stay.phone?.replace(/[^+\d]/g, "") ?? "";
  return <li className="space-y-1 border-b py-2 last:border-0">
    <Link href={stayHref(stay)} className="block min-h-11 rounded py-2 hover:underline focus-visible:outline-2">
      <span className="block font-medium">{stay.unit} · {stayName(stay)}</span>
      <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <BookingBadge label={channelName(stay.channel)} tone="muted" />
        <span>{stay.guests === null ? "Huéspedes sin indicar" : `${stay.guests} ${stay.guests === 1 ? "huésped" : "huéspedes"}`}</span>
      </span>
      {note && <span className="mt-1 block whitespace-pre-wrap text-sm">{stay.note ?? "Sin nota"}</span>}
    </Link>
    {/\d/.test(dialablePhone) && <a className="inline-flex min-h-11 items-center rounded text-sm underline" href={`tel:${dialablePhone}`}>{stay.phone}</a>}
  </li>;
}
function Movements({ title, section, today, field, empty }: { title: string; section: Section<TodayStay[]>; today: string; field: "checkIn" | "checkOut"; empty: string }) {
  return <TodaySection title={title}>
    {!section.ok ? <p className="text-sm text-muted-foreground">{ERROR}</p> : !section.data.length ? <p className="text-sm text-muted-foreground">{empty}</p> :
      <div className="space-y-4">{groupByDay(section.data, today, field).filter((group) => group.rows.length).map((group) => <div key={group.date}>
        <h3 className="text-sm font-semibold">{group.label} · {showDate(group.date)}</h3>
        <ul>{group.rows.map((stay) => <StayRow key={stay.id} stay={stay} />)}</ul>
      </div>)}</div>}
  </TodaySection>;
}

export function TodayDashboard({ data }: { data: TodayData }) {
  const lang = "es";
  const t = calendarStatusDictionary[lang];
  return <div className="space-y-6">
    <h1 className="text-2xl font-semibold tracking-tight">{todayTitle(data.today)}</h1>
    {data.isOwner && <Suspense fallback={null}><SystemStatusBanner /></Suspense>}
    <div className="grid items-start gap-6 md:grid-cols-2">
      <TodaySection title="Pendientes">
        {!data.actions.ok ? <p className="text-sm text-muted-foreground">{ERROR}</p> : allClear(data.actions) ? <p className="text-sm">{t.noPendingBookings}</p> :
          <ul className="space-y-3">{data.actions.data.map((action) => <li key={action.id}><Link className="flex min-h-11 items-center justify-between gap-3 rounded-lg border p-4 font-medium hover:bg-muted/50 focus-visible:outline-2" href={action.href}><span>{action.label}</span><span aria-hidden="true">→</span></Link></li>)}</ul>}
      </TodaySection>
      <div className="space-y-6">
        <Movements title="Llegadas" section={data.arrivals} today={data.today} field="checkIn" empty="Sin llegadas hoy ni mañana" />
        <Movements title="Salidas" section={data.departures} today={data.today} field="checkOut" empty="Sin salidas hoy ni mañana" />
      </div>
      {data.calendarAlerts && <div className="md:col-span-2"><TodaySection title={t.title}>
        <CalendarAlerts alerts={data.calendarAlerts} lang={lang} />
      </TodaySection></div>}
      <div className="md:col-span-2"><TodaySection title="Recordatorios de hoy">
        {!data.reminders.ok ? <p className="text-sm text-muted-foreground">{ERROR}</p> : !data.reminders.data.length ? <p className="text-sm text-muted-foreground">Sin recordatorios hoy</p> :
          <ul>{data.reminders.data.map((stay) => <StayRow key={stay.id} stay={stay} note />)}</ul>}
      </TodaySection></div>
      {data.isOwner && <div className="md:col-span-2"><TodaySection title="Saldos por cobrar">
        {!data.balances.ok ? <p className="text-sm text-muted-foreground">{ERROR}</p> : !data.balances.data.length ? <p className="text-sm text-muted-foreground">Sin saldos por cobrar</p> : <>
          <ul className="divide-y">{data.balances.data.map((balance) => <li key={balance.id}><Link href={stayHref(balance)} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded py-3 hover:underline focus-visible:outline-2">
            <span><span className="block font-medium">{balance.unit} · {stayName(balance)}</span><span className="text-sm text-muted-foreground">{showDate(balance.checkIn)} → {showDate(balance.checkOut)}</span></span>
            <span className="font-semibold">{formatPrice(balance.balanceCents, balance.currency)}</span>
          </Link></li>)}</ul>
          <Link href="/app/bookings?estado=confirmed" className="inline-flex min-h-11 items-center text-sm underline">Ver todas</Link>
        </>}
      </TodaySection></div>}
    </div>
  </div>;
}
