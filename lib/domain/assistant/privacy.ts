/** Free-form tool data may contain contact details even in a unit name or reminder note. IDs stay intact. */
export function privateToolText(text: string): string {
  return text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[correo omitido]")
    .replace(/\+?\d[\d ()-]{6,}\d/g, "[teléfono omitido]");
}
export function toolResultJSON(value: unknown): string {
  return JSON.stringify(value, (key, item: unknown) => typeof item === "string" && ["name", "unit", "note"].includes(key) ? privateToolText(item) : item);
}
