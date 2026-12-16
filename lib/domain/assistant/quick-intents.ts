import { z } from "zod";
import { addDays, dayOfWeek } from "../dates";
import { answer, type AssistantAnswer, type AssistantCard } from "./messages";

export const quickIntentSchema = z.enum(["today", "tomorrow", "week", "balances", "reminders", "new_booking"]);
export type QuickIntent = z.infer<typeof quickIntentSchema>;
export const QUICK_INTENTS: { id: QuickIntent; label: string }[] = [
  { id: "today", label: "¿Qué hay hoy?" }, { id: "tomorrow", label: "Llegadas y salidas de mañana" },
  { id: "week", label: "Esta semana" }, { id: "balances", label: "¿Quién me debe?" },
  { id: "reminders", label: "Recordatorios" }, { id: "new_booking", label: "Registrar una reserva" },
];
export function intentRange(intent: QuickIntent, today: string) {
  if (intent === "tomorrow") return { from: addDays(today, 1), to: addDays(today, 1) };
  if (intent === "week") {
    const from = addDays(today, -((dayOfWeek(today) + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  return { from: today, to: intent === "reminders" ? addDays(today, 6) : today };
}
export function buildQuickAnswer(intent: QuickIntent, cards: AssistantCard[], reminders: string[] = []): AssistantAnswer {
  if (intent === "new_booking") return answer("Abre el calendario y selecciona las fechas para registrar una reserva. Si tienes IA activa, también puedes escribir: «Registra a Ana del 31 de enero al 2 de febrero en la cabaña 1, 2 huéspedes, pagó 200 por Yape». Revisarás una tarjeta antes de guardar.");
  if (intent === "reminders") return answer(reminders.length ? `Recordatorios de los próximos 7 días:\n${reminders.join("\n")}` : "No tienes recordatorios para los próximos 7 días.");
  if (intent === "balances") return { text: cards.length ? `${cards.length} reserva(s) con saldo pendiente.` : "No hay saldos pendientes en reservas directas confirmadas.", cards };
  return { text: cards.length ? `${cards.length} estadía(s) con llegada, salida o alojamiento ${intent === "today" ? "hoy" : intent === "tomorrow" ? "mañana" : "esta semana"}.` : "No hay llegadas, salidas ni huéspedes alojados en ese período.", cards };
}
