import { describe, expect, it } from "vitest";
import { buildInventoryPrintSheet, inventoryPrintName, inventoryPrintQuerySchema } from "./inventory-print";

const item = { nameEs: "Platos", nameEn: "Plates", quantity: 12, guestVisible: true };

describe("inventory print sheets", () => {
  it("keeps only names and quantities, excluding all internal fields and hidden items", () => {
    const privateItem = { ...item, replacementCents: 9999, currency: "PEN", note: "Private note", internal: "secret", category: "kitchen" };
    const sheet = buildInventoryPrintSheet([privateItem, { ...privateItem, guestVisible: false, nameEs: "Internal safe" }], "es");
    expect(sheet.rows).toEqual([{ name: "Platos", quantity: 12 }]);
    expect(JSON.stringify(sheet)).not.toMatch(/replacement|9999|PEN|Private|secret|Internal safe|kitchen/);
    expect(sheet.emptyMessage).toBeNull();
  });
  it.each([
    ["es", "Platos", "Objeto"], ["en", "Plates", "Item"], ["both", "Platos / Plates", "Objeto / Item"],
  ] as const)("selects %s names and labels", (language, name, label) => {
    expect(buildInventoryPrintSheet([item], language)).toMatchObject({ rows: [{ name, quantity: 12 }], itemLabel: label });
  });
  it("uses stored names without translation and falls back for missing translations", () => {
    expect(inventoryPrintName("Vaso", "", "en")).toBe("Vaso");
    expect(inventoryPrintName("Vaso", "Vaso", "both")).toBe("Vaso");
  });
  it("provides a localized empty-space message even when all items are internal", () => {
    expect(buildInventoryPrintSheet([], "es").emptyMessage).toBe("No hay objetos visibles en este espacio.");
    expect(buildInventoryPrintSheet([{ ...item, guestVisible: false }], "en")).toMatchObject({ rows: [], emptyMessage: "There are no visible items in this space." });
    expect(buildInventoryPrintSheet([], "both").emptyMessage).toContain(" / ");
  });
  it("accepts script-generated GUIDs without RFC version or variant bits", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(inventoryPrintQuerySchema.parse({ unit: id })).toEqual({ unit: id, lang: "es" });
    expect(inventoryPrintQuerySchema.parse({ space: id })).toEqual({ space: id, lang: "es" });
  });
  it("rejects missing, malformed or repeated location parameters and invalid languages", () => {
    for (const query of [{}, { unit: "other" }, { space: ["id"] }, { unit: "85dd6525-9d12-45cd-8fbd-92c95013ff40", lang: "fr" }]) {
      expect(inventoryPrintQuerySchema.safeParse(query).success).toBe(false);
    }
    expect(inventoryPrintQuerySchema.parse({ space: "85dd6525-9d12-45cd-8fbd-92c95013ff40" }).lang).toBe("es");
  });
});
