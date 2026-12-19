import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
const mocks = vi.hoisted(() => ({ context: vi.fn(), client: vi.fn(), email: vi.fn(), whatsapp: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/dal/organizations", () => ({ requireActiveOrg: mocks.context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/email/config", () => ({ parseEmailConfig: mocks.email }));
vi.mock("@/lib/whatsapp/config", () => ({ parseWhatsappConfig: mocks.whatsapp }));
vi.mock("@/lib/log", () => ({ log: mocks.log }));
vi.mock("@/lib/env", () => ({ env: { DEPLOYMENT_MODE: "platform", ROOT_DOMAIN: "saywa.pe" } }));
vi.mock("@/lib/dal/public/site", () => ({ getSiteUrl: (host: string) => `https://${host}` }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
import { getSystemStatus } from "./system-status";

function fake(failing?: string, rejects = false, property = { published: true, subdomain: "casa", custom_domain: null as string | null }) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = vi.fn((table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "not", "order", "limit", "maybeSingle"]) builder[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return builder; };
    builder.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => {
      const result = table === failing ? { error: { code: "42501", message: "private data and tokens" }, data: null, count: null } : { error: null, count: 0, data: table === "properties" ? property : table === "ical_feeds" ? [{ id: "f", unit_id: "unit", created_at: "2026-12-18T10:00:00Z", channel: "airbnb", last_synced_at: "2026-12-18T14:59:00Z", last_error: null, import_url: "https://private-feed.invalid/token-value" }] : table === "units" ? [{ id: "unit", name: "Casa del río" }] : [{ id: "account" }] };
      return (rejects && table === failing ? Promise.reject(new Error("private data and tokens")) : Promise.resolve(result)).then(resolve, reject);
    };
    return builder;
  });
  mocks.client.mockResolvedValue({ from });
  return { calls, from };
}
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime("2026-12-18T15:00:00Z");
  mocks.context.mockResolvedValue({ activeOrg: { id: "org", role: "owner" } });
  mocks.email.mockReturnValue({ mode: "resend", apiKey: "secret-key", from: "private@example.com" });
  mocks.whatsapp.mockReturnValue({ mode: "live", accessToken: "secret-token" });
});
afterEach(() => vi.useRealTimers());
describe("owner system status DAL", () => {
  it.each(["staff", null])("rejects %s before reading config or database", async (role) => {
    mocks.context.mockResolvedValue({ activeOrg: role ? { id: "org", role } : null });
    await expect(getSystemStatus()).rejects.toThrow("NOT_FOUND");
    expect(mocks.client).not.toHaveBeenCalled(); expect(mocks.email).not.toHaveBeenCalled();
  });
  it("scopes every query and selects only granted feed columns, without reading private ledgers", async () => {
    const { calls, from } = fake();
    const rows = await getSystemStatus();
    for (const table of ["ical_feeds", "units", "sync_conflicts", "property_payment_accounts", "properties"]) expect(calls).toContainEqual({ table, method: "eq", args: ["org_id", "org"] });
    expect(calls).toContainEqual({ table: "ical_feeds", method: "select", args: ["id, unit_id, channel, created_at, last_synced_at, last_error"] });
    expect(calls).toContainEqual({ table: "units", method: "select", args: ["id, name"] });
    expect(rows.find((row) => row.id === "feed-f")?.title).toContain("Casa del río");
    expect(calls).toContainEqual({ table: "ical_feeds", method: "not", args: ["import_url", "is", null] });
    expect(from).not.toHaveBeenCalledWith("owner_digest_runs"); expect(from).not.toHaveBeenCalledWith("booking_email_events");
    expect(JSON.stringify(rows)).not.toMatch(/secret-key|secret-token|private-feed|private@example/);
    expect(rows.find((row) => row.id === "site")?.href).toBe("https://casa.saywa.pe");
  });
  it.each(["ical_feeds", "units", "sync_conflicts", "property_payment_accounts", "properties"])("keeps the other rows when %s fails", async (table) => {
    fake(table);
    const rows = await getSystemStatus();
    expect(rows.filter((row) => row.unavailable)).toHaveLength(1);
    expect(rows.find((row) => row.id === "email")?.tone).toBe("green");
    expect(mocks.log).toHaveBeenCalledWith("warn", expect.stringMatching(/^system_status\./), { code: "42501" });
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private data");
  });
  it("isolates thrown reads and config errors", async () => {
    fake("ical_feeds", true); mocks.email.mockImplementation(() => { throw new Error("secret"); });
    const rows = await getSystemStatus();
    expect(rows.filter((row) => row.unavailable)).toHaveLength(2);
    expect(rows.find((row) => row.id === "payments")?.tone).toBe("green");
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("secret");
  });
  it("keeps environment checks when the session client cannot be created", async () => {
    mocks.client.mockRejectedValue(new Error("secret"));
    const rows = await getSystemStatus();
    expect(rows.filter((row) => row.unavailable)).toHaveLength(4);
    expect(rows.find((row) => row.id === "whatsapp")?.tone).toBe("green");
  });
  it("does not expose a stored domain as an unsafe link", async () => {
    fake(undefined, false, { published: true, subdomain: "casa", custom_domain: "javascript:alert(1)" });
    expect((await getSystemStatus()).find((row) => row.id === "site")).toMatchObject({ tone: "amber", href: "/app/site" });
  });
});
