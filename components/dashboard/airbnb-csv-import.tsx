"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AIRBNB_IMPORT_LABELS, type AirbnbImportStatus } from "@/lib/domain/airbnb-csv";
import { airbnbCsvAction, type AirbnbCsvState } from "@/app/app/calendar/feeds/airbnb-csv-actions";

export function AirbnbCsvImport({ orgId }: { orgId: string }) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<AirbnbCsvState>({});
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [mappingChanged, setMappingChanged] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  function submit(mode: "preview" | "apply") {
    const file = fileInput.current?.files?.[0];
    if (!file) { setState({ error: "Selecciona un archivo .csv de reservas de Airbnb." }); return; }
    const form = new FormData();
    form.set("orgId", orgId); form.set("mode", mode); form.set("file", file);
    form.set("mapping", JSON.stringify(Object.entries(mapping).filter(([, unitId]) => unitId).map(([listing, unitId]) => ({ listing, unitId }))));
    startTransition(async () => {
      try {
        const next = await airbnbCsvAction(form);
        setState(next);
        setMappingChanged(false);
        if (next.applied) {
          const count = next.rows?.filter((r) => r.status === "updated").length ?? 0;
          toast.success(`Importación terminada: ${count} estadías completadas.`, { duration: 5000 });
          router.refresh();
        }
      } catch { setState({ error: "No se pudo importar. Comprueba tu conexión y vuelve a generar la vista previa." }); }
    });
  }
  const statuses: AirbnbImportStatus[] = [state.applied ? "updated" : "ready", "complete", "missing", "error", "ignored"];
  return <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-lg border p-4">
    <h2 id={`${id}-title`} className="font-semibold">Importar reservas de Airbnb</h2>
    <p className="text-sm text-muted-foreground">Completa nombre, teléfono y huéspedes de reservas ya sincronizadas por iCal. Solo rellena campos vacíos; no importa dinero ni crea reservas. Bebés no incluidos.</p>
    <label htmlFor={id} className="block text-sm">Archivo CSV de Airbnb (UTF-8, máximo 1 MB y 2000 filas)</label>
    <input id={id} ref={fileInput} type="file" accept=".csv" disabled={pending} onChange={() => { setState({}); setMapping({}); setMappingChanged(false); }} className="block max-w-full text-sm" />
    <Button type="button" disabled={pending} onClick={() => submit("preview")}>{pending ? "Procesando…" : "Ver vista previa"}</Button>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    {state.rows && <>
      {!!state.listings?.length && !state.applied && <fieldset className="space-y-2" disabled={pending}>
        <legend className="text-sm font-medium">Emparejar anuncios con unidades</legend>
        <p className="text-sm text-muted-foreground">Necesario para buscar por fechas cuando el iCal no trae el código. Selecciona las unidades y pulsa «Ver vista previa» de nuevo.</p>
        {state.listings.map((listing, index) => <div key={listing} className="space-y-1">
          <label htmlFor={`${id}-listing-${index}`} className="block text-sm">{listing}</label>
          <select id={`${id}-listing-${index}`} value={mapping[listing] ?? ""} className="max-w-full rounded border p-2 text-sm" onChange={(event) => { setMapping({ ...mapping, [listing]: event.target.value }); setMappingChanged(true); }}>
            <option value="">Selecciona una unidad</option>
            {state.units?.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
        </div>)}
      </fieldset>}
      <div role="status" className="flex flex-wrap gap-3 text-sm">{statuses.map((status) => <p key={status}>{AIRBNB_IMPORT_LABELS[status]}: <strong>{state.rows!.filter((r) => r.status === status).length}</strong></p>)}</div>
      <p className="text-sm">Sin coincidencia: sincroniza primero el calendario de Airbnb. Las reservas fuera del rango del feed no se crean.</p>
      <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm">
        <caption className="sr-only">{state.applied ? "Resultado de la importación" : "Vista previa sin guardar"}</caption>
        <thead><tr><th className="p-2">Fila</th><th className="p-2">Código</th><th className="p-2">Huésped</th><th className="p-2">Resultado</th></tr></thead>
        <tbody>{state.rows.map((r) => <tr key={r.line} className="border-t"><td className="p-2">{r.line}</td><td className="p-2">{r.code ?? "—"}</td><td className="p-2">{r.name ?? "—"}</td><td className="p-2">{r.status === "ready" && r.warnings?.length ? `Se completará parcialmente (${r.warnings.join(", ")})` : AIRBNB_IMPORT_LABELS[r.status]}{r.status !== "ready" && !!r.warnings?.length && <p className="text-muted-foreground">Aviso: {r.warnings.join(", ")}</p>}{r.reason && <p className="text-muted-foreground">{r.reason}</p>}</td></tr>)}</tbody>
      </table></div>
      {!state.applied && <Button type="button" disabled={pending || mappingChanged || !state.rows.some((r) => r.status === "ready")} onClick={() => submit("apply")}>Confirmar importación</Button>}
      {state.applied && <p className="text-sm">Importación terminada. Puedes volver a previsualizar el archivo: los campos completados se conservarán.</p>}
    </>}
  </section>;
}
