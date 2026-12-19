export type StatusTone = "green" | "amber" | "red" | "gray";
export type StatusRow = { id: string; title: string; tone: StatusTone; meaning: string; steps: string[]; href?: string; unavailable?: boolean };
export type Check<T> = { ok: true; data: T } | { ok: false };
export type EmailStatus = { mode: "resend" } | { mode: "simulate" } | { mode: "disabled"; reason: "missing_api_key" | "invalid_from" | "invalid_reply_to" | "simulate_in_production" };
export type FeedStatus = { id: string; channel: string; unitName: string; created_at: string; last_synced_at: string | null; last_error: string | null };
export type SystemStatusInput = {
  email: Check<EmailStatus>;
  feeds: Check<FeedStatus[]>;
  conflicts: Check<number>;
  whatsapp: Check<boolean>;
  payments: Check<boolean>;
  site: Check<{ published: boolean; url: string | null } | null>;
};
export const STATUS_LABELS: Record<StatusTone, string> = { green: "Funciona", amber: "Atención", red: "No funciona", gray: "No configurado (opcional)" };
const EMAIL_STEPS = [
  "Vercel → proyecto de tu alojamiento → Settings → Environment Variables: configura RESEND_API_KEY como Sensitive y EMAIL_FROM con el formato Nombre <correo@dominio-verificado>.",
  "Resend → Domains: comprueba que el dominio aparezca como Verified.",
  "Vercel → Deployments → último despliegue → Redeploy.",
];
const EMAIL_REASONS = {
  missing_api_key: "Tus huéspedes no reciben correos porque falta configurar Resend.",
  invalid_from: "Tus huéspedes no reciben correos porque el remitente no tiene un formato válido.",
  invalid_reply_to: "Tus huéspedes no reciben correos porque la dirección de respuesta no es válida.",
  simulate_in_production: "Tus huéspedes no reciben correos porque está activada la simulación en producción.",
};
const FEED_ERRORS: Record<string, string> = {
  URL: "El enlace del calendario no está permitido.", NETWORK: "No se pudo descargar el calendario.",
  SIZE: "El calendario supera el tamaño permitido.", FORMAT: "El formato del calendario no es válido.",
};
const FEED_STEPS = ["Revisa el enlace iCal en Ajustes → Canales.", "Si todos están viejos, el sincronizador automático no corre: revisa GitHub → Actions → Scheduled crons y los secrets CRON_URL / CRON_SECRET."];
function unavailable(id: string, title: string): StatusRow {
  return { id, title, tone: "amber", unavailable: true, meaning: "No se pudo comprobar", steps: ["Actualiza esta página; si sigue igual, pide al administrador que revise Vercel → Logs."] };
}
export function evaluateSystemStatus(input: SystemStatusInput, now: number): StatusRow[] {
  const rows: StatusRow[] = [];
  const email = input.email;
  rows.push(!email.ok ? unavailable("email", "Correo") : {
    id: "email", title: "Correo", tone: email.data.mode === "disabled" ? "red" : email.data.mode === "simulate" ? "amber" : "green",
    meaning: email.data.mode === "disabled" ? EMAIL_REASONS[email.data.reason] : email.data.mode === "simulate" ? "Los correos se simulan y no llegan a tus huéspedes." : "El correo está configurado para enviar; esta comprobación no confirma la entrega.",
    steps: email.data.mode === "resend" ? ["Si no llega un correo, revisa Resend → Logs y que el dominio esté Verified."] : [...EMAIL_STEPS, ...(email.data.mode === "simulate" || email.data.reason === "simulate_in_production" ? ["En esas variables cambia EMAIL_MODE a resend y vuelve a desplegar."] : []), ...(email.data.mode === "disabled" && email.data.reason === "invalid_reply_to" ? ["Corrige EMAIL_REPLY_TO con una dirección de correo válida y vuelve a desplegar."] : [])],
  });
  if (!input.feeds.ok) rows.push(unavailable("feeds", "Sincronización de calendarios (Airbnb/Booking)"));
  else if (!input.feeds.data.length) rows.push({ id: "feeds", title: "Sincronización de calendarios (Airbnb/Booking)", tone: "gray", meaning: "No hay calendarios externos conectados para importar reservas.", steps: [FEED_STEPS[0]], href: "/app/calendar/feeds" });
  else input.feeds.data.forEach((feed) => {
    const age = feed.last_synced_at ? now - Date.parse(feed.last_synced_at) : Infinity;
    const hasError = feed.last_error !== null;
    const createdAge = now - Date.parse(feed.created_at);
    const awaitingFirstSync = feed.last_synced_at === null && createdAge >= 0 && createdAge < 60 * 60_000;
    const tone = hasError ? "red" : awaitingFirstSync ? "amber" : !Number.isFinite(age) || age < 0 || age >= 6 * 60 * 60_000 ? "red" : age >= 40 * 60_000 ? "amber" : "green";
    const channels: Record<string, string> = { airbnb: "Airbnb", booking: "Booking", vrbo: "Vrbo" };
    const channel = Object.hasOwn(channels, feed.channel) ? channels[feed.channel] : "Canal externo";
    rows.push({ id: `feed-${feed.id}`, title: `Sincronización de calendarios · ${channel} · ${feed.unitName}`, tone,
      meaning: hasError ? (Object.hasOwn(FEED_ERRORS, feed.last_error ?? "") ? FEED_ERRORS[feed.last_error ?? ""] : "No se pudo importar el calendario.") : awaitingFirstSync ? "Esperando la primera sincronización" : tone === "green" ? "Las reservas del canal se han actualizado en los últimos 40 minutos." : tone === "amber" ? "Las reservas del canal llevan más de 40 minutos sin actualizarse." : "Las reservas del canal no se están actualizando; podrías ofrecer noches ya ocupadas.",
      steps: FEED_STEPS, href: "/app/calendar/feeds" });
  });
  rows.push(!input.conflicts.ok ? unavailable("conflicts", "Conflictos de calendario") : { id: "conflicts", title: "Conflictos de calendario", tone: input.conflicts.data > 0 ? "amber" : "green", meaning: input.conflicts.data > 0 ? `Hay ${input.conflicts.data} conflictos entre fechas ocupadas que debes revisar.` : "No hay conflictos pendientes entre los calendarios.", steps: ["Abre Ajustes → Canales y revisa las fechas de cada conflicto."], href: "/app/calendar/feeds" });
  rows.push(!input.whatsapp.ok ? unavailable("whatsapp", "WhatsApp") : { id: "whatsapp", title: "WhatsApp", tone: input.whatsapp.data ? "green" : "gray", meaning: input.whatsapp.data ? "WhatsApp está configurado para enviar mensajes automáticos." : "Opcional, no configurado: no se envían mensajes automáticos por WhatsApp.", steps: ["Para activarlo, pide al administrador configurar WHATSAPP_MODE, WHATSAPP_ACCESS_TOKEN (Sensitive), WHATSAPP_PHONE_NUMBER_ID y WHATSAPP_API_VERSION en Vercel → Settings → Environment Variables y hacer Redeploy."], href: "/app/settings/whatsapp" });
  rows.push(!input.payments.ok ? unavailable("payments", "Cuentas de cobro") : { id: "payments", title: "Cuentas de cobro", tone: input.payments.data ? "green" : "red", meaning: input.payments.data ? "Tus huéspedes pueden ver dónde pagar." : "Tus huéspedes no ven dónde pagar.", steps: ["Abre Ajustes → Cuentas de cobro, agrega una cuenta y déjala activa."], href: "/app/settings#payment-accounts" });
  const site = input.site;
  rows.push(!site.ok ? unavailable("site", "Web pública") : { id: "site", title: "Web pública", tone: site.data?.published && site.data.url ? "green" : "amber", meaning: site.data?.published && site.data.url ? "Tu web está publicada para recibir reservas directas." : "Tu web todavía no está publicada con un dominio o subdominio.", steps: ["Abre Ajustes → Mi web; revisa el dominio y publica tu sitio."], href: site.data?.published && site.data.url ? site.data.url : "/app/site" });
  return rows;
}
export function redStatusCount(rows: StatusRow[]): number { return rows.filter((row) => row.tone === "red").length; }
