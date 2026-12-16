"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteManualBlockAction } from "@/app/app/calendar/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StayDetailsCard } from "@/components/dashboard/stay-details-card";
import type { CalendarBlock } from "@/lib/domain/calendar";
import type { HouseInfo, Template } from "@/lib/domain/message-templates";
import { icalStayPanel } from "@/lib/domain/ical-stay-panel";
import { StaySummary } from "./stay-summary";

export function BlockDetail({ block, unitName, library, today, secrets, financeEnabled, onDeleted }: {
  financeEnabled: boolean; block: CalendarBlock; unitName: string;
  library: { templates: Template[]; house: HouseInfo } | null; today: string;
  secrets: {
    byBlock: Record<string, Pick<HouseInfo, "wifiPassword" | "doorCode">>;
    configured: { wifi_clave: boolean; codigo_puerta: boolean };
  } | null;
  onDeleted: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const canRecordIncome = financeEnabled && block.source === "ical"
    && (block.channel === "airbnb" || block.channel === "booking") && today && block.start <= today;
  const messages = library && today ? {
    templates: library.templates, house: { ...library.house, ...(secrets?.byBlock[block.id] ?? {}) },
    unit: unitName, checkIn: block.start, checkOut: block.end, today, secretsConfigured: secrets?.configured,
  } : null;
  function removeBlock() {
    startTransition(async () => {
      try {
        const data = new FormData();
        data.set("id", block.id);
        const result = await deleteManualBlockAction(data);
        if (result.ok) onDeleted(); else setError(result.error);
      } catch { setError("No se pudo eliminar el bloqueo. Inténtalo de nuevo."); }
    });
  }
  return <div className="mt-5 space-y-4">
    <StaySummary block={block} />
    {canRecordIncome && <Link
      href={"/app/finance#ical-rentals"} className="inline-block text-sm underline"
    >Registrar el ingreso en Finanzas</Link>}
    {block.source === "manual" && <p className="whitespace-pre-wrap break-words text-sm">{block.note || "Sin nota."}</p>}
    {block.stayKey && block.stay && <StayDetailsCard
      key={block.id} stayKey={block.stayKey} initial={block.stay} messages={messages}
    />}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {block.derived ? <p className="text-sm text-muted-foreground">
      Se libera sola al eliminar el bloqueo o cancelar la reserva en la unidad de origen.
    </p> : block.source === "manual" ? <>
      <Button variant="destructive" className="min-h-11 w-full" disabled={pending} onClick={() => setConfirm(true)}>
        {pending ? "Eliminando…" : "Eliminar bloqueo"}
      </Button>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="¿Eliminar bloqueo manual?"
        description={`${block.start} → ${block.end}. Las noches quedarán libres.`}
        confirmLabel="Eliminar bloqueo" cancelLabel="Cancelar" destructive onConfirm={removeBlock} />
    </> : <p className="text-sm text-muted-foreground">
      {icalStayPanel(block)?.readOnly ?? "Solo lectura. Este bloque se gestiona desde su reserva o calendario de origen."}
    </p>}
  </div>;
}
