import { describe, expect, it } from "vitest";
import { isSmallTalk, looksLikeNoise, normalizeText, routeQuickIntent } from "./router";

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
  ])("routes %s to %s", (text, intent) => {
    expect(routeQuickIntent(text)).toBe(intent);
  });
  it.each([
    "cuanto cuesta una noche", "precio de hoy", "registra a Ana hoy en cabaña 2",
    "no quiero recordatorios", "hoy quiero cancelar", "reserva para mañana", "hola", "asdfgh",
  ])("leaves contextual requests alone: %s", (text) => {
    expect(routeQuickIntent(text)).toBeNull();
  });
  it.each(["hola", "buenas", "gracias", "ok", "chau", "¡Buenos días!"])("recognizes small talk: %s", (text) => {
    expect(isSmallTalk(text)).toBe(true);
  });
  it.each(["hola quien llega", "gracias por la reserva de Ana", "ok registra una reserva"])(
    "preserves real requests after greetings: %s", (text) => expect(isSmallTalk(text)).toBe(false),
  );
  it.each(["12345", "!!!", "aaaa", "zzzzzz", "bcdfg", "asdfgh", "zxcvbnm", "qwrtypsdf"])(
    "recognizes noise: %s", (text) => expect(looksLikeNoise(text)).toBe(true),
  );
  it.each(["hola", "ok", "hoy", "lunes", "cabaña 2", "Ana", "yape", "HM12345", "22 dic", "Cristina"])(
    "does not mistake ordinary text for noise: %s", (text) => expect(looksLikeNoise(text)).toBe(false),
  );
});
