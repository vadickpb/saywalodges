import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENCY_ERROR } from "@/lib/domain/currencies";

const mocks = vi.hoisted(() => ({ org: vi.fn(), client: vi.fn(), property: vi.fn(), from: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: mocks.org }));
vi.mock("@/lib/dal/content", () => ({ getPropertyId: mocks.property }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
import { savePropertyCurrency } from "./rates";

beforeEach(() => {
  vi.clearAllMocks();
  const query = { update: mocks.update, eq: mocks.eq, select: mocks.select };
  mocks.from.mockReturnValue(query);
  mocks.update.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.client.mockResolvedValue({ from: mocks.from });
  mocks.org.mockResolvedValue({ activeOrg: { id: "verified-org", role: "owner" } });
  mocks.property.mockResolvedValue("verified-property");
  mocks.select.mockResolvedValue({ data: [{ id: "verified-property" }], error: null });
});

describe("savePropertyCurrency", () => {
  it.each(["PEN", "USD"])("lets the owner save %s only on the verified property, without editing amounts", async (currency) => {
    expect(await savePropertyCurrency(currency)).toEqual({ ok: true });
    expect(mocks.property).toHaveBeenCalledWith({ from: mocks.from }, "verified-org");
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("properties");
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith({ currency });
    expect(mocks.eq.mock.calls).toEqual([["org_id", "verified-org"], ["id", "verified-property"]]);
  });
  it.each(["staff", "viewer", null])("refuses non-owner membership %s before any database access", async (role) => {
    mocks.org.mockResolvedValue({ activeOrg: role ? { id: "verified-org", role } : null });
    expect(await savePropertyCurrency("PEN")).toEqual({ ok: false, error: CURRENCY_ERROR });
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("rejects invalid currencies before resolving the session", async () => {
    expect(await savePropertyCurrency("EUR")).toEqual({ ok: false, error: CURRENCY_ERROR });
    expect(mocks.org).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("refuses a missing property", async () => {
    mocks.property.mockResolvedValue(null);
    expect(await savePropertyCurrency("PEN")).toEqual({ ok: false, error: CURRENCY_ERROR });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    { data: null, error: { message: "secret database text", code: "42501" } },
    { data: [], error: null },
  ])("returns a safe error when the update fails or affects no row", async (result) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.select.mockResolvedValue(result);
    expect(await savePropertyCurrency("PEN")).toEqual({ ok: false, error: CURRENCY_ERROR });
    log.mockRestore();
  });
});
