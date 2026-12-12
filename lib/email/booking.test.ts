import { describe, it, expect } from "vitest";
import { bookingEvents } from "./content";
import { renderEmail } from "./render";
import { DEFAULT_BRAND } from "./config";

describe("booking email templates", () => {
  for (const lang of ["es", "en"] as const) for (const event of bookingEvents) {
    it(`renders ${event} in ${lang} with the installation brand and escaped input`, () => {
      const result = renderEmail({template:"booking", lang, props:{event,unit:'<script>Casa</script>',
        checkIn:"2026-12-24",checkOut:"2026-12-26",instructions:"Door code: 1234"}}, {...DEFAULT_BRAND,name:"Lodge X"});
      expect(result.subject).toContain("Lodge X");
      expect(result.text).toContain("2026-12-24");
      expect(result.html).not.toContain("<script>");
      expect(result.text).toContain(lang === "es" ? "Llegada" : "Check-in");
      expect(result.text.includes("Door code")).toBe(event === "arrival");
    });
  }
  it("requires actual arrival instructions", () => {
    expect(() => renderEmail({template:"booking",lang:"en",props:{event:"arrival",unit:"Casa",checkIn:"2026-12-24",checkOut:"2026-12-26"}})).toThrow();
  });
});

describe("owner digest template (SD-1138)", () => {
  const props = {
    date: "2026-12-14",
    arrivals: [{ date: "2026-12-14", unit: "Casa <b>1</b>", name: "Ana\nPérez", phone: "+51 999 111 222", guests: 2, channel: "direct" }],
    departures: [{ date: "2026-12-15", unit: "Casa 2", name: null, phone: null, guests: null, channel: "airbnb" }],
    reminders: [{ date: "2026-12-14", unit: "Casa 1", name: "Ana", phone: null, note: "Cobrar el saldo" }],
    balances: [{ checkIn: "2026-12-14", checkOut: "2026-12-16", unit: "Casa 1", name: "Ana", currency: "PEN" as const, balanceCents: 15050 }],
  };
  for (const lang of ["es", "en"] as const) {
    it(`renders every section in ${lang}, escaped and without raw line breaks`, () => {
      const r = renderEmail({ template: "ownerDigest", lang, props }, DEFAULT_BRAND);
      expect(r.text).toContain("2026-12-14");
      expect(r.text).toContain(lang === "es" ? "hoy" : "today");
      expect(r.text).toContain(lang === "es" ? "mañana" : "tomorrow");
      expect(r.text).toContain("PEN 150.50");
      expect(r.text).toContain("Airbnb");
      expect(r.text).toContain("Ana Pérez");
      expect(r.text).toContain("Cobrar el saldo");
      expect(r.html).not.toContain("<b>1</b>");
    });
  }
  it("omits sections with nothing in them and rejects malformed items", () => {
    const r = renderEmail({ template: "ownerDigest", lang: "es", props: { ...props, departures: [], reminders: [], balances: [] } }, DEFAULT_BRAND);
    expect(r.text).toContain("Llegadas (1)");
    expect(r.text).not.toContain("Salidas");
    expect(() => renderEmail({ template: "ownerDigest", lang: "es", props: { ...props, balances: [{ ...props.balances[0], balanceCents: 0 }] } }, DEFAULT_BRAND)).toThrow();
  });
});
