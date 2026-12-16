"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createCalendarBookingAction } from "@/app/app/calendar/actions";
import { draftFormValues } from "@/lib/domain/assistant/tools";
import type { BookingDraftCard as Draft } from "@/lib/domain/assistant/messages";
import { BOOKING_CHANNEL_LABEL } from "@/lib/domain/calendar";
import { daysBetween } from "@/lib/domain/dates";

const methodLabel = { cash: "Efectivo", yape: "Yape", plin: "Plin", bank_transfer: "Transferencia bancaria" };
export function BookingDraftCard({ card, onEdit }: { card: Draft; onEdit: () => void }) {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [result, setResult] = useState("");
  const v = card.input;
  const calendarHref = `/app/calendar?${new URLSearchParams({ unit: v.unitId, month: v.checkIn.slice(0, 7) })}`;
  function confirm() {
    startTransition(async () => {
      try {
        const form = new FormData();
        for (const [key, value] of Object.entries(draftFormValues(v, card.bookingId, card.paymentId))) {
          form.set(key, value);
        }
        const saved = await createCalendarBookingAction(null, form);
        setResult(saved.ok ? saved.message : saved.error);
        if (saved.ok) {
          setDone(true);
        }
      } catch {
        setResult("No se pudo registrar la reserva. Inténtalo de nuevo en unos minutos.");
      }
    });
  }
  return (
    <section
      className="space-y-2 rounded-lg border bg-background p-3 text-sm"
      aria-label="Borrador de reserva"
    >
      <p className="font-semibold">Borrador · {card.unit}</p>
      <p>
        {v.checkIn} → {v.checkOut} · {daysBetween(v.checkIn, v.checkOut)} noches
      </p>
      <p>
        {v.guests} {v.guests === 1 ? "huésped" : "huéspedes"} · {v.name || "Sin nombre"}
      </p>
      <p>Canal: {BOOKING_CHANNEL_LABEL[v.channel ?? "direct"]}{v.channelRef ? ` · ${v.channelRef.trim().toUpperCase()}` : ""}</p>
      <p>Teléfono: {v.phone || "Sin teléfono"}</p>
      <p>Total: {v.agreedTotal === null ? "precio según tarifas" : `${v.agreedTotal} ${card.currency}`}</p>
      <p>
        Pagado: {v.paid ?? "0"} {card.currency}
        {v.method ? ` · ${methodLabel[v.method]}` : ""}
      </p>
      {v.note && <p className="whitespace-pre-wrap break-words">{v.note}</p>}
      {!done && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={confirm}>
            {pending ? "Guardando…" : "Confirmar y guardar"}
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={calendarHref} onClick={onEdit}>
              Editar en el calendario
            </Link>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setDone(true);
              setResult("Borrador cancelado.");
            }}
          >
            Cancelar
          </Button>
        </div>
      )}
      <p role="status">{result}</p>
    </section>
  );
}
