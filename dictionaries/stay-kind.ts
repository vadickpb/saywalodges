export const stayKindDictionary = {
  es: {
    reason: "Motivo (opcional)", noReason: "Sin motivo",
    reasons: { personal: "Uso personal", maintenance: "Mantenimiento" },
    blocked: "Bloqueado", unavailable: "no disponible",
    occupancy: (stays: number, days: number, closed: number) =>
      `${stays} de ${days} noches con estadía${closed > 0 ? ` · ${closed} ${closed === 1 ? "bloqueada" : "bloqueadas"}` : ""}`,
    review: (count: number) => count === 1
      ? "1 fecha importada por revisar: ¿reserva o bloqueo? (próximos 30 días)"
      : `${count} fechas importadas por revisar: ¿reserva o bloqueo? (próximos 30 días)`,
    reviewHint: "El canal no dice si es una reserva o un bloqueo. Si es una reserva, escribe el nombre; si no, deja una nota. Las fechas siguen ocupadas.",
  },
  en: {
    reason: "Reason (optional)", noReason: "No reason",
    reasons: { personal: "Personal use", maintenance: "Maintenance" },
    blocked: "Blocked", unavailable: "not available",
    occupancy: (stays: number, days: number, closed: number) =>
      `${stays} of ${days} nights with a stay${closed > 0 ? ` · ${closed} blocked` : ""}`,
    review: (count: number) => count === 1
      ? "1 imported date range to review: reservation or block? (next 30 days)"
      : `${count} imported date ranges to review: reservation or block? (next 30 days)`,
    reviewHint: "The channel does not say whether this is a reservation or a block. If it is a reservation, enter the name; if not, leave a note. The dates stay occupied.",
  },
};
