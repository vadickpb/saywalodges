/** Free-form tool data may contain contact details even in a unit name or reminder note. IDs stay intact. */
export function privateToolText(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[correo omitido]")
    .replace(/\+?\d[\d ()-]{6,}\d/g, "[teléfono omitido]");
}
export function toolResultJSON(value: unknown): string {
  return JSON.stringify(value, (key, item: unknown) => {
    if (typeof item === "string" && !unredactedKeys.has(key)) {
      return privateToolText(item);
    }
    return item;
  });
}

// Only machine-defined identifiers, civil dates, enums and amounts bypass contact filtering.
const unredactedKeys = new Set([
  "id",
  "unitId",
  "bookingId",
  "paymentId",
  "checkIn",
  "checkOut",
  "date",
  "from",
  "to",
  "kind",
  "currency",
  "method",
  "agreedTotal",
  "paid",
]);

export const MAX_ASSISTANT_ITEMS = 50;
export function boundToolResult(value: unknown) {
  if (!Array.isArray(value)) {
    return value;
  }
  return {
    items: value.slice(0, MAX_ASSISTANT_ITEMS),
    truncated: value.length > MAX_ASSISTANT_ITEMS,
    total: value.length,
  };
}
