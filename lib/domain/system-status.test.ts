import { describe, expect, it } from "vitest";
import { evaluateSystemStatus, redStatusCount, type SystemStatusInput } from "./system-status";

const now = Date.parse("2026-12-18T15:00:00Z");
const base: SystemStatusInput = {
  email: { ok: true, data: { mode: "resend" } }, feeds: { ok: true, data: [] }, conflicts: { ok: true, data: 0 },
  whatsapp: { ok: true, data: true }, payments: { ok: true, data: true }, site: { ok: true, data: { published: true, url: "https://casa.pe" } },
};
function row(input: Partial<SystemStatusInput>, id: string) { return evaluateSystemStatus({ ...base, ...input }, now).find((item) => item.id === id)!; }
describe("system status", () => {
  it.each(["missing_api_key", "invalid_from", "invalid_reply_to", "simulate_in_production"] as const)("explains disabled email reason %s without secrets", (reason) => {
    const result = row({ email: { ok: true, data: { mode: "disabled", reason } } }, "email");
    expect(result.tone).toBe("red");
    expect(result.steps.join(" ")).toMatch(/RESEND_API_KEY.*Sensitive.*EMAIL_FROM/);
    expect(result.steps.join(" ")).toContain("Verified");
    expect(result.steps.join(" ")).toContain("Redeploy");
    const expected = { missing_api_key: "falta configurar", invalid_from: "remitente", invalid_reply_to: "dirección de respuesta", simulate_in_production: "simulación" };
    expect(result.meaning).toContain(expected[reason]);
    if (reason === "invalid_reply_to") expect(result.steps.join(" ")).toContain("EMAIL_REPLY_TO");
    if (reason === "simulate_in_production") expect(result.steps.join(" ")).toContain("EMAIL_MODE");
  });
  it("distinguishes real configuration from simulation and makes the delivery limitation explicit", () => {
    expect(row({}, "email")).toMatchObject({ tone: "green", meaning: expect.stringContaining("no confirma la entrega") });
    expect(row({ email: { ok: true, data: { mode: "simulate" } } }, "email").tone).toBe("amber");
  });
  it.each([[0, "green"], [39.99, "green"], [40, "amber"], [359.99, "amber"], [360, "red"], [1000, "red"]])("evaluates calendar freshness at %s minutes", (minutes, tone) => {
    expect(row({ feeds: { ok: true, data: [{ id: "1", channel: "airbnb", unitName: "Casa A", created_at: "2026-12-18T10:00:00Z", last_synced_at: new Date(now - Number(minutes) * 60_000).toISOString(), last_error: null }] } }, "feed-1").tone).toBe(tone);
  });
  it.each([null, "invalid", "2026-12-19T15:00:00Z"])("rejects missing or invalid calendar timestamp %s", (last_synced_at) => {
    expect(row({ feeds: { ok: true, data: [{ id: "1", channel: "booking", unitName: "Casa B", created_at: "2026-12-18T10:00:00Z", last_synced_at, last_error: null }] } }, "feed-1").tone).toBe("red");
  });
  it.each([[0, "amber"], [59.99, "amber"], [60, "red"], [61, "red"], [-1, "red"]])("gives unsynced feeds a one-hour grace period at %s minutes", (minutes, tone) => {
    const result = row({ feeds: { ok: true, data: [{ id: "new", channel: "airbnb", unitName: "Casa nueva", created_at: new Date(now - Number(minutes) * 60_000).toISOString(), last_synced_at: null, last_error: null }] } }, "feed-new");
    expect(result.tone).toBe(tone);
    if (tone === "amber") expect(result.meaning).toBe("Esperando la primera sincronización");
  });
  it("keeps errors red during the first-sync grace period", () => {
    expect(row({ feeds: { ok: true, data: [{ id: "new", channel: "airbnb", unitName: "Casa nueva", created_at: new Date(now).toISOString(), last_synced_at: null, last_error: "URL" }] } }, "feed-new").tone).toBe("red");
  });
  it.each([["URL", "enlace"], ["NETWORK", "descargar"], ["SIZE", "tamaño"], ["FORMAT", "formato"], ["secret URL and error", "importar"], ["", "importar"], ["constructor", "importar"]])("maps %s to safe Spanish", (last_error, meaning) => {
    const result = row({ feeds: { ok: true, data: [{ id: "1", channel: "unknown", unitName: "Casa A", created_at: "2026-12-18T10:00:00Z", last_synced_at: new Date(now).toISOString(), last_error }] } }, "feed-1");
    expect(result.tone).toBe("red"); expect(result.meaning).toContain(meaning);
    expect(JSON.stringify(result)).not.toContain("secret URL");
    expect(result.steps.join(" ")).toContain("CRON_URL / CRON_SECRET");
  });
  it("shows individual feeds and optional unconnected calendars", () => {
    expect(row({}, "feeds").tone).toBe("gray");
    const rows = evaluateSystemStatus({ ...base, feeds: { ok: true, data: ["A", "B"].map((id) => ({ id, channel: "airbnb", unitName: `Casa ${id}`, created_at: "2026-12-18T10:00:00Z", last_synced_at: null, last_error: null })) } }, now);
    expect(redStatusCount(rows)).toBe(2);
    expect(rows.filter((item) => item.id.startsWith("feed-")).map((item) => item.title)).toEqual(["Sincronización de calendarios · Airbnb · Casa A", "Sincronización de calendarios · Airbnb · Casa B"]);
  });
  it("covers conflicts, optional WhatsApp and missing accounts", () => {
    expect(row({}, "conflicts").tone).toBe("green");
    expect(row({ conflicts: { ok: true, data: 3 } }, "conflicts")).toMatchObject({ tone: "amber", href: "/app/calendar/feeds" });
    expect(row({}, "whatsapp").tone).toBe("green");
    expect(row({ whatsapp: { ok: true, data: false } }, "whatsapp").tone).toBe("gray");
    expect(row({}, "payments").tone).toBe("green");
    expect(row({ payments: { ok: true, data: false } }, "payments")).toMatchObject({ tone: "red", href: "/app/settings#payment-accounts" });
  });
  it.each([null, { published: false, url: "https://casa.pe" }, { published: true, url: null }])("warns for unpublished or unaddressable site %s", (data) => {
    expect(row({ site: { ok: true, data } }, "site")).toMatchObject({ tone: "amber", href: "/app/site" });
  });
  it("links a published site", () => { expect(row({}, "site")).toMatchObject({ tone: "green", href: "https://casa.pe" }); });
  it.each(["email", "feeds", "conflicts", "whatsapp", "payments", "site"] as const)("isolates unavailable %s and never treats it as red", (key) => {
    const result = evaluateSystemStatus({ ...base, [key]: { ok: false } }, now);
    expect(result.find((item) => item.id === key)).toMatchObject({ tone: "amber", meaning: "No se pudo comprobar", unavailable: true });
    expect(redStatusCount(result)).toBe(0);
    expect(result.filter((item) => item.unavailable)).toHaveLength(1);
  });
});
