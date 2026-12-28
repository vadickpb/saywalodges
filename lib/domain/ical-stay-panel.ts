import type { CalendarBlock } from "./calendar";
import { needsReview, stayKind } from "./stay-kind";
import { stayKindDictionary } from "@/dictionaries/stay-kind";

/** Feed summaries are not persisted. Missing codes must never be presented as confirmed reservations. */
export function icalStayPanel(block: CalendarBlock) {
  if (block.source !== "ical") return null;
  const channel = block.channel === "airbnb" ? "Airbnb" : block.channel === "booking" ? "Booking"
    : block.channel === "vrbo" ? "Vrbo" : "otro canal";
  const code = block.stay?.refCode ?? null;
  const last4 = block.stay?.phoneLast4;
  const title = block.stay?.name?.trim() || (block.icalBlocked ? `Bloqueo de ${channel}` : block.channel === "airbnb" && !code
    ? "Bloqueo de Airbnb (sin código de reserva)"
    : !code ? `Reserva o bloqueo de ${channel} (sin código)` : `Reserva de ${channel}`);
  const note = block.channel === "airbnb"
    ? "Airbnb solo comparte fechas, el código y los últimos 4 dígitos del teléfono. "
      + "Escribe aquí el nombre y los datos del huésped (se guardan en este panel, no en Airbnb)."
    : `${channel === "otro canal" ? "El canal" : channel} comparte las fechas; los datos disponibles dependen del feed. `
      + "Escribe aquí el nombre y los datos del huésped (se guardan en este panel, no en el canal).";
  return {
    review: needsReview(stayKind(block), block.stay?.note) ? stayKindDictionary.es.reviewHint : null,
    title, code, phone: last4 && /^\d{4}$/.test(last4) ? `…${last4}` : null, note,
    readOnly: `Se actualiza sola desde ${channel}. Para cambiarla, hazlo allí.`,
  };
}
