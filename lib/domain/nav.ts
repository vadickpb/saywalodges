export type NavIcon = "home" | "calendar" | "bookings" | "wallet" | "settings" | "quote" | "guests" | "rates" | "web" | "whatsapp" | "messages" | "channels" | "activity";
export type NavRoute = {
  href: string;
  label: string;
  icon: NavIcon;
  ownerOnly?: boolean;
  anchor?: string;
  hub?: { title: string; description: string };
};
export type NavSection = {
  id: string;
  label: string;
  href: string;
  icon: NavIcon;
  routes: NavRoute[];
};

export const NAV_SECTIONS: readonly NavSection[] = [
  { id: "today", label: "Hoy", href: "/app", icon: "home", routes: [{ href: "/app", label: "Hoy", icon: "home" }] },
  { id: "calendar", label: "Calendario", href: "/app/calendar", icon: "calendar", routes: [{ href: "/app/calendar", label: "Calendario", icon: "calendar" }] },
  { id: "bookings", label: "Reservas", href: "/app/bookings", icon: "bookings", routes: [
    { href: "/app/bookings", label: "Reservas", icon: "bookings" },
    { href: "/app/quotes", label: "Cotizar", icon: "quote" },
    { href: "/app/guests", label: "Huéspedes", icon: "guests" },
  ] },
  { id: "money", label: "Dinero", href: "/app/finance", icon: "wallet", routes: [
    { href: "/app/finance", label: "Finanzas", icon: "wallet" },
    { href: "/app/rates", label: "Tarifas", icon: "rates" },
  ] },
  { id: "settings", label: "Ajustes", href: "/app/settings", icon: "settings", routes: [
    { href: "/app/settings/estado", label: "Estado del sistema", icon: "activity", ownerOnly: true, hub: { title: "Estado del sistema", description: "Revisa qué funciona y qué necesitas configurar." } },
    { href: "/app/site", label: "Mi web", icon: "web", hub: { title: "Mi web", description: "Personaliza tu sitio, fotos y alojamientos." } },
    { href: "/app/calendar/feeds", label: "Canales (Airbnb/Booking)", icon: "channels", ownerOnly: true, hub: { title: "Canales (Airbnb/Booking)", description: "Conecta y sincroniza tus calendarios externos." } },
    { href: "/app/settings/messages", label: "Mensajes", icon: "messages", ownerOnly: true, hub: { title: "Mensajes para huéspedes", description: "Prepara la bienvenida, las reglas y la salida." } },
    { href: "/app/whatsapp", label: "WhatsApp", icon: "whatsapp", hub: { title: "WhatsApp", description: "Consulta tus mensajes y conversaciones." } },
    { href: "/app/settings/whatsapp", label: "Reglas WhatsApp", icon: "whatsapp", ownerOnly: true },
    { href: "/app/settings", label: "Cuentas de cobro", icon: "wallet", ownerOnly: true, anchor: "payment-accounts", hub: { title: "Cuentas de cobro", description: "Administra dónde recibes los pagos de tus huéspedes." } },
  ] },
];

function matches(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/app" && pathname.startsWith(`${href}/`));
}

export function visibleSections(hiddenHrefs: readonly string[] = [], isOwner = true): NavSection[] {
  return NAV_SECTIONS.flatMap((section) => {
    const routes = section.routes.filter((route) => (!route.ownerOnly || isOwner) && !hiddenHrefs.some((hidden) => matches(route.href, hidden)));
    if (!routes.length) return [];
    return [{ ...section, routes, href: routes.find((route) => route.href === section.href)?.href ?? routes[0].href }];
  });
}

// Resolve ownership before filtering: a hidden feeds route must never fall back to Calendario.
function activeMatch(pathname: string) {
  return NAV_SECTIONS.flatMap((section) => section.routes.map((route) => ({ section, route })))
    .filter(({ route }) => matches(pathname, route.href))
    .sort((a, b) => b.route.href.length - a.route.href.length)[0];
}

export function activeSection(pathname: string, hiddenHrefs: readonly string[] = [], isOwner = true): NavSection | undefined {
  const match = activeMatch(pathname);
  if (!match) return undefined;
  if (hiddenHrefs.some((hidden) => matches(pathname, hidden))) return undefined;
  // Staff can still open the settings hub and owner-only notices, with only usable tabs shown.
  return visibleSections(hiddenHrefs, isOwner).find((section) => section.id === match.section.id && (
    section.routes.some((route) => route.href === match.route.href) || (!isOwner && match.route.ownerOnly)
  ));
}

export function activeTab(pathname: string, hiddenHrefs: readonly string[] = [], isOwner = true): NavRoute | undefined {
  const match = activeMatch(pathname);
  return activeSection(pathname, hiddenHrefs, isOwner)?.routes.find((route) => route.href === match?.route.href);
}

/** Card visibility only; each destination keeps its existing server authorization. */
export function settingsHubRoutes(isOwner: boolean, hiddenHrefs: readonly string[] = []): NavRoute[] {
  const routes = visibleSections(hiddenHrefs, isOwner).find((section) => section.id === "settings")?.routes ?? [];
  return routes.filter((route) => route.hub);
}

export function routeHref(route: NavRoute): string {
  return route.anchor ? `${route.href}#${route.anchor}` : route.href;
}
