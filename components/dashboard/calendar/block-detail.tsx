"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { StayDetailsCard } from "@/components/dashboard/stay-details-card";
import { Button } from "@/components/ui/button";
import { exclusiveOccupancyDictionary } from "@/dictionaries/exclusive-occupancy";
import { canBlockOverMirror, type CalendarBlock } from "@/lib/domain/calendar";
import type { HouseInfo, Template } from "@/lib/domain/message-templates";
import { icalStayPanel } from "@/lib/domain/ical-stay-panel";
import { isStay, stayKind } from "@/lib/domain/stay-kind";
import { calendarPanelTarget } from "@/lib/domain/manage-calendar-blocks";
import { ManualBlockControls } from "./manual-block-controls";
import { CancelBookingControls } from "./cancel-booking-controls";
import { StaySummary } from "./stay-summary";
import { showCalendarSuccess, showCalendarError } from "./feedback";

export function BlockDetail({ block, unitName, library, today, secrets, financeEnabled, onDeleted, canRegister, currency, onSaved, exclusive, onBlockOver }: {
  exclusive: boolean; onBlockOver: (block: CalendarBlock) => void;
  canRegister: boolean; currency: "PEN" | "USD"; onSaved: (message: string) => void;
  financeEnabled: boolean; block: CalendarBlock; unitName: string;
  library: { templates: Template[]; house: HouseInfo } | null; today: string;
  secrets: {
    byBlock: Record<string, Pick<HouseInfo, "wifiPassword" | "doorCode">>;
    configured: { wifi_clave: boolean; codigo_puerta: boolean };
  } | null;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const [, refresh] = useTransition();
  const target = calendarPanelTarget(block);
  const originName = block.derived ? block.origin?.unitName : undefined;
  const canRecordIncome = financeEnabled && block.source === "ical" && isStay(stayKind(block))
    && (block.channel === "airbnb" || block.channel === "booking") && today && block.start <= today;
  const messages = library && today ? {
    templates: library.templates, house: { ...library.house, ...(secrets?.byBlock[block.id] ?? {}) },
    unit: unitName, checkIn: block.start, checkOut: block.end, today, secretsConfigured: secrets?.configured,
  } : null;
  return <div className="mt-5 space-y-4">
    {originName && <div className="space-y-2">
      <h3 className="text-xl font-semibold">Ocupada por {originName}</h3>
      <p className="text-sm">Estas fechas están bloqueadas porque {originName} tiene
        {target && !isStay(stayKind(target)) ? " un bloqueo" : " una reserva"}.</p>
      <Link className="text-sm underline" href={`/app/calendar?unit=${target?.unitId}&month=${target?.start.slice(0, 7)}`}>
        Ir al calendario de {originName}
      </Link>
    </div>}
    <StaySummary block={target ?? block} />
    {canRecordIncome && <Link
      href={"/app/finance#ical-rentals"} className="inline-block text-sm underline"
    >Registrar el ingreso en Finanzas</Link>}
    {!block.derived && block.stayKey && block.stay && <StayDetailsCard
      key={block.id} stayKey={block.stayKey} initial={block.stay} messages={messages}
      onSaved={() => {
        showCalendarSuccess("Datos de la estadía guardados.");
        refresh(() => router.refresh());
      }}
      onUnexpectedError={() => showCalendarError("Sin conexión. Se reintentará al volver a editar.")}
    />}
    {target?.source === "manual" && <ManualBlockControls target={target} originName={originName}
      currency={currency} canRegister={canRegister} onDeleted={onDeleted} onSaved={onSaved} />}
    {target?.source === "booking" && target.booking && canRegister && <CancelBookingControls
      booking={target.booking} originName={originName} onSaved={onSaved} />}
    {target?.source === "ical" && <p className="text-sm text-muted-foreground">
      {originName ? `Viene de ${target.channel === "airbnb" ? "Airbnb" : target.channel === "booking" ? "Booking"
        : target.channel === "vrbo" ? "Vrbo" : "iCal"} en ${originName}.` : icalStayPanel(target)?.readOnly}
    </p>}
    {target && canBlockOverMirror(target, exclusive, today) && <div className="space-y-2">
      <p className="text-sm">{exclusiveOccupancyDictionary.es.coverMirrorHint}</p>
      <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => onBlockOver(target)}>{exclusiveOccupancyDictionary.es.coverMirror}</Button>
    </div>}
    {!target && <p className="text-sm text-muted-foreground">
      Se libera sola al eliminar el bloqueo o cancelar la reserva en la unidad de origen.
    </p>}
  </div>;
}
