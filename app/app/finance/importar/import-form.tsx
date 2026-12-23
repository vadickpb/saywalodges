"use client";

import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { airbnbDateLabel } from "@/lib/domain/airbnb-receivables";
import { formatAirbnbTotal } from "@/lib/domain/airbnb-import-view";
import { airbnbImportDisabledReasons, airbnbMappingToRemember, parseStoredAirbnbMapping } from "@/lib/domain/airbnb-import-form";
import { airbnbImportAction, type AirbnbImportState, type PreviewRow } from "./actions";

type Unit = { id: string; name: string };
type Summary = Extract<AirbnbImportState, { mode: "preview" }>["summary"];

function Rows({ rows }: { rows: PreviewRow[] }) {
  return <div className="max-h-96 overflow-auto rounded-md border"><table className="w-full text-left text-sm">
    <thead><tr><th className="p-2">Fila / reserva</th><th className="p-2">Estado</th><th className="p-2">Detalle</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.line} className="border-t align-top">
      <td className="p-2">{r.line || "—"}{r.code && <span className="block">{r.code}</span>}</td>
      <td className="p-2"><span className={`inline-block rounded border px-2 py-1 ${r.status === "Error" ? "text-destructive" : ""}`}>{r.status}</span>{r.warnings.length > 0 && <span className="mt-1 block w-fit rounded border border-amber-500 px-2 py-1 text-xs text-amber-700 dark:text-amber-400">Con advertencia</span>}</td>
      <td className="p-2"><p>{r.reason}</p>{r.warnings.length > 0 && <ul className="list-inside list-disc text-amber-700 dark:text-amber-400">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}{r.notes.length > 0 && <ul className="text-xs text-muted-foreground">{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}</td>
    </tr>)}</tbody>
  </table></div>;
}

export function AirbnbImportForm({ units, orgId, initialFile = null }: { units: Unit[]; orgId: string; initialFile?: File | null }) {
  const [selection, setSelection] = useState<{ file: File | null; version: number }>({ file: initialFile, version: 0 });
  return <ImportSession key={`${orgId}:${selection.version}`} file={selection.file} hideFilePicker={initialFile !== null} units={units} orgId={orgId}
    onFileChange={(file) => setSelection((p) => ({ file, version: p.version + 1 }))} />;
}

function ImportSession({ file, hideFilePicker, units, orgId, onFileChange }: { file: File | null; hideFilePicker: boolean; units: Unit[]; orgId: string; onFileChange: (file: File | null) => void }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [fxRate, setFxRate] = useState("");
  const storageKey = `saywa:airbnb-mapping:${orgId}`;
  const unitIds = units.map((u) => u.id);
  function rememberedMapping() {
    try { return parseStoredAirbnbMapping(localStorage.getItem(storageKey), unitIds); }
    catch { return {}; }
  }
  const [state, formAction, pending] = useActionState<AirbnbImportState | null, FormData>(async (previous, data) => {
    if (file) data.set("file", file);
    // Automatic previews carry the new selection explicitly, without waiting for a state render.
    if (!data.has("mapping")) data.set("mapping", JSON.stringify(summary ? mapping : rememberedMapping()));
    data.set("fxRate", fxRate);
    const next = await airbnbImportAction(previous, data);
    if (next.ok && next.mode === "preview") { setSummary(next.summary); setMapping(next.summary.mapping); }
    if (next.ok && next.mode === "import") {
      try { localStorage.setItem(storageKey, JSON.stringify(airbnbMappingToRemember(next.mapping, rememberedMapping(), unitIds))); }
      catch { /* Import still succeeds when browser storage is unavailable. */ }
    }
    return next;
  }, null);
  const result = state?.ok && state.mode === "import" ? state.result : null;
  const disabledReasons = summary ? airbnbImportDisabledReasons({ listings: summary.listings, mapping, unitIds, needsFxRate: summary.needsFxRate, fxRate, reservations: summary.counts.reservation ?? 0, pending, allowEmptySnapshot: summary.kind === "pending" }) : [];

  function updateMapping(listing: string, unitId: string) {
    const nextMapping = { ...mapping, [listing]: unitId };
    setMapping(nextMapping);
    const data = new FormData();
    data.set("mode", "preview");
    data.set("mapping", JSON.stringify(nextMapping));
    startTransition(() => formAction(data));
  }

  return <form action={formAction} className="flex min-w-0 flex-col gap-5" aria-busy={pending}>
    <fieldset disabled={pending} className="flex flex-col gap-3">
      <legend className="mb-3 font-medium">1. Elige tu archivo</legend>
      {!hideFilePicker && <><Label htmlFor="airbnb-file">CSV de Airbnb (máximo 2 MB)</Label>
      <Input id="airbnb-file" type="file" name="file" accept=".csv" onChange={(e) => onFileChange(e.target.files?.[0] ?? null)} /></>}
      <p className="break-all text-sm text-muted-foreground">{file ? `Archivo seleccionado: ${file.name}` : "Ningún archivo seleccionado."}</p>
      <div><Button type="submit" name="mode" value="preview" formNoValidate disabled={!file}>Ver vista previa</Button></div>
    </fieldset>
    {pending && <p role="status">{summary ? "Actualizando vista previa…" : "Procesando archivo…"}</p>}
    {state && !state.ok && <p role="alert" className="text-destructive">{state.error}</p>}
    {summary && !result && <section aria-label="Vista previa" className="flex flex-col gap-4 rounded-md border p-4">
      <h2 className="font-medium">2. Revisa antes de importar</h2>
      {summary.kind === "pending" && <p>Se guardará como por cobrar. Esta lista reemplaza todos los pendientes: sube la exportación completa y más reciente.{!summary.counts.reservation && " No hay reservas: al importar se quitará todo lo por cobrar de Airbnb."}</p>}
      <p>{summary.kind === "paid" ? "Archivo de pagados" : "Archivo de pendientes"} · {summary.counts.reservation ?? 0} reservas · {summary.counts.error ?? 0} errores · {summary.counts.ignored ?? 0} ignoradas</p>
      <fieldset disabled={pending} className="flex flex-col gap-3">
        <legend className="mb-2 font-medium">Anuncio → casa del calendario</legend>
        {summary.listings.map((l, i) => <div key={l} className="flex flex-col gap-1">
          <Label htmlFor={`listing-${i}`}>{l}</Label>
          <select id={`listing-${i}`} value={Object.hasOwn(mapping, l) ? mapping[l] : ""} className="min-h-11 rounded-md border bg-background px-3"
            onChange={(e) => updateMapping(l, e.target.value)}>
            <option value="">Selecciona una casa</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>)}
        {summary.needsFxRate && <div className="flex flex-col gap-1"><Label htmlFor="fx-rate">Tipo de cambio: S/ por 1 USD</Label><Input id="fx-rate" value={fxRate} inputMode="decimal" onChange={(e) => setFxRate(e.target.value)} /></div>}
        <div><Button type="submit" name="mode" value="preview" formNoValidate>Actualizar vista previa</Button></div>
      </fieldset>
      {Object.entries(summary.totals).map(([currency, total]) => <div key={currency} className="text-sm">
        <p>Bruto: {formatAirbnbTotal(total.gross, currency)} · Comisión: {formatAirbnbTotal(total.fees, currency)}</p>
        <p className="font-medium">{summary.kind === "pending" ? "Por cobrar" : "Depositado"}: {formatAirbnbTotal(total.deposited, currency)}</p>
      </div>)}
      {summary.reconciliation.map((r) => <p key={r.currency} className="text-sm">{r.currency}: {r.message} · Transferencias: {formatAirbnbTotal(r.payouts, r.currency)} · Movimientos: {formatAirbnbTotal(r.transactions, r.currency)}</p>)}
      <Rows rows={summary.preview} />
      <div><Button type="submit" name="mode" value="import" aria-describedby="airbnb-import-readiness" disabled={disabledReasons.length > 0}>3. Importar</Button></div>
      <div id="airbnb-import-readiness" aria-live="polite" className="text-sm">
        {disabledReasons.length ? disabledReasons.map((reason) => <p key={reason}>{reason}</p>) : <p>Listo para importar {summary.counts.reservation ?? 0} reservas</p>}
      </div>
      {state && !state.ok && <p role="alert" className="text-destructive">{state.error}</p>}
    </section>}
    {result && <section role="status" className="flex flex-col gap-3 rounded-md border p-4">
      <h2 className="font-medium">Importación terminada</h2>
      <p>{result.calendar} reservas completadas en el calendario · {result.inserted} ingresos registrados · {result.updated} actualizados · {result.duplicates} ya estaban · {result.skippedFuture} se registrarán cuando termine la estadía · {result.reviewCount} para revisar a mano</p>
      {result.pending.length > 0 && <>
        {Object.entries(result.totals).map(([currency, t]) => <p key={currency}>Por cobrar guardado: {result.pending.filter((r) => r.currency === currency).length} reservas · {formatAirbnbTotal(t.deposited, currency)} · próximo pago {airbnbDateLabel(result.pending.filter((r) => r.currency === currency).flatMap((r) => r.date ? [r.date] : []).sort()[0] ?? null, true)}</p>)}
        <ul className="text-sm">{result.pending.map((r) => <li key={r.code}>{r.code} · Cobro previsto: {airbnbDateLabel(r.date, true)}</li>)}</ul>
      </>}
      {result.receivables && result.pending.length === 0 && <p>Por cobrar guardado: 0 reservas</p>}
      {result.receivables && result.receivables.removed > 0 && <p>Quitadas: {result.receivables.removed} (ya pagadas o canceladas)</p>}
      {result.review.length > 0 && <><h3>Revisar a mano</h3><Rows rows={result.review} /></>}
    </section>}
  </form>;
}
