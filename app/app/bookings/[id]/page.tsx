import { BOOKING_CHANNEL_LABEL } from "@/lib/domain/calendar";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getBookingDetail, getBookingsContext } from "@/lib/dal/bookings";
import { PAYMENT_STATUS_LABEL, METHOD_LABEL, bookingStateLabel, canCancel, canReview } from "@/lib/domain/bookings";
import { nightsBetween, showDate, showStamp } from "@/lib/domain/booking-format";
import { formatPrice } from "@/lib/domain/rates-management";
import { BookingBadge } from "@/components/dashboard/booking-badge";
import { CancelBooking, ReviewPayment } from "@/components/dashboard/booking-actions";
import { ManualPaymentForm } from "@/components/dashboard/manual-payment-form";
import { remainingBalance } from "../_lib/payment-balance";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StayDetailsCard } from "@/components/dashboard/stay-details-card";
import { readStayDetails, stayMapKey } from "@/lib/dal/stay-details";
import { EMPTY_STAY } from "@/lib/domain/stay-details";
import { getMessageLibrary } from "@/lib/dal/message-templates";
import { inSensitiveWindow, splitSecrets } from "@/lib/domain/message-templates";
import { todayInLima } from "@/lib/domain/dates";

export default async function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = await getBookingsContext();
  if (!ctx) notFound();
  const b = await getBookingDetail(ctx, id);
  if (!b) notFound();

  const state = bookingStateLabel(b.status, b.hasVoucherToReview);
  const nights = nightsBetween(b.checkIn, b.checkOut);
  // The ledger is kept in soles: a payment in another currency needs an exchange rate (ADR 0007).
  const foreign = b.currency === "PEN" ? null : b.currency;
  const balance = remainingBalance(b.totalCents, b.payments);
  // SD-1129: what the owner saved for this stay, or the booking's own data as the starting point (the owner only confirms).
  const saved = await readStayDetails(ctx.supabase, ctx.orgId, { bookingIds: [b.id], externalUids: [] });
  const library = await getMessageLibrary();
  const today = todayInLima();
  const split = splitSecrets(library.house);
  const inWindow = inSensitiveWindow({ checkIn: b.checkIn, checkOut: b.checkOut }, today);
  const stay = saved.get(stayMapKey({ bookingId: b.id })) ?? {
    ...EMPTY_STAY, name: b.guestSnapshot.name ?? b.guest.name, phone: b.guestSnapshot.phone ?? b.guest.phone, party: b.guests,
  };

  return (
    <div className="space-y-4">
      <Link href="/app/bookings" className="text-sm underline">← Volver a las reservas</Link>
      <p>Canal: {BOOKING_CHANNEL_LABEL[b.channel]}{b.channelRef ? ` · ${b.channelRef}` : ""}</p>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>{b.guest.name}</CardTitle>
          <BookingBadge label={state.label} tone={state.tone} />
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            <dt className="text-muted-foreground">Alojamiento</dt><dd>{b.unitName}</dd>
            <dt className="text-muted-foreground">Estadía</dt><dd>{showDate(b.checkIn)} → {showDate(b.checkOut)} ({nights} {nights === 1 ? "noche" : "noches"}) · {b.guests} {b.guests === 1 ? "huésped" : "huéspedes"}</dd>
            <dt className="text-muted-foreground">Total</dt><dd>{formatPrice(b.totalCents, b.currency)}</dd>
            <dt className="text-muted-foreground">Adelanto</dt><dd>{formatPrice(b.depositCents, b.currency)}</dd>
            <dt className="text-muted-foreground">Creada</dt><dd>{showStamp(b.createdAt)}</dd>
            {b.status === "pending_payment" && b.expiresAt && (<><dt className="text-muted-foreground">Retiene fechas hasta</dt><dd>{showStamp(b.expiresAt)}</dd></>)}
            {b.confirmedAt && (<><dt className="text-muted-foreground">Confirmada</dt><dd>{showStamp(b.confirmedAt)}</dd></>)}
            {b.cancelledAt && (<><dt className="text-muted-foreground">Cancelada</dt><dd>{showStamp(b.cancelledAt)}{b.cancelReason ? <> · <bdi>{b.cancelReason}</bdi></> : null}</dd></>)}
          </dl>
          <div>
            <h3 className="font-medium">Huésped</h3>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
              <dt className="text-muted-foreground">Correo</dt><dd>{b.guest.email || "—"}</dd>
              <dt className="text-muted-foreground">Celular</dt><dd>{b.guest.phone ?? "—"}</dd>
            </dl>
          </div>
          {(b.guestSnapshot.name !== null || b.guestSnapshot.phone !== null) && (
            <div>
              <h3 className="font-medium">Datos escritos por el huésped al reservar</h3>
              {b.guestSnapshot.differs && <p className="mt-1 font-medium text-amber-700 dark:text-amber-400">No coincide con la ficha del huésped</p>}
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
                <dt className="text-muted-foreground">Nombre</dt><dd><bdi>{b.guestSnapshot.name ?? "—"}</bdi></dd>
                <dt className="text-muted-foreground">Teléfono</dt><dd><bdi>{b.guestSnapshot.phone ?? "—"}</bdi></dd>
              </dl>
            </div>
          )}
        </CardContent>
      </Card>
      <StayDetailsCard key={b.id} stayKey={{ kind: "booking", bookingId: b.id }} initial={stay} messages={{ templates: library.templates, house: inWindow ? library.house : split.publicHouse, unit: b.unitName, checkIn: b.checkIn, checkOut: b.checkOut, today, secretsConfigured: split.configured }} />

      <Card>
        <CardHeader><CardTitle>Pagos</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm font-medium">Falta por cobrar: {formatPrice(balance, b.currency)}</p>
          {b.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">El huésped aún no registró ningún pago.</p>
          ) : (
            <ul className="space-y-4">
              {b.payments.map((p) => (
                <li key={p.id} className="text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{formatPrice(p.amountCents, p.currency)} · {METHOD_LABEL[p.method] ?? p.method}</span>
                    <span>{PAYMENT_STATUS_LABEL[p.status]}</span>
                  </div>
                  <p className="text-muted-foreground">
                    Registrado {showStamp(p.createdAt)}{p.reference ? <> · Operación: <bdi>{p.reference}</bdi></> : null}{p.reviewedAt ? ` · Revisado ${showStamp(p.reviewedAt)}` : ""}
                  </p>
                  {p.rejectReason && <p className="text-muted-foreground">Motivo del rechazo: <bdi>{p.rejectReason}</bdi></p>}
                  {p.hasVoucher && (
                    <p className="mt-1 flex gap-4">
                      <a className="underline" href={`/app/bookings/${b.id}/voucher/${p.id}`} target="_blank" rel="noopener noreferrer">
                        Ver comprobante<span className="sr-only"> (se abre en una pestaña nueva)</span>
                      </a>
                      <a className="underline" href={`/app/bookings/${b.id}/voucher/${p.id}?descargar=1`}>Descargar<span className="sr-only"> el comprobante de {formatPrice(p.amountCents, p.currency)}</span></a>
                    </p>
                  )}
                  {canReview(b.status, p.status) && (ctx.isOwner
                    ? <ReviewPayment bookingId={b.id} paymentId={p.id} amountLabel={formatPrice(p.amountCents, p.currency)} foreignCurrency={foreign} />
                    : <p className="text-sm text-muted-foreground">Solo el dueño puede aprobar o rechazar este comprobante.</p>)}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {ctx.isOwner && (b.status === "pending_payment" || b.status === "confirmed") && (
        <Card>
          <CardHeader><CardTitle>Registrar pago</CardTitle></CardHeader>
          <CardContent>
            {balance > 0 ? (
              <ManualPaymentForm key={`${b.id}:${b.payments.filter((p) => p.status === "approved").map((p) => p.id).sort().join(",")}`} bookingId={b.id} currency={b.currency} />
            ) : <p className="text-sm text-muted-foreground">La reserva ya está pagada por completo.</p>}
          </CardContent>
        </Card>
      )}

      {canCancel(b.status) && ctx.isOwner && <CancelBooking bookingId={b.id} confirmed={b.status === "confirmed"} />}
    </div>
  );
}
