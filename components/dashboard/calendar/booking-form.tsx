"use client";
import { showCalendarError } from "./feedback";
import { useEffect, useRef, useId, useState, useTransition } from "react";
import { createCalendarBookingAction, convertBlockToBookingAction, type CalendarBookingState } from "@/app/app/calendar/actions";
import { conversionCheckIn, createCalendarBookingSchema } from "@/lib/domain/calendar-booking";
import { invalidBookingControl, revealBookingErrors } from "@/lib/booking-error-focus";
import { bookingFieldErrors } from "@/lib/domain/booking-validation";
import { formatPrice } from "@/lib/domain/rates-management";
import { MANUAL_METHODS } from "@/lib/domain/manual-booking";
import { METHOD_LABEL } from "@/lib/domain/bookings";
import { BOOKING_CHANNEL_LABEL } from "@/lib/domain/calendar";
import { BookingErrorSummary } from "@/components/dashboard/booking-error-summary";
import { Button } from "@/components/ui/button";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// Native maxLength counts UTF-16 units; shared schemas enforce Unicode code-point limits on free text.
const FIELD = `h-11 w-full rounded-md border bg-background px-3 aria-invalid:border-destructive ${FOCUS}`;

/**
 * SD-1137: register a booking for the selected dates. Everything but the party size is optional. The system prices the stay on the
 * server; the total field only carries a price the owner AGREED (ADR 0020). `suggested` is a display-only sum of the nightly prices.
 * Submitted with onSubmit (not `action=`) so a rejected save keeps everything the owner typed.
 */
export function BookingForm({ unitId, start, end, currency, suggested, onBack, onSaved, replaceBlockId, initialNote }: {
  replaceBlockId?: string; initialNote?: string | null;
  unitId: string; start: string; end: string; currency: "PEN" | "USD"; suggested: number | null;
  onBack: () => void; onSaved: (message: string) => void;
}) {
  const id = useId();
  const [channel, setChannel] = useState("direct");
  const [bookingId] = useState(() => crypto.randomUUID());
  const [paymentId] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<CalendarBookingState | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const [initialCheckIn] = useState(() => replaceBlockId ? conversionCheckIn(start, end) : start);
  const errors = state && !state.ok ? state.fieldErrors ?? {} : {};
  useEffect(() => {
    if (!pending && state && !state.ok) revealBookingErrors(invalidBookingControl(form.current), summary.current);
  }, [state, pending]);
  const renderedFields = ["checkIn", "checkOut", "channel", "guests", "name", "phone", "email", "agreedTotal", "paid", "method", "reference", "note", "remindOn",
    ...(channel !== "direct" ? ["channelRef"] : []), ...(currency === "USD" ? ["fxRate"] : [])];
  const fieldProps = (name: string, help?: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": [help, errors[name] ? `${id}-${name}-error` : undefined].filter(Boolean).join(" ") || undefined,
  });
  const fieldErrors = (name: string) => errors[name] ?
    <p id={`${id}-${name}-error`} role="alert" className="text-xs text-destructive">{errors[name]}</p> : null;
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const checked = createCalendarBookingSchema({ currency, block: replaceBlockId ? { start, end, unitId } : undefined }).safeParse(Object.fromEntries(data));
    if (!checked.success) {
      setState({ ok: false, error: "Revisa los datos marcados.", fieldErrors: bookingFieldErrors(checked.error) });
      return;
    }
    startTransition(async () => {
      try {
        const result = await (replaceBlockId ? convertBlockToBookingAction : createCalendarBookingAction)(null, data);
        setState(result);
        if (result.ok) onSaved(result.message);
      } catch {
        showCalendarError("No se pudo registrar la reserva. Inténtalo de nuevo.");
        setState({ ok: false, error: "No se pudo registrar la reserva. Inténtalo de nuevo." });
      }
    });
  }
  return <form ref={form} noValidate onSubmit={submit} className="mt-5 space-y-4" aria-busy={pending}>
    <input type="hidden" name="unitId" value={unitId} />
    <>
      {replaceBlockId && <input type="hidden" name="replaceBlockId" value={replaceBlockId} />}
      <label className="block text-sm">Llegada
        <input name="checkIn" {...fieldProps("checkIn")} type="date" readOnly={!replaceBlockId} min={replaceBlockId ? start : undefined} max={replaceBlockId ? end : undefined} defaultValue={initialCheckIn} required disabled={pending} className={FIELD} />
      </label>
      {fieldErrors("checkIn")}
      <label className="block text-sm">Salida
        <input name="checkOut" {...fieldProps("checkOut")} type="date" readOnly={!replaceBlockId} min={replaceBlockId ? start : undefined} max={replaceBlockId ? end : undefined} defaultValue={end} required disabled={pending} className={FIELD} />
      </label>
      {replaceBlockId && <p className="text-sm text-muted-foreground">Las noches que no uses quedarán libres.</p>}
      {replaceBlockId && initialCheckIn !== start && <p className="text-sm text-muted-foreground">
        La llegada se precargó desde ayer para convertir las noches restantes. Puedes cambiarla dentro del bloqueo.
      </p>}
      {fieldErrors("checkOut")}
    </>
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
            <input type="radio" name="channel" {...fieldProps("channel")} value={value} checked={channel === value}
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
        <input id={`${id}-channel-ref`} name="channelRef" {...fieldProps("channelRef")} maxLength={40} className={FIELD} autoComplete="off" />
        {fieldErrors("channelRef")}
      </div>}

      <div className="space-y-2">
        <label htmlFor={`${id}-guests`} className="block text-sm font-medium">Huéspedes</label>
        <input id={`${id}-guests`} name="guests" {...fieldProps("guests")} type="number" inputMode="numeric" min={1} max={50}
          defaultValue={2} required className={FIELD} />
        {fieldErrors("guests")}
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-name`} className="block text-sm font-medium">Nombre (opcional)</label>
        <input id={`${id}-name`} name="name" {...fieldProps("name")} autoComplete="off" className={FIELD} />
        {fieldErrors("name")}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor={`${id}-phone`} className="block text-sm font-medium">Teléfono (opcional)</label>
          <input id={`${id}-phone`} name="phone" {...fieldProps("phone")} type="tel" inputMode="tel" autoComplete="off" maxLength={30} className={FIELD} />
          {fieldErrors("phone")}
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-email`} className="block text-sm font-medium">Correo (opcional)</label>
          <input id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="off"
            className={FIELD} {...fieldProps("email", `${id}-email-help`)} />
          <p id={`${id}-email-help`} className="text-xs text-muted-foreground">Sin correo no se envían avisos al huésped.</p>
          {fieldErrors("email")}
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-total`} className="block text-sm font-medium">Precio total acordado ({currency}, opcional)</label>
        <input id={`${id}-total`} name="agreedTotal" inputMode="decimal" maxLength={10}
          placeholder={suggested !== null ? (suggested / 100).toFixed(2) : "0.00"} className={FIELD}
          {...fieldProps("agreedTotal", `${id}-total-help`)} />
        <p id={`${id}-total-help`} className="text-xs text-muted-foreground">
          {suggested !== null ? `Precio de las noches según tus tarifas: ${formatPrice(suggested, currency)} (sin cargos extra).`
            : "Si faltan tarifas, escribe el precio acordado para registrar la reserva."}
          {" "}Déjalo vacío para que el sistema calcule el total con los cargos extra o escribe el precio total que acordaron con el huésped.
        </p>
        {fieldErrors("agreedTotal")}
      </div>
      <div className="space-y-3 rounded-lg border p-3">
        <p className="text-sm font-medium">¿Ya pagó algo? (opcional)</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor={`${id}-paid`} className="block text-sm font-medium">Monto ({currency})</label>
            <input id={`${id}-paid`} name="paid" {...fieldProps("paid")} inputMode="decimal" maxLength={10} placeholder="0.00" className={FIELD} />
            {fieldErrors("paid")}
          </div>
          <div className="space-y-2">
            <label htmlFor={`${id}-method`} className="block text-sm font-medium">Cómo pagó</label>
            <select id={`${id}-method`} name="method" {...fieldProps("method")} defaultValue="" className={FIELD}>
              <option value="">—</option>
              {MANUAL_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </select>
            {fieldErrors("method")}
          </div>
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-ref`} className="block text-sm font-medium">Referencia (opcional)</label>
          <input id={`${id}-ref`} name="reference" {...fieldProps("reference")} className={FIELD} />
          {fieldErrors("reference")}
        </div>
        {currency === "USD" && <div className="space-y-2">
          <label htmlFor={`${id}-fx`} className="block text-sm font-medium">Tipo de cambio (S/ por 1 USD, opcional)</label>
          <input id={`${id}-fx`} name="fxRate" {...fieldProps("fxRate")} inputMode="decimal" maxLength={8} className={FIELD} />
          <p className="text-xs text-muted-foreground">
            Si lo dejas vacío se usa el último que registraste; en tu primer cobro en dólares es obligatorio.
          </p>
          {fieldErrors("fxRate")}
        </div>}
        <p className="text-xs text-muted-foreground">El pago queda registrado como ingreso en Finanzas.</p>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-note`} className="block text-sm font-medium">Nota (opcional)</label>
        <textarea id={`${id}-note`} name="note" {...fieldProps("note")} defaultValue={initialNote ?? ""} rows={3}
          className={`w-full rounded-md border p-3 aria-invalid:border-destructive ${FOCUS}`} />
        {fieldErrors("note")}
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-remind`} className="block text-sm font-medium">Recordarme el día (opcional)</label>
        <input id={`${id}-remind`} name="remindOn" {...fieldProps("remindOn")} type="date" className={FIELD} />
        {fieldErrors("remindOn")}
      </div>
    </fieldset>
    <BookingErrorSummary errors={errors} renderedFields={renderedFields} form={form} summaryRef={summary} />
    {state && !state.ok && (!Object.keys(errors).length || state.error !== "Revisa los datos marcados.") && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending} className="min-h-11 w-full">{pending ? "Guardando…" : "Registrar reserva"}</Button>
    <Button type="button" variant="ghost" disabled={pending} className="min-h-11 w-full" onClick={onBack}>Volver al calendario</Button>
  </form>;
}
