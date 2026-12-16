import type { QuickIntentId } from "./intent-schema";

export function normalizeText(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

// Match complete requests, rather than keywords inside a longer booking draft or question.
const routes: [QuickIntentId, RegExp][] = [
  ["today", /^(?:(?:que|q) (?:hay (?:para )?|llega |tengo )|quien(?:es)? llega[n]? |reservas |reservas de )?hoy$/],
  ["today", /^(?:quien(?:es)? sale[n]? |llegadas y salidas de )hoy$/],
  ["tomorrow", /^(?:(?:que|q) hay |quien(?:es)? (?:llega[n]?|sale[n]?) |llegadas y salidas de |reservas de )?manana$/],
  ["week", /^(?:(?:que|q) hay |reservas de |llegadas y salidas de )?(?:esta|la) semana$/],
  ["balances", /^(?:quien(?:es)? me debe[n]?(?: plata)?|me deben|saldos?(?: pendientes)?|pagos pendientes|cuanto me deben)$/],
  ["reminders", /^(?:(?:mis|ver) )?recordatorios?$/],
  ["new_booking", /^(?:(?:quiero )?registrar (?:una )?reserva|nueva reserva)$/],
];

function withinOneEdit(text: string, target: string): boolean {
  if (Math.abs(text.length - target.length) > 1) return false;
  let left = 0;
  let right = 0;
  let edits = 0;
  while (left < text.length && right < target.length) {
    if (text[left] === target[right]) {
      left++;
      right++;
      continue;
    }
    if (++edits > 1) return false;
    if (text.length >= target.length) left++;
    if (text.length <= target.length) right++;
  }
  return edits + (text.length - left) + (target.length - right) <= 1;
}

const typoWords: [string, QuickIntentId][] = [
  ["hoy", "today"], ["manana", "tomorrow"], ["recordatorios", "reminders"], ["saldos", "balances"],
];

export function routeQuickIntent(text: string): QuickIntentId | null {
  const normalized = normalizeText(text);
  const exact = routes.find(([, pattern]) => pattern.test(normalized))?.[0];
  if (exact) return exact;
  // Known greetings such as hey/saludos must not become hoy/saldos through typo tolerance.
  if (isSmallTalk(normalized)) return null;
  if (!/^[a-z]+$/.test(normalized)) return null;
  return typoWords.find(([word]) => withinOneEdit(normalized, word))?.[1] ?? null;
}

export type SmallTalkKind = "greeting" | "thanks" | "goodbye" | "acknowledgement";
const smallTalk: [SmallTalkKind, RegExp][] = [
  ["greeting", /^(?:hola(?: buenas)?|buenas|buen dia|buenos dias|buenas tardes|buenas noches|saludos|hey)$/],
  ["thanks", /^(?:muchas )?gracias$/],
  ["goodbye", /^(?:chau|chao|adios)$/],
  ["acknowledgement", /^(?:ok|listo|vale|perfecto)$/],
];

export function smallTalkKind(text: string): SmallTalkKind | null {
  return smallTalk.find(([, pattern]) => pattern.test(normalizeText(text)))?.[0] ?? null;
}

export function isSmallTalk(text: string): boolean {
  return smallTalkKind(text) !== null;
}

function isNoiseToken(token: string): boolean {
  if (!/\p{L}/u.test(token)) return true;
  if (/^(\p{L})\1{3,}$/u.test(token)) return true;
  // Preserve booking codes and short words such as wifi and xd.
  if (!/^[a-z]+$/.test(token)) return false;
  if (/^(?:asdfg|qweqwe|asdasd)$/.test(token) || /^([a-z]{2,3})\1{2,}$/.test(token)) return true;
  if (token.length >= 5 && !/[aeiou]/.test(token)) return true;
  // Five consecutive consonants are rare in ordinary Spanish, including names.
  return /[bcdfghjklmnpqrstvwxyz]{5,}/.test(token);
}

export function looksLikeNoise(text: string): boolean {
  return normalizeText(text).split(" ").every(isNoiseToken);
}
