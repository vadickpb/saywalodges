import { describe, expect, it } from "vitest";
import { icalStayPanel } from "./ical-stay-panel";
import type { CalendarBlock, CalendarChannel } from "./calendar";
import { EMPTY_STAY } from "./stay-details";

const block: CalendarBlock = {
  id: "block", unitId: "unit", source: "ical", channel: "airbnb", start: "2026-12-31", end: "2027-01-02",
  note: null, derived: false, stay: { ...EMPTY_STAY, refCode: "HMABC12345", phoneLast4: "0123" },
};
describe("iCal stay panel", () => {
  it.each<[CalendarChannel, string]>([
    ["airbnb", "Airbnb"], ["booking", "Booking"], ["vrbo", "Vrbo"], ["other", "otro canal"],
  ])("labels %s without inventing guest data", (channel, label) => {
    const panel = icalStayPanel({ ...block, channel });
    expect(panel?.title).toBe(`Reserva de ${label}`);
    expect(panel?.code).toBe("HMABC12345");
    if (channel !== "airbnb") {
      expect(icalStayPanel({ ...block, channel, stay: EMPTY_STAY })?.title)
        .toBe(`Reserva o bloqueo de ${label} (sin código)`);
    }
    expect(panel?.phone).toBe("…0123");
    expect(panel?.readOnly).toBe(`Se actualiza sola desde ${label}. Para cambiarla, hazlo allí.`);
    expect(panel?.note).toContain("se guardan en este panel");
    expect(icalStayPanel({ ...block, channel, stay: { ...EMPTY_STAY, name: "Ana Pérez" } })?.title).toBe("Ana Pérez");
  });
  it("identifies Airbnb blocks without a code using the available evidence", () => {
    const panel = icalStayPanel({ ...block, stay: EMPTY_STAY });
    expect(panel?.title).toBe("Bloqueo de Airbnb (sin código de reserva)");
    expect(panel?.code).toBeNull();
    expect(panel?.phone).toBeNull();
    expect(panel?.note).toContain("Airbnb solo comparte fechas, el código y los últimos 4 dígitos del teléfono.");
    expect(panel?.note).toContain("no en Airbnb");
  });
  it("hides invalid partial phone data, handles missing stays and leaves other blocks alone", () => {
    expect(icalStayPanel({ ...block, stay: { ...EMPTY_STAY, phoneLast4: "123" } })?.phone).toBeNull();
    expect(icalStayPanel({ ...block, stay: null, channel: null })?.title).toBe("Reserva o bloqueo de otro canal (sin código)");
    expect(icalStayPanel({ ...block, source: "booking" })).toBeNull();
    expect(icalStayPanel({ ...block, source: "manual" })).toBeNull();
  });
});
