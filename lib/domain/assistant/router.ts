import type { QuickIntentId } from "./intent-schema";

export function normalizeText(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

// Match complete requests, rather than keywords inside a longer booking draft or question.
const routes: [QuickIntentId, RegExp][] = [
  ["today", /^(?:(?:que|q) hay |quien(?:es)? (?:llega[n]?|sale[n]?) |llegadas y salidas de |reservas de )?hoy$/],
  ["tomorrow", /^(?:(?:que|q) hay |quien(?:es)? (?:llega[n]?|sale[n]?) |llegadas y salidas de |reservas de )?manana$/],
  ["week", /^(?:(?:que|q) hay |reservas de |llegadas y salidas de )?esta semana$/],
  ["balances", /^(?:quien(?:es)? me debe[n]?|saldos(?: pendientes)?|pagos pendientes|cuanto me deben)$/],
  ["reminders", /^(?:(?:mis|ver) )?recordatorios$/],
  ["new_booking", /^(?:(?:quiero )?registrar (?:una )?reserva|nueva reserva)$/],
];

export function routeQuickIntent(text: string): QuickIntentId | null {
  const normalized = normalizeText(text);
  return routes.find(([, pattern]) => pattern.test(normalized))?.[0] ?? null;
}

export function isSmallTalk(text: string): boolean {
  return /^(?:hola|buenas|buenos dias|buenas tardes|buenas noches|gracias|muchas gracias|ok|chau)$/.test(normalizeText(text));
}

export function looksLikeNoise(text: string): boolean {
  const normalized = normalizeText(text);
  if (!/\p{L}/u.test(normalized)) return true;
  if (/^(\p{L})\1{3,}$/u.test(normalized)) return true;
  // Codes, mixed numbers and multi-word messages need context, so leave them alone.
  if (!/^[a-z]+$/.test(normalized)) return false;
  if (normalized.length >= 5 && !/[aeiou]/.test(normalized)) return true;
  // Five consecutive consonants are rare in ordinary Spanish, including names.
  return /[bcdfghjklmnpqrstvwxyz]{5,}/.test(normalized);
}
