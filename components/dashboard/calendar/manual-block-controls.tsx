"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteManualBlockAction, updateManualBlockNoteAction } from "@/app/app/calendar/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CalendarBlock } from "@/lib/domain/calendar";
import { BlockReasonField } from "@/components/dashboard/block-reason-field";
import { BookingForm } from "./booking-form";
import { showCalendarSuccess, showCalendarError } from "./feedback";

export function ManualBlockControls({ target, originName, currency, canRegister, onDeleted, onSaved }: {
  target: CalendarBlock; originName?: string; currency: "PEN" | "USD"; canRegister: boolean;
  onDeleted: () => void; onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const id = useId();
  const [note, setNote] = useState(target.note ?? "");
  const [reason, setReason] = useState<string>(target.reason ?? "");
  const [editing, setEditing] = useState(!originName);
  const [converting, setConverting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  function mutate(remove: boolean) {
    startTransition(async () => {
      setError(""); setMessage("");
      try {
        const data = new FormData();
        data.set("id", target.id); data.set("note", note);
        // Only a change is sent, so notes keep saving while the migration is pending.
        if (reason !== (target.reason ?? "")) data.set("reason", reason);
        const result = await (remove ? deleteManualBlockAction : updateManualBlockNoteAction)(data);
        if (!result.ok) setError(result.error);
        else if (remove) onDeleted();
        else {
          setMessage("Nota guardada.");
          showCalendarSuccess("Nota guardada.");
          router.refresh();
        }
      } catch {
        showCalendarError("No se pudo completar la operación. Inténtalo de nuevo.");
        setError("No se pudo completar la operación. Inténtalo de nuevo.");
      }
    });
  }
  if (converting) return <div className="space-y-3">
    {originName && <p className="text-sm font-medium">La reserva se creará en {originName}.</p>}
    <BookingForm unitId={target.unitId} start={target.start} end={target.end}
      replaceBlockId={target.id} initialNote={note} currency={currency} suggested={null}
      onBack={() => setConverting(false)} onSaved={onSaved} />
  </div>;
  return <div className="space-y-3">
    {!editing && <p className="whitespace-pre-wrap break-words text-sm">{target.note || "Sin nota."}</p>}
    {originName && <Button variant="outline" className="min-h-11 w-full whitespace-normal" disabled={pending}
      onClick={() => setEditing(true)}>Editar nota del bloqueo en {originName}</Button>}
    {editing && <form onSubmit={(event) => { event.preventDefault(); mutate(false); }} className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">Nota del bloqueo</label>
      <textarea id={id} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3}
        disabled={pending} className="w-full rounded-md border p-3 focus-visible:outline-ring" />
      <BlockReasonField value={reason} onChange={setReason} disabled={pending} />
      <Button type="submit" variant="outline" disabled={pending} className="min-h-11 w-full">Guardar nota</Button>
    </form>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {canRegister && <Button variant="outline" className="min-h-11 w-full" disabled={pending}
      onClick={() => setConverting(true)}>Convertir en reserva</Button>}
    <Button variant="destructive" className="min-h-11 w-full whitespace-normal" disabled={pending}
      onClick={() => setConfirm(true)}>{originName ? `Eliminar el bloqueo en ${originName}` : "Eliminar bloqueo"}</Button>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="¿Eliminar bloqueo manual?"
      description={`${target.start} → ${target.end}. ${originName
        ? `Se liberarán las fechas en ambas unidades y las demás unidades relacionadas con ${originName}.`
        : "Las noches quedarán libres, también en las unidades relacionadas."}`}
      confirmLabel="Eliminar bloqueo" cancelLabel="Volver" destructive onConfirm={() => mutate(true)} />
  </div>;
}
