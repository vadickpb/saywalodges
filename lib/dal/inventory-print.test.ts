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
  const from = vi.fn((table: string) => {
    let data = rows[table] ?? [];
    const builder = {
      select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(),
      eq(column: string, value: unknown) { calls.push({ table, column, value }); data = data.filter(row => row[column] === value); return builder; },
      is(column: string, value: unknown) { data = data.filter(row => row[column] === value); return builder; },
      maybeSingle: () => Promise.resolve({ data: data[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
    };
    return builder;
  });
  mocks.client.mockResolvedValue({ from });
  return { from, calls, rows };
}

beforeEach(() => {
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
