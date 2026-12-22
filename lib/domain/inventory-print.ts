import { z } from "zod";
import { inventoryPrintDictionary } from "@/dictionaries/inventory-print";

export const inventoryPrintQuerySchema = z.object({
  unit: z.uuid().optional(),
  space: z.uuid().optional(),
  lang: z.enum(["es", "en", "both"]).default("es"),
}).refine(value => value.unit || value.space);

export type InventoryPrintLanguage = "es" | "en" | "both";
export type InventoryPrintItem = {
  nameEs: string; nameEn: string; quantity: number; guestVisible: boolean;
};

export function inventoryPrintName(es: string, en: string, language: InventoryPrintLanguage): string {
  if (language === "es") return es || en;
  if (language === "en") return en || es;
  return [...new Set([es, en].filter(Boolean))].join(" / ");
}

// An explicit allowlist: operational metadata, notes and costs never leave
// this boundary. Items marked internal/hidden are omitted altogether.
export function buildInventoryPrintSheet(items: readonly InventoryPrintItem[], language: InventoryPrintLanguage) {
  const label = (key: keyof typeof inventoryPrintDictionary.es) => inventoryPrintName(
    inventoryPrintDictionary.es[key], inventoryPrintDictionary.en[key], language,
  );
  const rows = items.filter(item => item.guestVisible).map(item => ({
    name: inventoryPrintName(item.nameEs, item.nameEn, language), quantity: item.quantity,
  }));
  return {
    rows, title: label("title"), itemLabel: label("item"), quantityLabel: label("quantity"),
    emptyMessage: rows.length === 0 ? label("empty") : null,
  };
}
