"use client";

import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { detectImportFileKind } from "@/lib/domain/import-file-kind";
import { AirbnbImportForm } from "./import-form";
import { FinanceCsvImportForm } from "../importar-movimientos/import-form";

export function ImportFilePicker({ units, orgId, template }: { units: { id: string; name: string }[]; orgId: string; template: string }) {
  const [selection, setSelection] = useState<{ file: File; kind: ReturnType<typeof detectImportFileKind>; version: number } | null>(null);
  const request = useRef(0);
  async function choose(file: File | undefined) {
    const version = ++request.current;
    setSelection(null);
    if (!file) return;
    let kind: ReturnType<typeof detectImportFileKind> = "unknown";
    try { kind = detectImportFileKind(await file.slice(0, 4096).text()); } catch { /* Show the same unknown-file guidance. */ }
    if (version === request.current) setSelection({ file, kind, version });
  }
  return <div className="flex flex-col gap-4">
    <Label htmlFor="import-file">Elige tu archivo CSV</Label>
    <Input id="import-file" type="file" accept=".csv,text/csv" onChange={(e) => void choose(e.target.files?.[0])} />
    {selection?.kind === "unknown" && <p role="alert">No reconozco este archivo. Sube el CSV de Airbnb (Ganancias → Pendientes o Pagados) o la plantilla de ingresos y gastos.</p>}
    {selection?.kind === "airbnb" && <AirbnbImportForm key={selection.version} units={units} orgId={orgId} initialFile={selection.file} />}
    {selection?.kind === "movements" && <FinanceCsvImportForm key={selection.version} template={template} initialFile={selection.file} />}
  </div>;
}
