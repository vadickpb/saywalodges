export type NavIcon = "home" | "calendar" | "bookings" | "wallet" | "settings" | "quote" | "guests" | "rates" | "web" | "whatsapp" | "messages" | "channels";
export type NavRoute = {
  href: string;
  label: string;
  icon: NavIcon;
  hub?: { title: string; description: string; anchor?: string; ownerOnly?: boolean };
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
    { href: "/app/site", label: "Mi web", icon: "web", hub: { title: "Mi web", description: "Personaliza tu sitio, fotos y alojamientos." } },
    { href: "/app/calendar/feeds", label: "Canales (Airbnb/Booking)", icon: "channels", hub: { title: "Canales (Airbnb/Booking)", description: "Conecta y sincroniza tus calendarios externos.", ownerOnly: true } },
    { href: "/app/settings/messages", label: "Mensajes", icon: "messages", hub: { title: "Mensajes para huéspedes", description: "Prepara la bienvenida, las reglas y la salida.", ownerOnly: true } },
    { href: "/app/whatsapp", label: "WhatsApp", icon: "whatsapp", hub: { title: "WhatsApp", description: "Consulta tus mensajes y conversaciones." } },
    { href: "/app/settings/whatsapp", label: "Reglas WhatsApp", icon: "whatsapp" },
    { href: "/app/settings", label: "Cuentas de cobro", icon: "wallet", hub: { title: "Cuentas de cobro", description: "Administra dónde recibes los pagos de tus huéspedes.", anchor: "payment-accounts", ownerOnly: true } },
  ] },
];

function matches(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/app" && pathname.startsWith(`${href}/`));
}

export function visibleSections(hiddenHrefs: readonly string[] = []): NavSection[] {
  return NAV_SECTIONS.flatMap((section) => {
    const routes = section.routes.filter((route) => !hiddenHrefs.some((hidden) => matches(route.href, hidden)));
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

export function activeSection(pathname: string, hiddenHrefs: readonly string[] = []): NavSection | undefined {
  const match = activeMatch(pathname);
  if (!match) return undefined;
  return visibleSections(hiddenHrefs).find((section) => section.id === match.section.id && section.routes.some((route) => route.href === match.route.href));
}

export function activeTab(pathname: string, hiddenHrefs: readonly string[] = []): NavRoute | undefined {
  const match = activeMatch(pathname);
  return activeSection(pathname, hiddenHrefs)?.routes.find((route) => route.href === match?.route.href);
}

/** Card visibility only; each destination keeps its existing server authorization. */
export function settingsHubRoutes(isOwner: boolean, hiddenHrefs: readonly string[] = []): NavRoute[] {
  const routes = visibleSections(hiddenHrefs).find((section) => section.id === "settings")?.routes ?? [];
  return routes.filter((route) => route.hub && (!route.hub.ownerOnly || isOwner));
}
