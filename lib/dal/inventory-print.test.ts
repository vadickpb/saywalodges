import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ context: vi.fn(), client: vi.fn(), propertyId: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: mocks.context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/dal/content", () => ({ getPropertyId: mocks.propertyId }));

import { getInventoryPrintData } from "./inventory";

const UNIT = "11111111-1111-4111-8111-111111111111";
const SPACE = "22222222-2222-4222-8222-222222222222";
const OTHER_UNIT = "33333333-3333-4333-8333-333333333333";
const location = { id: SPACE, unit_id: UNIT, label_es: "Cocina", label_en: "Kitchen", org_id: "org", property_id: "property" };
const item = { id: "item", unit_id: null, space_id: SPACE, name_es: "Platos", name_en: "Plates", quantity: 12,
  category: "kitchen", consumable: false, guest_visible: true, sort_order: 0, note: "Private operational note", org_id: "org", property_id: "property" };

// A query-boundary test, not an RLS simulation: assert that the loader applies
// verified organization/property filters and maps missing scoped rows to null.
function fake() {
  const rows: Record<string, Record<string, unknown>[]> = {
    units: [{ id: UNIT, name: "Villa A", org_id: "org", property_id: "property" },
      { id: OTHER_UNIT, name: "Other tenant", org_id: "other-org", property_id: "other-property" }],
    spaces: [location], inventory_items: [item, { ...item, id: "hidden", guest_visible: false }],
    properties: [{ id: "property", org_id: "org", name: "Lodge", logo_path: null, theme: {} }],
  };
  const calls: { table: string; column: string; value: unknown }[] = [];
  const selections: { table: string; columns: string }[] = [];
  const errors: Record<string, unknown> = {};
  const from = vi.fn((table: string) => {
    let data = rows[table] ?? [];
    let start = 0, end = Infinity;
    const result = () => ({ data: errors[table] ? null : data.slice(start, end + 1), error: errors[table] ?? null });
    const builder = {
      select(columns: string) { selections.push({ table, columns }); return builder; },
      order: vi.fn().mockReturnThis(),
      range(first: number, last: number) { start = first; end = last; return builder; },
      eq(column: string, value: unknown) { calls.push({ table, column, value }); data = data.filter(row => row[column] === value); return builder; },
      is(column: string, value: unknown) { data = data.filter(row => row[column] === value); return builder; },
      in(column: string, values: string[]) { calls.push({ table, column, value: values }); data = data.filter(row => values.includes(String(row[column]))); return builder; },
      or(expression: string) {
        calls.push({ table, column: "or", value: expression });
        const [unitFilter, spaceFilter] = expression.split(",space_id.in.");
        const unitId = unitFilter.slice("unit_id.eq.".length);
        const spaceIds = spaceFilter.slice(1, -1).split(",");
        data = data.filter(row => row.unit_id === unitId || spaceIds.includes(String(row.space_id)));
        return builder;
      },
      maybeSingle: () => Promise.resolve({ data: result().data?.[0] ?? null, error: result().error }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return builder;
  });
  mocks.client.mockResolvedValue({ from });
  return { from, calls, rows, selections, errors };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ activeOrg: { id: "org", role: "owner" } });
  mocks.propertyId.mockResolvedValue("property");
});

describe("inventory print loader", () => {
  it("returns not found for a unit belonging to another organization", async () => {
    const f = fake();
    expect(await getInventoryPrintData({ unit: OTHER_UNIT })).toBeNull();
    expect(f.calls).toContainEqual({ table: "units", column: "org_id", value: "org" });
    expect(f.calls).toContainEqual({ table: "units", column: "property_id", value: "property" });
    expect(f.from).not.toHaveBeenCalledWith("inventory_items");
  });
  it("rejects a space outside the requested unit", async () => {
    fake();
    expect(await getInventoryPrintData({ unit: OTHER_UNIT, space: SPACE })).toBeNull();
  });
  it("groups unit-wide items and multiple spaces from one scoped item query without internal columns", async () => {
    const f = fake();
    const secondSpace = "44444444-4444-4444-8444-444444444444";
    f.rows.spaces.push({ ...location, id: secondSpace, label_es: "Baño", label_en: "Bathroom" });
    f.rows.inventory_items.push(
      { ...item, unit_id: UNIT, space_id: null, name_es: "Sofá" },
      { ...item, space_id: secondSpace, name_es: "Toallas" },
      { ...item, space_id: "unrelated-space", name_es: "Unrelated" },
      { ...item, org_id: "other-org", name_es: "Foreign" },
    );
    const result = await getInventoryPrintData({ unit: UNIT });
    expect(result?.pages.map(page => [page.name, page.sheet.rows])).toEqual([
      ["Inventario general", [{ name: "Sofá", quantity: 12 }]],
      ["Cocina", [{ name: "Platos", quantity: 12 }]],
      ["Baño", [{ name: "Toallas", quantity: 12 }]],
    ]);
    expect(f.from.mock.calls.filter(([table]) => table === "inventory_items")).toHaveLength(1);
    expect(f.selections.filter(selection => selection.table === "inventory_items")).toEqual([
      { table: "inventory_items", columns: "unit_id, space_id, name_es, name_en, quantity, guest_visible" },
    ]);
    expect(f.calls).toContainEqual({ table: "inventory_items", column: "property_id", value: "property" });
  });
  it("paginates the batched read instead of truncating inventories at 1000 items", async () => {
    const f = fake();
    f.rows.inventory_items = Array.from({ length: 1001 }, (_, index) => ({ ...item, name_es: `Item ${index}` }));
    const result = await getInventoryPrintData({ unit: UNIT });
    expect(result?.pages[0].sheet.rows).toHaveLength(1001);
    expect(result?.pages[0].sheet.rows[1000].name).toBe("Item 1000");
    expect(f.from.mock.calls.filter(([table]) => table === "inventory_items")).toHaveLength(2);
  });
  it("reads only the selected space when both unit and space are specified", async () => {
    const f = fake();
    f.rows.inventory_items.push({ ...item, unit_id: UNIT, space_id: null, name_es: "Unit-wide" });
    const result = await getInventoryPrintData({ unit: UNIT, space: SPACE });
    expect(result?.pages).toHaveLength(1);
    expect(result?.pages[0].sheet.rows).toEqual([{ name: "Platos", quantity: 12 }]);
    expect(f.calls).toContainEqual({ table: "inventory_items", column: "space_id", value: [SPACE] });
  });
  it.each(["spaces", "units", "properties", "inventory_items"])("logs a generic message on %s query errors without private data", async table => {
    const f = fake();
    f.errors[table] = { message: "Private database detail", details: "secret" };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getInventoryPrintData({ unit: UNIT })).toBeNull();
    expect(log).toHaveBeenCalledExactlyOnceWith(`getInventoryPrintData: ${table === "inventory_items" ? "items" : table} query failed`);
  });
  it.each(["owner", "staff"])("allows %s to print safe rows without querying private costs", async role => {
    const f = fake();
    mocks.context.mockResolvedValue({ activeOrg: { id: "org", role } });
    const result = await getInventoryPrintData({ unit: UNIT, lang: "both" });
    expect(result).toMatchObject({ unitName: "Villa A", pages: [{ name: "Cocina / Kitchen", sheet: { rows: [{ name: "Platos / Plates", quantity: 12 }] } }] });
    expect(JSON.stringify(result)).not.toContain("Private operational note");
    expect(f.from).not.toHaveBeenCalledWith("inventory_item_costs");
    for (const table of ["spaces", "units", "inventory_items", "properties"]) {
      expect(f.calls).toContainEqual({ table, column: "org_id", value: "org" });
    }
  });
  it("prints an empty unit and common space without a fabricated guide URL", async () => {
    const f = fake();
    f.rows.spaces = [];
    const result = await getInventoryPrintData({ unit: UNIT });
    expect(result?.pages[0].sheet.emptyMessage).toBeTruthy();
    f.rows.spaces = [{ ...location, unit_id: null }];
    expect(await getInventoryPrintData({ space: SPACE })).toMatchObject({ unitName: null, pages: [{ name: "Cocina" }] });
    expect(result).not.toHaveProperty("guideUrl");
  });
  it("rejects requests without an active membership", async () => {
    fake();
    mocks.context.mockResolvedValue({ activeOrg: null });
    expect(await getInventoryPrintData({ unit: UNIT })).toBeNull();
    expect(mocks.client).not.toHaveBeenCalled();
  });
});
