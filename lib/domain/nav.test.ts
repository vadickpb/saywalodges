import { describe, expect, it } from "vitest";
import { activeSection, activeTab, NAV_SECTIONS, routeHref, settingsHubRoutes, visibleSections } from "./nav";
import { MODULE_NAV_HREFS } from "./modules";

describe("dashboard navigation", () => {
  for (const section of NAV_SECTIONS) {
    for (const route of section.routes) {
      it(`selects ${section.label} / ${route.label} on ${route.href}`, () => {
        expect(activeSection(route.href)?.id).toBe(section.id);
        expect(activeTab(route.href)?.href).toBe(route.href);
      });
    }
  }

  it.each([
    ["/app/calendar/feeds/new", "settings", "/app/calendar/feeds"],
    ["/app/calendar/unit", "calendar", "/app/calendar"],
    ["/app/rates/simulator", "money", "/app/rates"],
    ["/app/site/photos", "settings", "/app/site"],
    ["/app/bookings/123", "bookings", "/app/bookings"],
    ["/app/settings/whatsapp/rules", "settings", "/app/settings/whatsapp"],
  ])("uses the longest route prefix for %s", (path, section, tab) => {
    expect(activeSection(path)?.id).toBe(section);
    expect(activeTab(path)?.href).toBe(tab);
  });

  it("matches Hoy exactly and respects path segment boundaries", () => {
    expect(activeSection("/app")?.id).toBe("today");
    for (const path of ["/app/unknown", "/app/bookings-other", "/application", "/"]) {
      expect(activeSection(path)).toBeUndefined();
      expect(activeTab(path)).toBeUndefined();
    }
  });

  it("keeps the same five sections in product order", () => {
    expect(visibleSections().map((section) => section.label)).toEqual(["Hoy", "Calendario", "Reservas", "Dinero", "Ajustes"]);
  });

  it("uses the first visible route when the main route is hidden", () => {
    const hidden = MODULE_NAV_HREFS.finance;
    const money = visibleSections(hidden).find((section) => section.id === "money");
    expect(money?.href).toBe("/app/rates");
    expect(money?.routes.map((route) => route.label)).toEqual(["Tarifas"]);
    expect(activeSection("/app/rates/simulator", hidden)?.href).toBe("/app/rates");
    expect(activeTab("/app/finance", hidden)).toBeUndefined();
  });

  it("removes empty sections", () => {
    expect(visibleSections(["/app/finance", "/app/rates"]).some((section) => section.id === "money")).toBe(false);
    expect(visibleSections(NAV_SECTIONS.flatMap((section) => section.routes.map((route) => route.href)))).toEqual([]);
  });

  it("hides disabled module routes in tabs and hub metadata", () => {
    const hidden = [...MODULE_NAV_HREFS.whatsapp, ...MODULE_NAV_HREFS.crm];
    const routes = visibleSections(hidden).flatMap((section) => section.routes);
    expect(routes.some((route) => hidden.includes(route.href))).toBe(false);
    expect(routes.filter((route) => route.hub).map((route) => route.hub?.title)).not.toContain("WhatsApp");
  });

  it("does not reassign a hidden route to a less specific parent", () => {
    const hidden = ["/app/calendar/feeds"];
    expect(activeSection("/app/calendar/feeds", hidden)).toBeUndefined();
    expect(activeTab("/app/calendar/feeds/new", hidden)).toBeUndefined();
    expect(activeSection("/app/calendar", hidden)?.id).toBe("calendar");
  });

  it("shows only usable hub cards to staff and preserves the payment anchor for owners", () => {
    expect(settingsHubRoutes(false).map((route) => route.label)).toEqual(["Mi web", "WhatsApp"]);
    expect(settingsHubRoutes(true)).toHaveLength(6);
    expect(settingsHubRoutes(true).find((route) => route.href === "/app/settings/estado")?.ownerOnly).toBe(true);
    expect(activeTab("/app/settings/estado")?.label).toBe("Estado del sistema");
    expect(activeTab("/app/settings/estado")?.icon).toBe("activity");
    expect(settingsHubRoutes(true).find((route) => route.href === "/app/settings")?.anchor).toBe("payment-accounts");
    expect(settingsHubRoutes(false, MODULE_NAV_HREFS.whatsapp).map((route) => route.label)).toEqual(["Mi web"]);
  });

  it("filters owner-only routes from staff tabs and cards using the same visibility rules", () => {
    const sections = visibleSections([], false);
    const settings = sections.find((section) => section.id === "settings");
    expect(settings?.routes.map((route) => route.label)).toEqual(["Mi web", "WhatsApp"]);
    expect(sections.flatMap((section) => section.routes).every((route) => !route.ownerOnly)).toBe(true);
    expect(settingsHubRoutes(false).every((route) => !route.ownerOnly)).toBe(true);
    for (const route of NAV_SECTIONS.flatMap((section) => section.routes).filter((route) => route.ownerOnly)) {
      expect(activeTab(route.href, [], false)).toBeUndefined();
    }
    expect(activeSection("/app/settings", [], false)?.routes).toEqual(settings?.routes);
  });

  it("uses the first visible section route for staff and combines role and module filters", () => {
    expect(visibleSections([], false).find((section) => section.id === "settings")?.href).toBe("/app/site");
    const hidden = ["/app/site", ...MODULE_NAV_HREFS.whatsapp];
    expect(visibleSections(["/app/site"], false).find((section) => section.id === "settings")?.href).toBe("/app/whatsapp");
    expect(visibleSections(hidden, false).some((section) => section.id === "settings")).toBe(false);
    expect(settingsHubRoutes(false, hidden)).toEqual([]);
    expect(activeSection("/app/whatsapp", hidden, false)).toBeUndefined();
    expect(activeSection("/app/site/photos", [], false)?.href).toBe("/app/site");
  });

  it("links the accounts tab to the payment section without changing pathname matching", () => {
    const tab = activeTab("/app/settings");
    expect(tab).toBeDefined();
    if (tab) expect(routeHref(tab)).toBe("/app/settings#payment-accounts");
    const site = activeTab("/app/site/photos");
    if (site) expect(routeHref(site)).toBe("/app/site");
  });

  it("hides children but preserves siblings when filtering a prefix", () => {
    const settings = visibleSections(["/app/settings"]).find((section) => section.id === "settings");
    expect(settings?.href).toBe("/app/site");
    expect(settings?.routes.map((route) => route.href)).not.toContain("/app/settings/messages");
    expect(visibleSections(["/app/site/guide"]).find((section) => section.id === "settings")?.routes.some((route) => route.href === "/app/site")).toBe(true);
  });
});
