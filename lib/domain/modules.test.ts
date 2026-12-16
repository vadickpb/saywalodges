import { describe, expect, it } from "vitest";
import { isModuleEnabled, parseDisabledModules, MODULE_NAV_HREFS } from "./modules";

describe("parseDisabledModules", () => {
  it("can disable the floating assistant without navigation links", () => {
    const parsed = parseDisabledModules("assistant");
    expect(parsed.ok && isModuleEnabled(parsed.disabled, "assistant")).toBe(false);
    expect(MODULE_NAV_HREFS.assistant).toEqual([]);
  });
  it("is empty by default: every module on", () => {
    for (const raw of [undefined, null, "", "  ", ","]) {
      const r = parseDisabledModules(raw);
      expect(r.ok && r.disabled.size).toBe(0);
    }
  });
  it("parses names ignoring case and spaces", () => {
    const r = parseDisabledModules(" Finance, whatsapp ");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(isModuleEnabled(r.disabled, "finance")).toBe(false);
      expect(isModuleEnabled(r.disabled, "whatsapp")).toBe(false);
      expect(isModuleEnabled(r.disabled, "guide")).toBe(true);
    }
  });
  it("rejects unknown names", () => {
    expect(parseDisabledModules("finanzas")).toEqual({ ok: false, unknown: ["finanzas"] });
  });
});
