import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ context: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: mocks.context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));

import { getExclusiveOccupancy, setExclusiveOccupancy } from "./exclusive-occupancy";

function fake(row: unknown, rpcResult: unknown = { data: null, error: null }, error: unknown = null) {
  const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: row, error }) }));
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  mocks.client.mockResolvedValue({ from: () => ({ select: () => ({ eq }) }), rpc });
  return { eq, rpc };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.context.mockResolvedValue({ activeOrg: { id: "verified-org", role: "owner" } });
});

describe("exclusive occupancy DAL", () => {
  it("reads the mode of the active organization, and null before the migration is applied", async () => {
    const f = fake({ exclusive_occupancy: true });
    expect(await getExclusiveOccupancy()).toBe(true);
    expect(f.eq).toHaveBeenCalledWith("org_id", "verified-org");
    fake(null, undefined, { code: "42703" });
    expect(await getExclusiveOccupancy()).toBeNull();
  });

  it("sends the organization and property from the session", async () => {
    const f = fake({ id: "property" }, { data: { ok: true, enabled: true }, error: null });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: true, enabled: true });
    expect(f.rpc).toHaveBeenCalledWith("set_exclusive_occupancy", { p_org_id: "verified-org", p_property_id: "property", p_enabled: true });
  });

  it("rejects staff before creating a database client", async () => {
    mocks.context.mockResolvedValue({ activeOrg: { id: "verified-org", role: "staff" } });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: false, reason: "owner" });
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("returns the dates in conflict", async () => {
    const conflicts = [{ starts: "2027-03-12", ends: "2027-03-14", units: ["Villa I", "Villa II"] }];
    fake({ id: "property" }, { data: { ok: false, enabled: false, total: 1, conflicts }, error: null });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: false, reason: "conflicts", total: 1, conflicts });
  });

  it("never treats a database error or an unknown answer as success", async () => {
    fake({ id: "property" }, { data: null, error: { code: "PGRST202", message: "secret" } });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: false, reason: "unavailable" });
    fake({ id: "property" }, { data: null, error: { code: "XX000", message: "secret" } });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: false, reason: "error" });
    fake({ id: "property" }, { data: { ok: false }, error: null });
    expect(await setExclusiveOccupancy(true)).toEqual({ ok: false, reason: "error" });
  });
});
