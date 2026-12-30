import Link from "next/link";
import { moduleEnabled } from "@/lib/modules";
import { requireActiveOrg } from "@/lib/dal/organizations";
import { z } from "zod";
import { getExclusiveOccupancy } from "@/lib/dal/exclusive-occupancy";
import { getCalendarContext, readCalendar, CALENDAR_ERROR } from "@/lib/dal/calendar";
import { calendarMonth, calendarBlockPresentation, calendarBlockVisual, calendarShadowOriginName, calendarBlockLabel, CALENDAR_SOURCES, monthLabel, visibleMonths, VISIBLE_MONTHS } from "@/lib/domain/calendar";
import { addDays, currentMonthInLima, isIsoMonth, todayInLima } from "@/lib/domain/dates";
import { occupancyNights } from "@/lib/domain/stay-kind";
import { stayKindDictionary } from "@/dictionaries/stay-kind";
import { rangeContains } from "@/lib/domain/availability";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { getPricingData } from "@/lib/dal/rates";
import { nightlyPrices } from "@/lib/domain/nightly-prices";
import { AirbnbCalendar } from "@/components/dashboard/airbnb-calendar";
import { CalendarBlockForm } from "@/components/dashboard/calendar-block-form";
import { RowAction } from "@/components/dashboard/row-action";
import { deleteManualBlockAction } from "./actions";
import { listReminders } from "@/lib/dal/stay-details";
import { getMessageLibrary } from "@/lib/dal/message-templates";
import { inSensitiveWindow, splitSecrets } from "@/lib/domain/message-templates";
import { reminderSummary } from "@/lib/domain/stay-details";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getCalendarContext();
  if (!ctx) return <p>No tienes una propiedad activa.</p>;
  const { activeOrg } = await requireActiveOrg();
  const params = await searchParams;
  const month = typeof params.month === "string" && isIsoMonth(params.month) ? params.month : currentMonthInLima();
  const rawUnit = params.unit;
  const compact = rawUnit === "all";
  const unitId = typeof rawUnit === "string" && z.uuid().safeParse(rawUnit).success ? rawUnit : undefined;
  if (rawUnit && !unitId && !compact) return <p role="alert">Selecciona una unidad válida. <Link href="/app/calendar" className="underline">Ver calendario</Link></p>;
  let data;
  // SD-1135: a unit calendar shows two months so a stay can cross the month boundary; the compact overview stays one month.
  try { data = await readCalendar(ctx, month, unitId, compact ? 1 : VISIBLE_MONTHS); }
  catch { return <p role="alert">{CALENDAR_ERROR}</p>; }
  if (data.invalidUnit) return <p role="alert">Unidad no disponible. <Link href="/app/calendar" className="underline">Ver todas las unidades</Link></p>;
  const { units } = data;
  // Default view is the new calendar of the first house; "Todas" (unit=all) keeps the compact overview.
  const selected = units.find((unit) => unit.id === (unitId ?? (compact ? undefined : units[0]?.id)));
  const blocks = selected ? data.blocks.filter((block) => block.unitId === selected.id) : data.blocks;
  const shadowOriginName = calendarShadowOriginName(blocks);
  const bounds = calendarMonth(month);
  const shownMonths = selected ? visibleMonths(month) : [month];
  const shownDates = shownMonths.flatMap((m) => calendarMonth(m).dates);
  // Display-only prices (SD-421): a pricing failure must never hide the calendar.
  let prices: Record<string, number | null> = {};
  let currency: "PEN" | "USD" = "PEN";
  if (selected) {
    try {
      const pricing = await getPricingData();
      if (pricing) { currency = pricing.currency; prices = nightlyPrices(selected.id, shownDates, pricing.rates, pricing.seasons, pricing.currency, pricing.priceRanges); }
    } catch { prices = {}; }
  }
  // SD-1129: reminders the owner set on a stay, for today and tomorrow. A failure here never hides the calendar.
  const today = todayInLima();
  const reminders = await listReminders(today, addDays(today, 1)).catch(() => []);
  // SD-1130: messages ready to send, per stay. The Wi-Fi password and the door code leave the server only for stays inside their window.
  const fullLibrary = await getMessageLibrary().catch(() => null);
  const split = fullLibrary ? splitSecrets(fullLibrary.house) : null;
  const library = fullLibrary && split ? { templates: fullLibrary.templates, house: split.publicHouse } : null;
  const secrets = split ? {
    byBlock: Object.fromEntries(blocks.filter((b) => b.stayKey && inSensitiveWindow({ checkIn: b.start, checkOut: b.end }, today)).map((b) => [b.id, split.secrets])),
    configured: split.configured,
  } : null;
  // Only shows a shortcut; the database decides on its own.
  const exclusive = selected ? (await getExclusiveOccupancy().catch(() => null)) === true : false;
  const href = (target: string) => `/app/calendar?${new URLSearchParams({ month: target, unit: selected?.id ?? "all" })}`;
  return <div className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Calendario</h1><p className="text-sm text-muted-foreground">Noches ocupadas · America/Lima · la fecha de salida queda libre.</p></div>
      {activeOrg?.role === "owner" && (
        <Link href="/app/calendar/feeds" className="rounded border px-3 py-2 text-sm font-medium">Calendarios para Airbnb y Booking</Link>
      )}
    </div>
    {reminders.length > 0 && <Card aria-label="Recordatorios"><CardHeader><CardTitle>Recordatorios · hoy y mañana</CardTitle></CardHeader><CardContent>
      <ul className="space-y-2 text-sm">{reminders.map((r, i) => <li key={`${r.remindOn}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border p-3">
        <span className="min-w-0 break-words"><strong>{r.remindOn === today ? "Hoy" : "Mañana"}</strong> · {reminderSummary(r)}</span>
        {r.unitId && r.start && <Link className="underline" href={`/app/calendar?${new URLSearchParams({ month: r.start.slice(0, 7), unit: r.unitId })}`}>Ver estadía ({units.find((u) => u.id === r.unitId)?.name ?? "calendario"}, llega {r.start})</Link>}
      </li>)}</ul>
    </CardContent></Card>}
    <Card><CardHeader><CardTitle>Ocupación mensual</CardTitle></CardHeader><CardContent className="space-y-4">
      <form key={`${month}-${selected?.id ?? "all"}`} className="flex flex-col gap-3 sm:flex-row sm:items-end" method="get">
        <div className="space-y-2"><Label htmlFor="calendar-month">Mes</Label><input id="calendar-month" name="month" type="month" defaultValue={month} required className="h-11 w-full rounded-md border bg-background px-3" /></div>
        <div className="min-w-0 space-y-2 sm:flex-1"><Label htmlFor="calendar-unit">Unidad / vista</Label><select id="calendar-unit" name="unit" defaultValue={selected?.id ?? "all"} className="h-11 w-full rounded-md border bg-background px-3"><option value="all">Todas · vista compacta</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}{u.active ? "" : " (inactiva)"}</option>)}</select></div>
        <Button type="submit">Ver calendario</Button>
      </form>
      {!selected && <nav aria-label="Navegación mensual" className="flex flex-wrap items-center justify-between gap-3">
        {bounds.previous ? <Link className="rounded border px-3 py-2 text-sm" href={href(bounds.previous)}>← Anterior</Link> : <span />}
        <h2 className="font-semibold">{month}</h2>
        {bounds.next ? <Link className="rounded border px-3 py-2 text-sm" href={href(bounds.next)}>Siguiente →</Link> : <span />}
      </nav>}
      <ul aria-label="Leyenda de fuentes" className="flex flex-wrap gap-2 text-xs">
        {Object.entries(CALENDAR_SOURCES).filter(([key]) => key !== "other").map(([key, source]) => (
          <li key={key} className={`rounded border px-2 py-1 ${source.className}`}>{source.short} · {source.label}</li>
        ))}
      </ul>
      <ul aria-label="Leyenda de ocupación" className="flex flex-wrap gap-3 text-xs">
        <li className="flex items-center gap-2"><span aria-hidden="true" className="h-5 w-9 rounded border border-solid bg-emerald-600" />Reserva de esta unidad · color = canal</li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="calendar-shadow h-5 w-9 rounded border border-dotted border-emerald-500 bg-emerald-100" />Ocupada por otra unidad{shadowOriginName ? ` (${shadowOriginName})` : ""}</li>
      </ul>
      <p className="text-xs text-muted-foreground">Airbnb solo comparte las fechas; el nombre lo escribes tú al abrir la reserva</p>
      <p className="text-xs text-muted-foreground">Los bloques importados por iCal toman el canal del calendario conectado (Airbnb, Booking, Vrbo). · = libre.</p>
      {units.length === 0 ? <p>
        Aún no hay unidades. <Link href="/app/site/units" className="underline">Configurar unidades</Link>
      </p> : selected ? <AirbnbCalendar
        financeEnabled={moduleEnabled("finance") && activeOrg?.role === "owner"} key={selected.id} month={month} unit={selected} blocks={blocks}
        prices={prices} currency={currency} library={library} today={today} secrets={secrets}
        canRegister={activeOrg?.role === "owner"} exclusive={exclusive}
      /> : <div className="space-y-4">{units.map((unit) => {
        const unitBlocks = blocks.filter((block) => block.unitId === unit.id);
        const occupancy = occupancyNights(unitBlocks, month);
        return <section key={unit.id} className="rounded-lg border p-3"><Link href={`/app/calendar?${new URLSearchParams({ month, unit: unit.id })}`} className="block truncate font-semibold underline" title={unit.name}>{unit.name}{unit.active ? "" : " (inactiva)"}</Link><p className="mb-2 text-xs text-muted-foreground">{stayKindDictionary.es.occupancy(occupancy.stays, bounds.days, occupancy.closed)}</p><div className="flex flex-wrap gap-1" aria-label={`Días de ${unit.name}`}>{bounds.dates.map((date) => {
          const block = unitBlocks.find((block) => rangeContains(block, date));
          const presentation = block ? calendarBlockPresentation(block) : null;
          const source = presentation?.style;
          const label = block ? `${calendarBlockLabel(block, unit.name, { inviteGuestName: false })} · ${block.start} → ${block.end} (salida libre)` : `${unit.name} · Libre`;
          return <span key={date} role="img" data-shadow={block?.derived ?? false} className={`flex h-10 w-10 flex-col items-center justify-center rounded border text-xs ${block ? calendarBlockVisual(block).className : "bg-background"}`} title={`${date}: ${label}`} aria-label={`${date}: ${label}`}><span aria-hidden="true">{Number(date.slice(-2))}<br />{source?.short ?? "·"}</span></span>;
        })}</div></section>;
      })}</div>}
    </CardContent></Card>
    {units.length > 0 && !selected && <Card><CardHeader><CardTitle>Crear bloqueo manual</CardTitle></CardHeader><CardContent><CalendarBlockForm key={`${month}-${unitId ?? "all"}`} units={units} unitId={unitId} start={bounds.start} end={addDays(bounds.start, 1)} /></CardContent></Card>}
    <Card><CardHeader><CardTitle>Bloques de {shownMonths.map(monthLabel).join(" y ")}{selected ? ` · ${selected.name}` : ""}</CardTitle></CardHeader><CardContent>
      {blocks.length === 0 ? <p className="text-sm text-muted-foreground">No hay bloques en estas fechas.</p> : <ul className="space-y-3">{blocks.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id)).map((block) => {
        const presentation = calendarBlockPresentation(block);
        const label = calendarBlockLabel(block, units.find((unit) => unit.id === block.unitId)?.name ?? "Unidad", { inviteGuestName: !!selected });
        const description = `${label} · ${block.start} → ${block.end} (salida libre)`;
        return <li key={block.id} title={description} data-shadow={block.derived} className={`${block.derived ? calendarBlockVisual(block).className : "border"} flex flex-col gap-3 rounded-lg p-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="min-w-0 space-y-1"><p className="truncate font-medium">{label}</p><p className="text-sm">{block.start} → {block.end} (salida libre)</p><span className={`inline-block rounded border px-2 py-1 text-xs ${presentation.style.className}`}>{presentation.style.label}</span>{block.note && <p className="whitespace-pre-wrap break-words text-sm">{block.note}</p>}</div>
        {block.derived ? <p className="text-sm">
          Se libera sola al eliminar el bloqueo o cancelar la reserva en la unidad de origen.
        </p> : block.source === "manual" && <RowAction
          action={deleteManualBlockAction} fields={{ id: block.id }} label="Eliminar bloqueo"
          ariaLabel={`Eliminar bloqueo del ${block.start} al ${block.end}`}
          confirm={{
            title: "¿Eliminar bloqueo manual?",
            description: `${block.start} → ${block.end}. ${block.note ?? "Sin nota."} Las noches quedarán libres.`,
          }} successMessage="Bloqueo eliminado" />}
      </li>;
      })}</ul>}
    </CardContent></Card>
  </div>;
}
