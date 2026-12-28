"use client";

import Link from "next/link";
import { formatPrice } from "@/lib/domain/rates-management";
import { blockStyle, BOOKING_STATUS_LABEL, BOOKING_CHANNEL_LABEL, shortDateLabel, type CalendarBlock } from "@/lib/domain/calendar";
import { daysBetween } from "@/lib/domain/dates";
import { airbnbReservationUrl, whatsappChatUrl } from "@/lib/domain/stay-details";
import { stayKindDictionary } from "@/dictionaries/stay-kind";
import { icalStayPanel } from "@/lib/domain/ical-stay-panel";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** SD-1136: who, when, how much: what Airbnb shows when you open a reservation. Money only exists for web/manual bookings. */
export function StaySummary({ block }: { block: CalendarBlock }) {
  const style = blockStyle(block);
  const panel = icalStayPanel(block);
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
    <h3 className="break-words text-xl font-semibold">{panel?.title ?? name ?? (block.source === "manual" ? block.reason ? stayKindDictionary.es.reasons[block.reason] : "Bloqueo" : "Sin nombre")}</h3>
    {panel && <div className="space-y-2 text-sm">
      {panel.code && <p>Código de reserva: {panel.code}</p>}
      {panel.phone && <p>Teléfono: {panel.phone}</p>}
      {panel.review && <p className="rounded-lg border p-2">{panel.review}</p>}
      <p className="text-muted-foreground">{panel.note}</p>
    </div>}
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
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">Total</dt><dd className="font-medium">{money(booking.totalCents)}</dd>
      </div>
      {paidKnown && booking.paidCents !== null && <>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Pagado</dt><dd className="font-medium">{money(booking.paidCents)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t pt-1 font-semibold">
          <dt>Saldo</dt><dd>{balance > 0 ? money(balance) : "Pagado completo"}</dd>
        </div>
      </>}
      {!paidKnown && <p className="text-xs text-muted-foreground">No se pudieron leer los pagos; revísalos en la reserva.</p>}
      {booking.quotedTotalCents !== null && booking.quotedTotalCents !== booking.totalCents && <p
        className="pt-1 text-xs text-muted-foreground"
      >Tarifa del sistema: {money(booking.quotedTotalCents)}. Acordaste {money(booking.totalCents)}.</p>}
    </dl>}
    {booking && <Link href={`/app/bookings/${booking.id}`} className={`inline-block ${LINK}`}>Ver reserva completa y pagos</Link>}
  </section>;
}
