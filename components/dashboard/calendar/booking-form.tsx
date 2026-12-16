"use client";
import { useId, useState, useTransition } from "react";
import { createCalendarBookingAction, convertBlockToBookingAction, type CalendarBookingState } from "@/app/app/calendar/actions";
import { formatPrice } from "@/lib/domain/rates-management";
import { MANUAL_METHODS } from "@/lib/domain/manual-booking";
import { METHOD_LABEL } from "@/lib/domain/bookings";
import { BOOKING_CHANNEL_LABEL } from "@/lib/domain/calendar";
import { Button } from "@/components/ui/button";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const FIELD = `h-11 w-full rounded-md border bg-background px-3 ${FOCUS}`;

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
  const fieldErrors = (name: string) => (state && !state.ok ? state.fields?.[name] : undefined)?.map((e) =>
    <p key={e} role="alert" className="text-xs text-destructive">Revisa este dato.</p>);
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await (replaceBlockId ? convertBlockToBookingAction : createCalendarBookingAction)(null, data);
        setState(result);
        if (result.ok) onSaved(result.message);
      } catch {
        setState({ ok: false, error: "No se pudo registrar la reserva. Inténtalo de nuevo." });
      }
    });
  }
  return <form onSubmit={submit} className="mt-5 space-y-4" aria-busy={pending}>
    <input type="hidden" name="unitId" value={unitId} />
    {replaceBlockId ? <>
      <input type="hidden" name="replaceBlockId" value={replaceBlockId} />
      <label className="block text-sm">Llegada
        <input name="checkIn" type="date" min={start} max={end} defaultValue={start} required disabled={pending} className={FIELD} />
      </label>
      {fieldErrors("checkIn")}
      <label className="block text-sm">Salida
        <input name="checkOut" type="date" min={start} max={end} defaultValue={end} required disabled={pending} className={FIELD} />
      </label>
      <p className="text-sm text-muted-foreground">Las noches que no uses quedarán libres.</p>
      {fieldErrors("checkOut")}
    </> : <>
      <input type="hidden" name="checkIn" value={start} />
      <input type="hidden" name="checkOut" value={end} />
    </>}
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
        <input id={`${id}-guests`} name="guests" type="number" inputMode="numeric" min={1} max={50}
          defaultValue={2} required className={FIELD} />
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
          <input id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="off" maxLength={254}
            className={FIELD} aria-describedby={`${id}-email-help`} />
          <p id={`${id}-email-help`} className="text-xs text-muted-foreground">Sin correo no se envían avisos al huésped.</p>
          {fieldErrors("email")}
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-total`} className="block text-sm font-medium">Precio total acordado ({currency}, opcional)</label>
        <input id={`${id}-total`} name="agreedTotal" inputMode="decimal" maxLength={10}
          placeholder={suggested !== null ? (suggested / 100).toFixed(2) : "0.00"} className={FIELD}
          aria-describedby={`${id}-total-help`} />
        <p id={`${id}-total-help`} className="text-xs text-muted-foreground">
          {suggested !== null ? `Con tus tarifas el sistema calcula ${formatPrice(suggested, currency)}.`
            : "Si faltan tarifas, escribe el precio acordado para registrar la reserva."}
          {" "}Déjalo vacío para usar ese precio o escribe el que acordaron con el huésped.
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
          <p className="text-xs text-muted-foreground">
            Si lo dejas vacío se usa el último que registraste; en tu primer cobro en dólares es obligatorio.
          </p>
          {fieldErrors("fxRate")}
        </div>}
        <p className="text-xs text-muted-foreground">El pago queda registrado como ingreso en Finanzas.</p>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-note`} className="block text-sm font-medium">Nota (opcional)</label>
        <textarea id={`${id}-note`} name="note" defaultValue={initialNote ?? ""} maxLength={500} rows={3}
          className={`w-full rounded-md border p-3 ${FOCUS}`} />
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
