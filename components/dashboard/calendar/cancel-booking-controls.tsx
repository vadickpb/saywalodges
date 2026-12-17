"use client";
import { showCalendarError } from "./feedback";

import { useId, useState, useTransition } from "react";
import { cancelBookingFromCalendarAction } from "@/app/app/calendar/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CalendarBooking } from "@/lib/domain/calendar";
import { formatPrice } from "@/lib/domain/rates-management";

export function CancelBookingControls({ booking, originName, onSaved }: {
  booking: CalendarBooking; originName?: string; onSaved: (message: string) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const warning = booking.paidCents !== null && booking.paidCents > 0
    ? `Esta reserva tiene pagos registrados (${formatPrice(booking.paidCents, booking.currency)}). `
      + "Cancelar libera las fechas pero no devuelve dinero; el ingreso queda en Finanzas."
    : booking.paidCents === null ? "No se pudieron leer los pagos. Cancelar no devuelve dinero; revisa los pagos en la reserva."
      : "Cancelar libera las fechas de la reserva y de las unidades relacionadas.";
  function cancel() {
    startTransition(async () => {
      try {
        const data = new FormData();
        data.set("bookingId", booking.id); data.set("reason", reason);
        const result = await cancelBookingFromCalendarAction(data);
        if (result.ok) onSaved("Reserva cancelada. Las fechas quedaron libres."); else setError(result.error);
      } catch {
        showCalendarError("No se pudo cancelar la reserva. Inténtalo de nuevo.");
        setError("No se pudo cancelar la reserva. Inténtalo de nuevo.");
      }
    });
  }
  return <div className="space-y-3">
    <p className="text-sm">{warning}</p>
    <label htmlFor={id} className="block text-sm font-medium">Motivo de cancelación (opcional)</label>
    <input id={id} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} disabled={pending}
      className="h-11 w-full rounded-md border px-3" />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button variant="destructive" className="min-h-11 w-full whitespace-normal" disabled={pending}
      onClick={() => setConfirm(true)}>{originName ? `Cancelar reserva en ${originName}` : "Cancelar reserva"}</Button>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="¿Cancelar reserva?" description={warning}
      confirmLabel="Cancelar reserva" cancelLabel="Volver" destructive onConfirm={cancel} />
  </div>;
}
