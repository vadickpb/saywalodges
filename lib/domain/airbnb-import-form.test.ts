import { describe, expect, it } from "vitest";
import { airbnbImportDisabledReasons, parseStoredAirbnbMapping } from "./airbnb-import-form";

const UNIT = "11111111-1111-1111-1111-111111111111";
const ready = { listings: ["Anuncio"], mapping: { Anuncio: UNIT }, unitIds: [UNIT], needsFxRate: false, fxRate: "", reservations: 4, pending: false };

describe("Airbnb import readiness", () => {
  it("names every listing without a valid house", () => {
    expect(airbnbImportDisabledReasons({ ...ready, listings: ["Anuncio", "Otro"], mapping: { Anuncio: "foreign" } })).toEqual(["Falta elegir la casa de: Anuncio, Otro"]);
  });
  it("explains missing FX, an empty file and processing independently", () => {
    expect(airbnbImportDisabledReasons({ ...ready, needsFxRate: true, fxRate: "  ", reservations: 0, pending: true })).toEqual([
      "Indica el tipo de cambio (S/ por 1 USD)", "El archivo no tiene reservas para importar", "Procesando…",
    ]);
  });
  it("is ready for pending files without FX and paid files with FX", () => {
    expect(airbnbImportDisabledReasons(ready)).toEqual([]);
    expect(airbnbImportDisabledReasons({ ...ready, needsFxRate: true, fxRate: "3,7" })).toEqual([]);
  });
});

describe("remembered Airbnb mapping", () => {
  it("retains only well-formed ids belonging to the current org", () => {
    expect(parseStoredAirbnbMapping(JSON.stringify({ Anuncio: UNIT, Other: "22222222-2222-2222-2222-222222222222", Broken: false }), [UNIT])).toEqual({ Anuncio: UNIT });
  });
  it("ignores missing, invalid and malformed storage", () => {
    for (const raw of [null, "invalid", "[]", "null"]) expect(parseStoredAirbnbMapping(raw, [UNIT])).toEqual({});
  });
});
