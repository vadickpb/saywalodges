import { z } from "zod";
import { addDays, dayOfWeek } from "../dates";
import { answer, type AssistantAnswer, type AssistantCard } from "./messages";
import { MAX_ASSISTANT_ITEMS } from "./privacy";

export const quickIntentSchema = z.enum([
  "today",
  "tomorrow",
  "week",
  "balances",
  "reminders",
  "new_booking",
]);
export type QuickIntent = z.infer<typeof quickIntentSchema>;
export const QUICK_INTENTS: { id: QuickIntent; label: string }[] = [
  { id: "today", label: "¿Qué hay hoy?" },
  { id: "tomorrow", label: "Llegadas y salidas de mañana" },
  { id: "week", label: "Esta semana" },
  { id: "balances", label: "¿Quién me debe?" },
  { id: "reminders", label: "Recordatorios" },
  { id: "new_booking", label: "Registrar una reserva" },
];

export function intentRange(intent: QuickIntent, today: string) {
  if (intent === "tomorrow") {
    return { from: addDays(today, 1), to: addDays(today, 1) };
  }
  if (intent === "week") {
    const from = addDays(today, -((dayOfWeek(today) + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  return { from: today, to: intent === "reminders" ? addDays(today, 6) : today };
}

export function boundedAnswer(text: string, cards: AssistantCard[]): AssistantAnswer {
  const extra = cards.length - MAX_ASSISTANT_ITEMS;
  return {
    text: extra > 0 ? `${text} Se muestran ${MAX_ASSISTANT_ITEMS}, y ${extra} más.` : text,
    cards: cards.slice(0, MAX_ASSISTANT_ITEMS),
  };
}

const bookingHelp = [
  "Abre el calendario y selecciona las fechas para registrar una reserva.",
  "Si tienes IA activa, también puedes escribir:",
  "«Registra a Ana del 31 de enero al 2 de febrero en la cabaña 1, 2 huéspedes, pagó 200 por Yape».",
  "Revisarás una tarjeta antes de guardar.",
].join(" ");

export function buildQuickAnswer(
  intent: QuickIntent,
  cards: AssistantCard[],
  reminders: string[] = [],
): AssistantAnswer {
  if (intent === "new_booking") {
    return answer(bookingHelp);
  }
  if (intent === "reminders") {
    if (!reminders.length) {
      return answer("No tienes recordatorios para los próximos 7 días.");
    }
    const extra = reminders.length - MAX_ASSISTANT_ITEMS;
    const lines = reminders.slice(0, MAX_ASSISTANT_ITEMS);
    if (extra > 0) {
      lines.push(`y ${extra} más.`);
    }
    return answer(`Recordatorios de los próximos 7 días:\n${lines.join("\n")}`);
  }
  if (intent === "balances") {
    const text = cards.length
      ? `${cards.length} reserva(s) con saldo pendiente (salida desde hace 60 días o futura).`
      : "No hay saldos pendientes en reservas directas confirmadas con salida desde hace 60 días o futura.";
    return boundedAnswer(text, cards);
  }
  const period = intent === "today" ? "hoy" : intent === "tomorrow" ? "mañana" : "esta semana";
  const text = cards.length
    ? `${cards.length} estadía(s) con llegada, salida o alojamiento ${period}.`
    : "No hay llegadas, salidas ni huéspedes alojados en ese período.";
  return boundedAnswer(text, cards);
}
