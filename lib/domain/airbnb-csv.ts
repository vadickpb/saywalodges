import { z } from "zod";
import { stayDetailsSchema } from "./stay-details";

export const AIRBNB_CSV_MAX_BYTES = 1024 * 1024;
export const AIRBNB_CSV_MAX_ROWS = 2000;
const required = ["Tipo", "Estado de la reservación", "Código de confirmación", "Huésped", "Contacto", "Adultos", "Niños", "Fecha de inicio", "Fecha de finalización"];
const dates = ["Fecha", "Llega en esta fecha", "Fecha de la reservación", "Fecha de inicio", "Fecha de finalización"];
// Never materialize financial columns or Payout bank details.
const wanted = new Set([...required, ...dates, "Anuncio"]);
export type AirbnbGuest = { code: string; name: string | null; phone: string | null; party: number | null };
export type AirbnbCsvRow = { line: number; code: string | null } & (
  | { status: "valid"; guest: AirbnbGuest; listing: string; start: string; end: string; warnings?: string[] }
  | { status: "ignored" | "error"; reason: string }
);
export class AirbnbCsvError extends Error {}
const formatError = () => new AirbnbCsvError("No se pudo leer el CSV. Exporta de nuevo el archivo de Airbnb en UTF-8.");

/** RFC 4180 scanner. Only selected columns are collected after the header. */
function records(text: string): Map<string, string>[] {
  const rows: Map<string, string>[] = [];
  let headers: string[] | null = null;
  let selectedColumns = new Map<number, string>();
  let cells: string[] = [], cell = "", column = 0, quoted = false, closed = false, started = false, nonempty = false;
  const capture = () => headers === null || selectedColumns.has(column);
  const field = () => {
    if (headers === null && column >= 100) throw formatError();
    cells.push(cell); cell = ""; column++; closed = false; started = false;
  };
  const record = () => {
    field();
    if (nonempty) {
      if (!headers) {
        headers = cells.map((v) => v.trim());
        if (new Set(headers).size !== headers.length) throw formatError();
        selectedColumns = new Map(headers.flatMap((h, i) => wanted.has(h) ? [[i, h]] : []));
        const missing = required.filter((h) => !headers!.includes(h));
        if (missing.length) throw new AirbnbCsvError(`Este archivo no parece un CSV de Airbnb: faltan las columnas ${missing.join(", ")}.`);
      } else {
        if (rows.length >= AIRBNB_CSV_MAX_ROWS) throw new AirbnbCsvError("El archivo supera las 2000 filas. Exporta un período más corto.");
        const row = new Map<string, string>();
        if (cells.length !== headers.length) row.set("__invalid", "1");
        for (const [i, h] of selectedColumns) row.set(h, cells[i] ?? "");
        rows.push(row);
      }
    }
    cells = []; column = 0; nonempty = false;
  };
  text = text.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { nonempty = true; if (capture()) cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else { if (c.trim()) nonempty = true; if (capture()) cell += c; }
      continue;
    }
    if (c === ",") { field(); }
    else if (c === "\n" || c === "\r") { record(); if (c === "\r" && text[i + 1] === "\n") i++; }
    else if (c === '"' && !started && !closed) { quoted = true; started = true; }
    else {
      if (closed || c === '"') throw formatError();
      started = true; if (c.trim()) nonempty = true;
      if (capture()) cell += c;
    }
  }
  if (quoted) throw formatError();
  record();
  if (!headers) throw new AirbnbCsvError("El archivo está vacío. Selecciona un CSV de reservas de Airbnb.");
  return rows;
}

function date(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!m) return null;
  const iso = `${m[3]}-${m[1]}-${m[2]}`;
  return z.iso.date().safeParse(iso).success ? iso : null;
}

/** Pure, bounded parser; only reservation details leave this function. */
export function parseAirbnbCsv(text: string): AirbnbCsvRow[] {
  if (new TextEncoder().encode(text).byteLength > AIRBNB_CSV_MAX_BYTES) throw new AirbnbCsvError("El archivo supera 1 MB. Exporta un período más corto.");
  const seen = new Set<string>();
  return records(text).map((row, index): AirbnbCsvRow => {
    const line = index + 2;
    const get = (key: string) => row.get(key)?.trim() ?? "";
    const rawCode = get("Código de confirmación");
    const code = /^HM[A-Z0-9]{4,18}$/.test(rawCode) ? rawCode : null;
    if (get("Tipo") !== "Reservación") return { line, code: null, status: "ignored", reason: "No es una reservación." };
    if (/cancelad/i.test(get("Estado de la reservación"))) return { line, code, status: "ignored", reason: "Reservación cancelada." };
    if (code && seen.has(code)) return { line, code, status: "ignored", reason: "Código duplicado." };
    if (code) seen.add(code);
    const adults = get("Adultos"), children = get("Niños");
    const start = date(get("Fecha de inicio")), end = date(get("Fecha de finalización"));
    const validDates = dates.every((key) => !get(key) || date(get(key)));
    const numbers = /^\d+$/.test(adults) && /^\d+$/.test(children);
    if (row.has("__invalid") || !code || !start || !end || end <= start || !validDates) {
      return { line, code, status: "error", reason: "Datos de reserva inválidos. Revisa el código y las fechas en el archivo." };
    }
    // Validate independently: an unusable optional value must not discard other useful details.
    const parsedName = stayDetailsSchema.shape.name.safeParse(row.get("Huésped") ?? "");
    const parsedPhone = stayDetailsSchema.shape.phone.safeParse(row.get("Contacto") ?? "");
    const parsedParty = stayDetailsSchema.shape.party.safeParse(numbers ? Number(adults) + Number(children) : null);
    const name = parsedName.success ? parsedName.data : null;
    const phone = parsedPhone.success ? parsedPhone.data : null;
    const party = parsedParty.success ? parsedParty.data : null;
    if (name === null && phone === null && party === null) return { line, code, status: "error", reason: "No hay datos aprovechables. Revisa nombre, teléfono y huéspedes en el archivo." };
    const warnings = [!name ? "sin nombre" : null, !phone ? "sin teléfono" : null, party === null ? "sin cantidad de huéspedes" : null].filter((v): v is string => v !== null);
    return { line, code, status: "valid", listing: get("Anuncio"), start, end, guest: { code, name, phone, party }, ...(warnings.length ? { warnings } : {}) };
  });
}

export const airbnbGuestSchema = stayDetailsSchema.pick({ name: true, phone: true, party: true }).extend({ code: z.string().regex(/^HM[A-Z0-9]{4,18}$/) });
export type AirbnbImportStatus = "ready" | "complete" | "missing" | "error" | "ignored" | "updated";
export type AirbnbImportRow = { line: number; code: string | null; name?: string | null; status: AirbnbImportStatus; reason?: string; warnings?: string[] };
export const AIRBNB_IMPORT_LABELS: Record<AirbnbImportStatus, string> = {
  ready: "Se completarán", complete: "Ya tenían todo", missing: "Sin coincidencia", error: "Con errores", ignored: "Canceladas/ignoradas", updated: "Completadas",
};

export const airbnbMappingSchema = z.array(z.object({ listing: z.string().max(1000), unitId: z.uuid() }).strict()).max(2000).refine((items) => new Set(items.map((i) => i.listing)).size === items.length);
export type AirbnbListingMapping = z.infer<typeof airbnbMappingSchema>;
export function airbnbListings(rows: AirbnbCsvRow[]): string[] { return [...new Set(rows.flatMap((r) => r.status === "valid" && r.listing ? [r.listing] : []))]; }
