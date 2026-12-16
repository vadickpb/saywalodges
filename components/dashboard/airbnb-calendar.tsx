"use client";
import { BOOKING_CHANNEL_LABEL } from "@/lib/domain/calendar";

import { formatPrice } from "@/lib/domain/rates-management";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { clearPriceRangeAction, createCalendarBookingAction, createManualBlockAction, deleteManualBlockAction, setPriceRangeAction, type CalendarBookingState } from "@/app/app/calendar/actions";
import { MANUAL_METHODS } from "@/lib/domain/manual-booking";
import { MAX_CALENDAR_BOOKING_NIGHTS } from "@/lib/domain/calendar-booking";
import { METHOD_LABEL } from "@/lib/domain/bookings";
import type { FormState } from "@/app/app/site/_lib/form-state";
import { BOOKING_STATUS_LABEL, calendarMonth, compactPrice, blockStyle, monthLabel, monthWeeks, rangeTotal, shortDateLabel, visibleMonths, weekBars, type CalendarBlock } from "@/lib/domain/calendar";
import { calendarKeyboardDate, selectCalendarDate, type CalendarSelection } from "@/lib/domain/calendar-selection";
import { rangeContains } from "@/lib/domain/availability";
import { daysBetween, monthOf } from "@/lib/domain/dates";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StayDetailsCard } from "@/components/dashboard/stay-details-card";
import { airbnbReservationUrl, firstName, whatsappChatUrl } from "@/lib/domain/stay-details";
import type { HouseInfo, Template } from "@/lib/domain/message-templates";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const INVALID_END = "Elige una salida posterior, sin noches ocupadas y de hasta 366 noches.";

export function AirbnbCalendar({ month, unit, blocks, prices = {}, currency = "PEN", library = null, today = "", secrets = null, canRegister = false }: {
  /** First visible month. SD-1135: the calendar shows it and the next one, and `blocks`/`prices` cover both. */
  month: string; unit: { id: string; name: string; active: boolean }; blocks: CalendarBlock[];
  prices?: Record<string, number | null>; currency?: "PEN" | "USD";
  /** SD-1130: the message library, so a stay can show its messages ready to send. Null hides that section. */
  library?: { templates: Template[]; house: HouseInfo } | null; today?: string;
  /** Wi-Fi password and door code, sent ONLY for the blocks inside their window; `configured` says whether they exist at all. */
  secrets?: { byBlock: Record<string, Pick<HouseInfo, "wifiPassword" | "doorCode">>; configured: { wifi_clave: boolean; codigo_puerta: boolean } } | null;
  /** SD-1137: only the owner can register a booking from the calendar (the database enforces it too). */
  canRegister?: boolean;
}) {
  const router = useRouter();
  const [navigating, navigate] = useTransition();
  // SD-1135: the selection survives month navigation, so a stay can start in one month and end in the next.
  const [selection, setSelection] = useState<CalendarSelection>(null);
  const [detail, setDetail] = useState<CalendarBlock | null>(null);
  const [rangeAction, setRangeAction] = useState<RangeTab | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [focused, setFocused] = useState<string | null>(null);
  const [preview, setPreview] = useState<CalendarSelection>(null);
  const grid = useRef<HTMLDivElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const requestedFocus = useRef<string | null>(null);
  const drag = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const helpId = useId();
  const months = visibleMonths(month).map((m) => ({ month: m, ...calendarMonth(m), weeks: monthWeeks(m) }));
  const first = months[0];
  const visibleDates = months.flatMap((m) => m.dates);
  const tabDate = focused && visibleDates.includes(focused) ? focused : first.start;
  const todayMonth = today ? monthOf(today) : null;

  useEffect(() => {
    const target = requestedFocus.current;
    if (target && months.some((m) => m.month === monthOf(target))) {
      grid.current?.querySelector<HTMLButtonElement>(`[data-date="${target}"]`)?.focus();
      requestedFocus.current = null;
    }
  });

  // Focus the title when the panel opens, not on every tab change (that would pull the keyboard out of the tab list).
  useEffect(() => {
    if (open) dialogTitle.current?.focus();
  }, [open]);

  /** Returns whether a navigation actually started. */
  function changeMonth(target: string | null): boolean {
    if (!target || navigating) return false;
    // The selection is kept on purpose (SD-1135); only an in-progress drag is dropped.
    setPreview(null);
    drag.current = null;
    navigate(() => router.push(`/app/calendar?${new URLSearchParams({ month: target, unit: unit.id })}`, { scroll: false }));
    return true;
  }

  function choose(next: CalendarSelection, rejected: boolean) {
    setSelection(next);
    setMessage(rejected ? INVALID_END : "");
  }

  function activate(date: string, button: HTMLButtonElement) {
    returnFocus.current = button;
    const next = selectCalendarDate(selection, date, blocks);
    if (next?.end && next !== selection) return choose(next, false);
    const block = blocks.find((item) => rangeContains(item, date));
    if (block) {
      setDetail(block);
      setSelection(null);
      setRangeAction(null);
      setMessage("");
      setOpen(true);
    } else choose(next, next === selection);
  }

  function openAction(action: RangeTab) {
    setDetail(null);
    setRangeAction(action);
    setOpen(true);
  }

  /** Closing the panel keeps the selected dates, so the owner can pick another action. */
  function closeDialog() {
    setOpen(false);
    setDetail(null);
    setRangeAction(null);
    setPreview(null);
  }

  function finish(text: string) {
    closeDialog();
    setSelection(null);
    setMessage(text);
  }

  function cancelSelection() {
    setSelection(null);
    setPreview(null);
    setMessage("Selección cancelada.");
  }

  const highlighted = preview ?? selection;
  const nights = selection?.end ? daysBetween(selection.start, selection.end) : 0;
  const total = selection?.end ? rangeTotal(prices, selection.start, selection.end) : null;
  // Occupied nights are only known for the visible months; outside them the server decides when saving.
  const unverified = !!selection?.end && (selection.start < first.start || selection.end > months[months.length - 1].dates.at(-1)!);
  const status = selection
    ? selection.end
      ? `${shortDateLabel(selection.start)} → ${shortDateLabel(selection.end)} · ${nights} ${nights === 1 ? "noche" : "noches"}`
      : `Llegada: ${shortDateLabel(selection.start)}. Ahora toca la salida${message ? `. ${message}` : ", puedes pasar al mes siguiente."}`
    : message || "Selecciona las fechas para bloquear noches o cambiar el precio.";
  return <section aria-label={`Calendario de ${unit.name}`} className="min-w-0 space-y-4">
    <h3 className="font-semibold">{unit.name}{unit.active ? "" : " (inactiva)"}</h3>
    <nav aria-label="Navegación mensual" className="flex items-center justify-between gap-2">
      <Button variant="outline" className="min-h-11 min-w-11" disabled={!first.previous || navigating} aria-label="Mes anterior" onClick={() => changeMonth(first.previous)}>←</Button>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <h2 className="font-semibold capitalize" aria-live="polite">{months.map((m) => monthLabel(m.month)).join(" – ")}</h2>
        {todayMonth && !months.some((m) => m.month === todayMonth) && <Button variant="ghost" className="min-h-11" disabled={navigating} onClick={() => changeMonth(todayMonth)}>Hoy</Button>}
      </div>
      <Button variant="outline" className="min-h-11 min-w-11" disabled={!first.next || navigating} aria-label="Mes siguiente" onClick={() => changeMonth(first.next)}>→</Button>
    </nav>
    <p id={helpId} className="text-sm text-muted-foreground">Toca la llegada y luego la salida, aunque sea en otro mes; en escritorio también puedes arrastrar. Usa las flechas para moverte, Enter para elegir y Esc para cancelar. Toca una noche ocupada para ver detalle. La salida queda libre.</p>
    <div ref={grid} aria-busy={navigating} className="grid touch-pan-y select-none gap-6 lg:grid-cols-2"
      onTouchStart={(event) => { const point = event.touches[0]; touch.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null; }}
      onTouchMove={(event) => { if (event.touches.length !== 1) touch.current = null; }}
      onTouchEnd={(event) => {
        const origin = touch.current;
        touch.current = null;
        const point = event.changedTouches[0];
        if (!origin || !point) return;
        const dx = point.clientX - origin.x;
        const dy = point.clientY - origin.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) changeMonth(dx < 0 ? first.next : first.previous);
      }}
      onTouchCancel={() => { touch.current = null; }}
      onPointerLeave={() => { drag.current = null; setPreview(null); }}
      onPointerCancel={() => { drag.current = null; setPreview(null); }}
      onKeyDown={(event) => { if (event.key === "Escape") cancelSelection(); }}>
      {months.map((m) => <div key={m.month} className="min-w-0 overflow-x-auto pb-1">
        <h4 className="mb-2 text-center text-sm font-semibold capitalize">{monthLabel(m.month)}</h4>
        <div role="group" aria-label={`Días de ${monthLabel(m.month)}`} aria-describedby={helpId} className="min-w-[308px] overflow-hidden rounded-2xl border">
          <div className="grid grid-cols-7 border-b bg-muted/40" aria-hidden="true">{WEEKDAYS.map((day) => <span key={day} className="py-2 text-center text-xs font-medium text-muted-foreground">{day}</span>)}</div>
          {m.weeks.map((week, weekIndex) => <div key={weekIndex} className="relative grid grid-cols-7">
          {week.map((date, col) => {
            if (!date) return <span key={`pad-${weekIndex}-${col}`} aria-hidden="true" className={`min-h-24 bg-muted/30 sm:min-h-28 ${weekIndex === m.weeks.length - 1 ? "" : "border-b"} ${col === 6 ? "" : "border-r"}`} />;
            const block = blocks.find((item) => rangeContains(item, date));
            const source = block ? blockStyle(block) : null;
            const selected = !!highlighted && (date === highlighted.start || (highlighted.end !== null && date > highlighted.start && date <= highlighted.end));
            const departure = highlighted?.end === date;
            const guest = block ? firstName(block.stay?.name ?? null) : null; // SD-1129: who is staying, at a glance
            return <button key={date} type="button" data-date={date} tabIndex={date === tabDate ? 0 : -1}
              aria-pressed={selected}
              aria-label={`${date}: ${source ? `${source.label}${guest ? `, ${guest}` : ""}. Ver detalle` : typeof prices[date] === "number" ? `Libre, ${formatPrice(prices[date], currency)} por noche` : "Libre"}${departure ? ". Salida libre del rango seleccionado" : ""}`}
              className={`relative flex min-h-24 min-w-11 flex-col items-stretch p-1.5 text-left text-sm sm:min-h-28 ${weekIndex === m.weeks.length - 1 ? "" : "border-b"} ${col === 6 ? "" : "border-r"} ${FOCUS} ${selected ? "bg-foreground/10" : "bg-background hover:bg-muted/40"} ${selected && (date === highlighted?.start || departure) ? "z-10 ring-2 ring-foreground ring-inset" : ""}`}
              onFocus={() => setFocused(date)}
              onKeyDown={(event) => {
                const target = calendarKeyboardDate(date, event.key);
                if (!target) return;
                event.preventDefault();
                setFocused(target);
                const targetMonth = monthOf(target);
                if (months.some((v) => v.month === targetMonth)) grid.current?.querySelector<HTMLButtonElement>(`[data-date="${target}"]`)?.focus();
                else if (changeMonth(target > date ? first.next : targetMonth)) requestedFocus.current = target;
              }}
              onPointerDown={(event) => {
                suppressClick.current = false;
                if (event.pointerType === "mouse" && event.button === 0 && !block) drag.current = date;
              }}
              onPointerEnter={(event) => {
                if (event.pointerType !== "mouse" || !drag.current || event.buttons !== 1) return;
                setPreview(selectCalendarDate({ start: drag.current, end: null }, date, blocks));
              }}
              onPointerUp={(event) => {
                const anchor = drag.current;
                drag.current = null;
                setPreview(null);
                if (!anchor || anchor === date || event.pointerType !== "mouse") return;
                suppressClick.current = true;
                returnFocus.current = event.currentTarget;
                const next = selectCalendarDate({ start: anchor, end: null }, date, blocks);
                choose(next, !next?.end);
              }}
              onClick={(event) => { if (suppressClick.current && event.detail > 0) { suppressClick.current = false; return; } suppressClick.current = false; activate(date, event.currentTarget); }}>
              <time dateTime={date} aria-hidden="true" className={`inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold ${date === today ? "bg-foreground text-background" : today && date < today ? "text-muted-foreground opacity-50" : ""}`}>{Number(date.slice(-2))}</time>
              <span data-slot="nightly-price" className="mt-auto h-4 w-full truncate text-center text-[11px] text-muted-foreground" aria-hidden="true">{!block && typeof prices[date] === "number" ? compactPrice(prices[date], currency) : ""}</span>
            </button>;
          })}
          {weekBars(blocks, week).map((bar) => {
            const style = blockStyle(bar.block);
            const label = firstName(bar.block.stay?.name ?? null) ?? (bar.block.source === "manual" ? "Bloqueado" : style.label);
            return <span key={`${bar.block.id}-${weekIndex}`} aria-hidden="true" title={`${label} · ${bar.block.start} → ${bar.block.end}`}
              style={{ left: `${(bar.left / 7) * 100}%`, width: `${((bar.right - bar.left) / 7) * 100}%` }}
              className={`pointer-events-none absolute bottom-6 z-20 flex h-7 items-center truncate px-2.5 text-xs font-semibold shadow-sm ${style.bar} ${bar.opensHere ? "rounded-l-full" : ""} ${bar.closesHere ? "rounded-r-full" : ""}`}><span className="truncate">{label}</span></span>;
          })}
          </div>)}
        </div>
      </div>)}
    </div>
    {/* One persistent live region, so screen readers announce every change of the selection. */}
    <p role="status" className={selection ? "sr-only" : "text-sm"}>{status}</p>
    {selection && <div role="region" aria-label="Fechas seleccionadas" className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-3 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between md:bottom-4">
      <div aria-hidden="true" className="min-w-0 text-sm">
        {selection.end ? <>
          <p className="font-semibold">{shortDateLabel(selection.start)} → {shortDateLabel(selection.end)} · {nights} {nights === 1 ? "noche" : "noches"}</p>
          <p className="text-muted-foreground">{total !== null ? `${formatPrice(total, currency)} según tus tarifas · ` : ""}salida libre</p>
          {canRegister && nights > MAX_CALENDAR_BOOKING_NIGHTS && <p className="text-muted-foreground">Para registrar una reserva elige hasta {MAX_CALENDAR_BOOKING_NIGHTS} noches; puedes bloquear más.</p>}
          {unverified && <p className="text-muted-foreground">Parte del rango está fuera de los meses visibles: la disponibilidad se confirma al guardar.</p>}
        </> : <p><span className="font-semibold">Llegada: {shortDateLabel(selection.start)}.</span> Ahora toca la salida{message ? `. ${message}` : ", puedes pasar al mes siguiente."}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {selection.end && <>
          {canRegister && nights <= MAX_CALENDAR_BOOKING_NIGHTS && <Button className="min-h-11" onClick={() => openAction("booking")}>Registrar reserva</Button>}
          <Button variant={canRegister ? "outline" : "default"} className="min-h-11" onClick={() => openAction("block")}>Bloquear fechas</Button>
          <Button variant="outline" className="min-h-11" onClick={() => openAction("price")}>Cambiar precio</Button>
        </>}
        <Button variant="ghost" className="min-h-11" onClick={cancelSelection}>Cancelar</Button>
      </div>
    </div>}
    <Dialog.Root open={open} onOpenChange={(value) => { if (!value) closeDialog(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus.current?.focus(); }}
          className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-2xl border bg-background p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-dvh sm:w-96 sm:rounded-none sm:p-6">
          <Dialog.Title ref={dialogTitle} tabIndex={-1} className="text-lg font-semibold outline-none">{detail ? "Detalle de la estadía" : selection?.end ? `${shortDateLabel(selection.start)} → ${shortDateLabel(selection.end)}` : "Fechas"}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">{unit.name}{!detail && selection?.end ? ` · ${nights} ${nights === 1 ? "noche" : "noches"} · salida libre` : ""}</Dialog.Description>
          {detail ? <BlockDetail block={detail} unitName={unit.name} library={library} today={today} secrets={secrets} onDeleted={() => finish("Bloqueo eliminado.")} /> : selection?.end ? <>
            <RangeTabs active={rangeAction ?? (canRegister ? "booking" : "block")} canRegister={canRegister && nights <= MAX_CALENDAR_BOOKING_NIGHTS} onChange={setRangeAction} />
            <div role="tabpanel" id={panelId} aria-labelledby={tabId(rangeAction ?? (canRegister ? "booking" : "block"))}>
            {(rangeAction ?? (canRegister ? "booking" : "block")) === "booking" && canRegister ? <BookingForm key={`${selection.start}-${selection.end}`} unitId={unit.id} start={selection.start} end={selection.end} currency={currency} suggested={total} onBack={closeDialog} onSaved={(text) => finish(text)} />
              : rangeAction === "price" ? <PriceRangeForm key={`${selection.start}-${selection.end}`} unitId={unit.id} start={selection.start} end={selection.end} currency={currency} onBack={closeDialog} onSaved={(cleared) => finish(cleared ? "Se restauró la tarifa normal para el rango." : "Precio actualizado.")} />
              : <RangeForm key={`${selection.start}-${selection.end}`} unitId={unit.id} start={selection.start} end={selection.end} onBack={closeDialog} onSaved={() => finish("Bloqueo creado.")} />}
            </div>
          </> : null}
          <Dialog.Close asChild><Button type="button" variant="outline" className="mt-4 min-h-11 w-full">Cerrar</Button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </section>;
}

function RangeForm({ unitId, start, end, onBack, onSaved }: { unitId: string; start: string; end: string; onBack: () => void; onSaved: () => void }) {
  const noteId = useId();
  const [state, action, pending] = useActionState<FormState, FormData>(async (previous, formData) => {
    try {
      const result = await createManualBlockAction(previous, formData);
      if (result.ok) onSaved();
      return result;
    } catch {
      const note = formData.get("note");
      return { ok: false, formError: "No se pudo guardar el bloqueo. Inténtalo de nuevo.", values: { note: typeof note === "string" ? note : "" } };
    }
  }, { ok: false });
  return <form action={action} className="mt-5 space-y-4">
    <input type="hidden" name="unitId" value={unitId} />
    <input type="hidden" name="start" value={start} />
    <input type="hidden" name="end" value={end} />
    <label htmlFor={noteId} className="block text-sm font-medium">Nota (opcional)</label>
    <textarea id={noteId} name="note" defaultValue={state.values?.note} maxLength={500} rows={3} className={`w-full rounded-md border p-3 ${FOCUS}`} />
    {(state.formError || state.errors) && <div role="alert" className="text-sm text-destructive">{state.formError}{Object.values(state.errors ?? {}).flat().map((error, index) => <p key={index}>{error}</p>)}</div>}
    <Button type="submit" disabled={pending} className="min-h-11 w-full">{pending ? "Guardando…" : "Bloquear fechas"}</Button>
    <Button type="button" variant="ghost" disabled={pending} className="min-h-11 w-full" onClick={onBack}>Volver al calendario</Button>
  </form>;
}

function PriceRangeForm({ unitId, start, end, currency, onBack, onSaved }: {
  unitId: string; start: string; end: string; currency: "PEN" | "USD"; onBack: () => void; onSaved: (cleared: boolean) => void;
}) {
  const priceId = useId();
  const minNightsId = useId();
  const clearForm = useRef<HTMLFormElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(async (previous, formData) => {
    try {
      const result = await setPriceRangeAction(previous, formData);
      if (result.ok) onSaved(false);
      return result;
    } catch {
      return { ok: false, formError: "No se pudo cambiar el precio. Inténtalo de nuevo.", values: { price: String(formData.get("price") ?? ""), minNights: String(formData.get("minNights") ?? "") } };
    }
  }, { ok: false });
  const [clearState, clearAction, clearing] = useActionState<FormState, FormData>(async (previous, formData) => {
    try {
      const result = await clearPriceRangeAction(previous, formData);
      if (result.ok) onSaved(true);
      return result;
    } catch {
      return { ok: false, formError: "No se pudo quitar el cambio de precio. Inténtalo de nuevo." };
    }
  }, { ok: false });
  const hiddenFields = <>
    <input type="hidden" name="unitId" value={unitId} />
    <input type="hidden" name="start" value={start} />
    <input type="hidden" name="end" value={end} />
  </>;
  return <div className="mt-5 space-y-5">
    <form action={action} className="space-y-4">
      {hiddenFields}
      <div className="space-y-2">
        <label htmlFor={priceId} className="block text-sm font-medium">Precio por noche ({currency})</label>
        <input id={priceId} name="price" inputMode="decimal" required maxLength={12} defaultValue={state.values?.price} placeholder="0.00" className={`h-11 w-full rounded-md border bg-background px-3 ${FOCUS}`} />
        {state.errors?.price?.map((error) => <p key={error} role="alert" className="text-sm text-destructive">{error}</p>)}
      </div>
      <div className="space-y-2">
        <label htmlFor={minNightsId} className="block text-sm font-medium">Mínimo de noches (opcional)</label>
        <input id={minNightsId} name="minNights" type="number" inputMode="numeric" min={1} max={365} defaultValue={state.values?.minNights} placeholder="Usar el mínimo normal" className={`h-11 w-full rounded-md border bg-background px-3 ${FOCUS}`} />
        <p className="text-xs text-muted-foreground">Si lo dejas vacío, se mantiene el mínimo de la tarifa normal.</p>
        {state.errors?.minNights?.map((error) => <p key={error} role="alert" className="text-sm text-destructive">{error}</p>)}
      </div>
      {(state.formError || state.errors?.end || state.errors?.unitId) && <div role="alert" className="text-sm text-destructive">{state.formError}{[...(state.errors?.end ?? []), ...(state.errors?.unitId ?? [])].map((error) => <p key={error}>{error}</p>)}</div>}
      <Button type="submit" disabled={pending || clearing} className="min-h-11 w-full">{pending ? "Guardando…" : "Guardar cambio de precio"}</Button>
    </form>
    <form ref={clearForm} action={clearAction} className="space-y-2 border-t pt-5">
      {hiddenFields}
      <Button type="button" variant="destructive" disabled={pending || clearing} className="min-h-11 w-full" onClick={() => setConfirmClear(true)}>{clearing ? "Quitando…" : "Quitar cambio de precio"}</Button>
      <p className="text-xs text-muted-foreground">Estas fechas volverán a usar su tarifa normal o de temporada.</p>
      {(clearState.formError || clearState.errors) && <div role="alert" className="text-sm text-destructive">{clearState.formError}{Object.values(clearState.errors ?? {}).flat().map((error, index) => <p key={index}>{error}</p>)}</div>}
    </form>
    <ConfirmDialog open={confirmClear} onOpenChange={setConfirmClear} title="¿Quitar el cambio de precio?" description={`${start} → ${end}. Estas fechas volverán a usar su tarifa normal o de temporada.`} confirmLabel="Quitar cambio" cancelLabel="Cancelar" destructive onConfirm={() => clearForm.current?.requestSubmit()} />
    <Button type="button" variant="ghost" disabled={pending || clearing} className="min-h-11 w-full" onClick={onBack}>Volver al calendario</Button>
  </div>;
}

function BlockDetail({ block, unitName, library, today, secrets, onDeleted }: {
  block: CalendarBlock; unitName: string; library: { templates: Template[]; house: HouseInfo } | null; today: string;
  secrets: { byBlock: Record<string, Pick<HouseInfo, "wifiPassword" | "doorCode">>; configured: { wifi_clave: boolean; codigo_puerta: boolean } } | null; onDeleted: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return <div className="mt-5 space-y-4">
    <StaySummary block={block} />
    {block.source === "manual" && <p className="whitespace-pre-wrap break-words text-sm">{block.note || "Sin nota."}</p>}
    {block.stayKey && block.stay && <StayDetailsCard key={block.id} stayKey={block.stayKey} initial={block.stay} messages={library && today ? { templates: library.templates, house: { ...library.house, ...(secrets?.byBlock[block.id] ?? {}) }, unit: unitName, checkIn: block.start, checkOut: block.end, today, secretsConfigured: secrets?.configured } : null} />}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {block.derived ? <p className="text-sm text-muted-foreground">Se libera sola al cancelar la reserva que la originó.</p> : block.source === "manual" ? <>
      <Button variant="destructive" className="min-h-11 w-full" disabled={pending} onClick={() => setConfirm(true)}>{pending ? "Eliminando…" : "Eliminar bloqueo"}</Button>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="¿Eliminar bloqueo manual?" description={`${block.start} → ${block.end}. Las noches quedarán libres.`} confirmLabel="Eliminar bloqueo" cancelLabel="Cancelar" destructive onConfirm={() => startTransition(async () => {
        try {
          const data = new FormData();
          data.set("id", block.id);
          const result = await deleteManualBlockAction(data);
          if (result.ok) onDeleted(); else setError(result.error);
        } catch { setError("No se pudo eliminar el bloqueo. Inténtalo de nuevo."); }
      })} />
    </> : <p className="text-sm text-muted-foreground">Solo lectura. Este bloque se gestiona desde su reserva o calendario de origen.</p>}
  </div>;
}

const FIELD = `h-11 w-full rounded-md border bg-background px-3 ${FOCUS}`;

/**
 * SD-1137: register a booking for the selected dates. Everything but the party size is optional. The system prices the stay on the
 * server; the total field only carries a price the owner AGREED (ADR 0020). `suggested` is a display-only sum of the nightly prices.
 * Submitted with onSubmit (not `action=`) so a rejected save keeps everything the owner typed.
 */
function BookingForm({ unitId, start, end, currency, suggested, onBack, onSaved }: {
  unitId: string; start: string; end: string; currency: "PEN" | "USD"; suggested: number | null; onBack: () => void; onSaved: (message: string) => void;
}) {
  const id = useId();
  const [channel, setChannel] = useState("direct");
  const [bookingId] = useState(() => crypto.randomUUID());
  const [paymentId] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<CalendarBookingState | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldErrors = (name: string) => (state && !state.ok ? state.fields?.[name] : undefined)?.map((e) => <p key={e} role="alert" className="text-xs text-destructive">Revisa este dato.</p>);
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await createCalendarBookingAction(null, data);
        setState(result);
        if (result.ok) onSaved(result.message);
      } catch {
        setState({ ok: false, error: "No se pudo registrar la reserva. Inténtalo de nuevo." });
      }
    });
  }
  return <form onSubmit={submit} className="mt-5 space-y-4" aria-busy={pending}>
    <input type="hidden" name="unitId" value={unitId} />
    <input type="hidden" name="checkIn" value={start} />
    <input type="hidden" name="checkOut" value={end} />
    <input type="hidden" name="lang" value="es" />
    <input type="hidden" name="bookingId" value={bookingId} />
    <input type="hidden" name="paymentId" value={paymentId} />
    <fieldset disabled={pending} className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Canal</legend>
        <div className="flex rounded-lg border p-1">
          {Object.entries(BOOKING_CHANNEL_LABEL).map(([value, label]) => <label key={value}
            className={`flex-1 cursor-pointer rounded-md px-2 py-2 text-center text-sm focus-within:ring-2
              ${channel === value ? "bg-muted font-semibold" : ""}`}>
            <input type="radio" name="channel" value={value} checked={channel === value}
              onChange={() => setChannel(value)} className="sr-only" />{label}
          </label>)}
        </div>
        {fieldErrors("channel")}
      </fieldset>
      {channel === "airbnb" && <p className="text-xs text-muted-foreground">
        Si ya conectaste el calendario de Airbnb, esa reserva aparece sola: tócala para completar sus datos.
      </p>}
      {channel !== "direct" && <div className="space-y-2">
        <label htmlFor={`${id}-channel-ref`} className="block text-sm font-medium">Código de reserva (opcional)</label>
        <input id={`${id}-channel-ref`} name="channelRef" maxLength={40} className={FIELD} autoComplete="off" />
        {fieldErrors("channelRef")}
      </div>}

      <div className="space-y-2">
        <label htmlFor={`${id}-guests`} className="block text-sm font-medium">Huéspedes</label>
        <input id={`${id}-guests`} name="guests" type="number" inputMode="numeric" min={1} max={50} defaultValue={2} required className={FIELD} />
        {fieldErrors("guests")}
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-name`} className="block text-sm font-medium">Nombre (opcional)</label>
        <input id={`${id}-name`} name="name" autoComplete="off" maxLength={200} className={FIELD} />
        {fieldErrors("name")}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor={`${id}-phone`} className="block text-sm font-medium">Teléfono (opcional)</label>
          <input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={30} className={FIELD} />
          {fieldErrors("phone")}
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-email`} className="block text-sm font-medium">Correo (opcional)</label>
          <input id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="off" maxLength={254} className={FIELD} />
          {fieldErrors("email")}
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-total`} className="block text-sm font-medium">Precio total acordado ({currency}, opcional)</label>
        <input id={`${id}-total`} name="agreedTotal" inputMode="decimal" maxLength={10} placeholder={suggested !== null ? (suggested / 100).toFixed(2) : "0.00"} className={FIELD} aria-describedby={`${id}-total-help`} />
        <p id={`${id}-total-help`} className="text-xs text-muted-foreground">
          {suggested !== null ? `Con tus tarifas el sistema calcula ${formatPrice(suggested, currency)}.` : "El sistema calculará el precio con tus tarifas."} Déjalo vacío para usar ese precio o escribe el que acordaron con el huésped.
        </p>
        {fieldErrors("agreedTotal")}
      </div>
      <div className="space-y-3 rounded-lg border p-3">
        <p className="text-sm font-medium">¿Ya pagó algo? (opcional)</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor={`${id}-paid`} className="block text-sm font-medium">Monto ({currency})</label>
            <input id={`${id}-paid`} name="paid" inputMode="decimal" maxLength={10} placeholder="0.00" className={FIELD} />
            {fieldErrors("paid")}
          </div>
          <div className="space-y-2">
            <label htmlFor={`${id}-method`} className="block text-sm font-medium">Cómo pagó</label>
            <select id={`${id}-method`} name="method" defaultValue="" className={FIELD}>
              <option value="">—</option>
              {MANUAL_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </select>
            {fieldErrors("method")}
          </div>
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-ref`} className="block text-sm font-medium">Referencia (opcional)</label>
          <input id={`${id}-ref`} name="reference" maxLength={200} className={FIELD} />
        </div>
        {currency === "USD" && <div className="space-y-2">
          <label htmlFor={`${id}-fx`} className="block text-sm font-medium">Tipo de cambio (S/ por 1 USD, opcional)</label>
          <input id={`${id}-fx`} name="fxRate" inputMode="decimal" maxLength={8} className={FIELD} />
          <p className="text-xs text-muted-foreground">Si lo dejas vacío se usa el último que registraste; en tu primer cobro en dólares es obligatorio.</p>
          {fieldErrors("fxRate")}
        </div>}
        <p className="text-xs text-muted-foreground">El pago queda registrado como ingreso en Finanzas.</p>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-note`} className="block text-sm font-medium">Nota (opcional)</label>
        <textarea id={`${id}-note`} name="note" maxLength={500} rows={3} className={`w-full rounded-md border p-3 ${FOCUS}`} />
        {fieldErrors("note")}
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-remind`} className="block text-sm font-medium">Recordarme el día (opcional)</label>
        <input id={`${id}-remind`} name="remindOn" type="date" className={FIELD} />
        {fieldErrors("remindOn")}
      </div>
    </fieldset>
    {state && !state.ok && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending} className="min-h-11 w-full">{pending ? "Guardando…" : "Registrar reserva"}</Button>
    <Button type="button" variant="ghost" disabled={pending} className="min-h-11 w-full" onClick={onBack}>Volver al calendario</Button>
  </form>;
}

type RangeTab = "block" | "price" | "booking";
const tabId = (key: RangeTab) => `range-tab-${key}`;
const panelId = "range-tabpanel";

/** SD-1136: the Airbnb-style tabs of the selection panel (WAI-ARIA tabs: arrows move and select, one tab stop, a labelled panel). */
function RangeTabs({ active, canRegister, onChange }: { active: RangeTab; canRegister: boolean; onChange: (tab: RangeTab) => void }) {
  const tabs: [RangeTab, string][] = [...(canRegister ? [["booking", "Reserva"] as [RangeTab, string]] : []), ["block", "Bloquear"], ["price", "Precio"]];
  function move(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const target = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : delta ? (index + delta + tabs.length) % tabs.length : -1;
    if (target < 0) return;
    event.preventDefault();
    onChange(tabs[target][0]);
    requestAnimationFrame(() => document.getElementById(tabId(tabs[target][0]))?.focus());
  }
  return <div role="tablist" aria-label="Qué quieres hacer con estas fechas" className="mt-4 grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1">
    {tabs.map(([key, label], index) => <button key={key} id={tabId(key)} type="button" role="tab" aria-selected={active === key} aria-controls={panelId} tabIndex={active === key ? 0 : -1}
      onClick={() => onChange(key)} onKeyDown={(event) => move(event, index)}
      className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${FOCUS} ${active === key ? "bg-background shadow-sm" : "text-muted-foreground"}`}>{label}</button>)}
  </div>;
}

/** SD-1136: who, when, how much: what Airbnb shows when you open a reservation. Money only exists for web/manual bookings. */
function StaySummary({ block }: { block: CalendarBlock }) {
  const style = blockStyle(block);
  const booking = block.booking ?? null;
  const name = block.stay?.name ?? null;
  const phone = block.stay?.phone ?? null;
  const email = booking?.email ?? null;
  const party = block.stay?.party ?? null;
  const nights = daysBetween(block.start, block.end);
  const whatsapp = whatsappChatUrl(phone);
  const airbnb = block.source === "booking"
    ? (block.channel === "airbnb" ? airbnbReservationUrl(block.channelRef ?? null) : null)
    : airbnbReservationUrl(block.stay?.refCode ?? null);
  const money = (cents: number) => (booking ? formatPrice(cents, booking.currency) : "");
  const paidKnown = booking !== null && booking.paidCents !== null;
  const balance = booking && booking.paidCents !== null ? Math.max(booking.totalCents - booking.paidCents, 0) : 0;
  const LINK = `rounded-full border px-3 py-1.5 text-sm font-medium ${FOCUS}`;
  return <section aria-label="Resumen de la estadía" className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${style.bar}`}>{style.label}</span>
      {booking && <span className="rounded-full border px-2.5 py-1 text-xs font-medium">{BOOKING_STATUS_LABEL[booking.status]}</span>}
    </div>
    {booking && <p className="text-sm">Canal: {BOOKING_CHANNEL_LABEL[block.channel === "vrbo" ? "other" : block.channel ?? "direct"]}
      {block.channelRef ? ` · ${block.channelRef}` : ""}</p>}
    <h3 className="break-words text-xl font-semibold">{name ?? (block.source === "manual" ? "Bloqueo" : "Sin nombre")}</h3>
    <dl className="grid grid-cols-2 gap-3 rounded-xl border p-3 text-sm">
      <div><dt className="text-muted-foreground">Llegada</dt><dd className="font-medium">{shortDateLabel(block.start)}</dd></div>
      <div><dt className="text-muted-foreground">Salida</dt><dd className="font-medium">{shortDateLabel(block.end)}</dd></div>
      <div><dt className="text-muted-foreground">Noches</dt><dd className="font-medium">{nights}</dd></div>
      {party !== null && <div><dt className="text-muted-foreground">Huéspedes</dt><dd className="font-medium">{party}</dd></div>}
    </dl>
    {(phone || email || airbnb) && <div className="flex flex-wrap gap-2">
      {whatsapp && <a className={LINK} href={whatsapp} target="_blank" rel="noreferrer noopener">WhatsApp</a>}
      {phone && <a className={LINK} href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>Llamar</a>}
      {email && <a className={LINK} href={`mailto:${email}`}>Correo</a>}
      {airbnb && <a className={LINK} href={airbnb} target="_blank" rel="noreferrer noopener">Abrir en Airbnb</a>}
    </div>}
    {booking && <dl className="space-y-1 rounded-xl border p-3 text-sm">
      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total</dt><dd className="font-medium">{money(booking.totalCents)}</dd></div>
      {paidKnown && booking.paidCents !== null && <>
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Pagado</dt><dd className="font-medium">{money(booking.paidCents)}</dd></div>
        <div className="flex justify-between gap-3 border-t pt-1 font-semibold"><dt>Saldo</dt><dd>{balance > 0 ? money(balance) : "Pagado completo"}</dd></div>
      </>}
      {!paidKnown && <p className="text-xs text-muted-foreground">No se pudieron leer los pagos; revísalos en la reserva.</p>}
      {booking.quotedTotalCents !== null && booking.quotedTotalCents !== booking.totalCents && <p className="pt-1 text-xs text-muted-foreground">Tarifa del sistema: {money(booking.quotedTotalCents)}. Acordaste {money(booking.totalCents)}.</p>}
    </dl>}
    {booking && <Link href={`/app/bookings/${booking.id}`} className={`inline-block ${LINK}`}>Ver reserva completa y pagos</Link>}
  </section>;
}
