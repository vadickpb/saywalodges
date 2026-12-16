import { describe, expect, it } from "vitest";
import { isSmallTalk, looksLikeNoise, normalizeText, routeQuickIntent, smallTalkKind } from "./router";

describe("assistant router", () => {
  it("normalizes accents, punctuation, casing and spaces", () => {
    expect(normalizeText("  ¿QUIÉN   llega mañana?! ")).toBe("quien llega manana");
  });
  it.each([
    ["hoy", "today"], ["que hay hoy", "today"], ["q hay hoy", "today"], ["quien llega hoy", "today"],
    ["mañana", "tomorrow"], ["manana", "tomorrow"], ["¿Quién sale mañana?", "tomorrow"],
    ["esta semana", "week"], ["quien me debe", "balances"], ["saldos", "balances"],
    ["pagos pendientes", "balances"], ["cuanto me deben", "balances"], ["recordatorios", "reminders"],
    ["quiero registrar una reserva", "new_booking"], ["nueva reserva", "new_booking"],
    ["Llegadas y salidas de mañana", "tomorrow"],
    ["saldo", "balances"], ["recordatorio", "reminders"], ["la semana", "week"],
    ["qué llega hoy", "today"], ["quién llega hoy", "today"], ["quién me debe plata", "balances"],
    ["me deben", "balances"], ["reservas hoy", "today"], ["qué tengo hoy", "today"],
    ["qué hay para hoy", "today"], ["mañna", "tomorrow"],
  ])("routes %s to %s", (text, intent) => {
    expect(routeQuickIntent(text)).toBe(intent);
    expect(routeQuickIntent(text.normalize("NFD").replace(/\p{M}/gu, ""))).toBe(intent);
  });
  it.each([
    ["ho", "today"], ["hoyy", "today"], ["hoi", "today"],
    ["manan", "tomorrow"], ["mananna", "tomorrow"], ["manano", "tomorrow"],
    ["recordatarios", "reminders"], ["recordatoriios", "reminders"], ["recordatrios", "reminders"],
    ["salds", "balances"], ["salldos", "balances"], ["saldos", "balances"], ["saldus", "balances"],
  ])("tolerates one insertion, deletion or substitution in a single supported word: %s", (text, intent) => {
    expect(routeQuickIntent(text)).toBe(intent);
  });
  it.each([
    "cuanto cuesta una noche", "precio de hoy", "registra a Ana hoy en cabaña 2",
    "no quiero recordatorios", "hoy quiero cancelar", "reserva para mañana", "hola", "asdfgh",
    "hoy no puedo", "hoi no puedo", "mañna llegan", "slds", "hyo", "semna", "recordatoriosssss", "hey", "saludos",
  ])("leaves contextual requests alone: %s", (text) => {
    expect(routeQuickIntent(text)).toBeNull();
  });
  it.each([
    "hola", "buenas", "buen día", "buenos días", "buenas tardes", "buenas noches", "hola buenas",
    "chao", "adiós", "saludos", "hey", "muchas gracias", "gracias", "ok", "listo", "vale", "perfecto", "chau",
  ])("recognizes small talk with or without accents: %s", (text) => {
    expect(isSmallTalk(text)).toBe(true);
    expect(isSmallTalk(text.normalize("NFD").replace(/\p{M}/gu, ""))).toBe(true);
  });
  it.each([
    ["hola buenas", "greeting"], ["muchas gracias", "thanks"], ["adiós", "goodbye"], ["vale", "acknowledgement"],
  ])("classifies %s as %s", (text, kind) => {
    expect(smallTalkKind(text)).toBe(kind);
  });
  it.each(["hola quien llega", "gracias por la reserva de Ana", "ok registra una reserva"])(
    "preserves real requests after greetings: %s", (text) => expect(isSmallTalk(text)).toBe(false),
  );
  it.each([
    "12345", "!!!", "aaaa", "zzzzzz", "bcdfg", "asdfgh", "zxcvbnm", "qwrtypsdf",
    "asdfg asdfg", "jjjjj kkkkk", "qweqwe", "asdasd", "qweqweqwe", "asasas", "asdfg 123",
  ])(
    "recognizes noise: %s", (text) => expect(looksLikeNoise(text)).toBe(true),
  );
  it.each([
    "hola", "ok", "hoy", "lunes", "cabaña 2", "Ana", "yape", "HM12345", "22 dic", "Cristina",
    "Christmas", "Pachamama", "Chinchero", "Ccollcca", "wifi", "xd", "hola asdfg", "jjjjj reserva", "22 dic asdfg",
  ])(
    "does not mistake ordinary text for noise: %s", (text) => expect(looksLikeNoise(text)).toBe(false),
  );
});
