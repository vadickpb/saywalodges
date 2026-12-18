"use server";

import { z } from "zod";
import { unstable_rethrow } from "next/navigation";
import { AIRBNB_CSV_MAX_BYTES, AirbnbCsvError, parseAirbnbCsv, type AirbnbImportRow } from "@/lib/domain/airbnb-csv";
import { AIRBNB_IMPORT_ERROR, importAirbnbDetails, requireAirbnbImportOwner } from "@/lib/dal/airbnb-csv";

export type AirbnbCsvState = { rows?: AirbnbImportRow[]; applied?: boolean; error?: string };
const inputSchema = z.object({ orgId: z.uuid(), mode: z.enum(["preview", "apply"]) });

export async function airbnbCsvAction(form: FormData): Promise<AirbnbCsvState> {
  const input = inputSchema.safeParse({ orgId: form.get("orgId"), mode: form.get("mode") });
  if (!input.success) return { error: "Vuelve a abrir el importador e inténtalo de nuevo." };
  try {
    // Authorize before reading personal data or doing any parser work.
    await requireAirbnbImportOwner(input.data.orgId);
    const file = form.get("file");
    if (!(file instanceof File) || !/\.csv$/i.test(file.name) || !file.size) return { error: "Selecciona un archivo .csv de reservas de Airbnb." };
    if (file.size > AIRBNB_CSV_MAX_BYTES) return { error: "El archivo supera 1 MB. Exporta un período más corto." };
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { return { error: "El archivo debe estar en UTF-8. Exporta de nuevo el CSV de Airbnb." }; }
    const rows = parseAirbnbCsv(text);
    return { rows: await importAirbnbDetails(rows, input.data.orgId, input.data.mode === "apply"), applied: input.data.mode === "apply" };
  } catch (error) {
    unstable_rethrow(error);
    // Do not log errors, file names, row payloads, names, or phones.
    return { error: error instanceof AirbnbCsvError ? error.message : AIRBNB_IMPORT_ERROR };
  }
}
