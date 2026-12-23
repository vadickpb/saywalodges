import { z } from "zod";

type ImportReadiness = {
  listings: string[];
  mapping: Record<string, string>;
  unitIds: string[];
  needsFxRate: boolean;
  fxRate: string;
  reservations: number | undefined;
  pending: boolean;
  allowEmptySnapshot?: boolean;
};

export function airbnbImportDisabledReasons(input: ImportReadiness): string[] {
  const reasons: string[] = [];
  const missing = input.listings.filter((listing) => !Object.hasOwn(input.mapping, listing) || !input.unitIds.includes(input.mapping[listing]));
  if (missing.length) reasons.push(`Falta elegir la casa de: ${missing.join(", ")}`);
  if (input.needsFxRate && !input.fxRate.trim()) reasons.push("Indica el tipo de cambio (S/ por 1 USD)");
  if ((input.reservations ?? 0) <= 0 && !input.allowEmptySnapshot) reasons.push("El archivo no tiene reservas para importar");
  if (input.pending) reasons.push("Procesando…");
  return reasons;
}

/** Prefer the latest import, keeping at most 200 choices for units that still exist. */
export function airbnbMappingToRemember(imported: Record<string, string>, remembered: Record<string, string>, unitIds: string[]): Record<string, string> {
  const entries = [...Object.entries(imported), ...Object.entries(remembered).filter(([listing]) => !Object.hasOwn(imported, listing))];
  return Object.fromEntries(entries.filter(([, id]) => unitIds.includes(id)).slice(0, 200));
}

/** Stored data is untrusted and may refer to units that were removed or belong to another org. */
export function parseStoredAirbnbMapping(raw: string | null, unitIds: string[]): Record<string, string> {
  try {
    const parsed = z.record(z.string().max(1000), z.unknown()).safeParse(JSON.parse(raw ?? "{}"));
    if (!parsed.success) return {};
    return Object.fromEntries(Object.entries(parsed.data).flatMap(([listing, id]) => typeof id === "string" && z.guid().safeParse(id).success && unitIds.includes(id) ? [[listing, id]] : []).slice(0, 200));
  } catch {
    return {};
  }
}
