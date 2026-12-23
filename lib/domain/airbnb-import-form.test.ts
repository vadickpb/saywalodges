import { describe, expect, it } from "vitest";
import { airbnbImportDisabledReasons, airbnbMappingToRemember, parseStoredAirbnbMapping } from "./airbnb-import-form";

const UNIT = "11111111-1111-1111-1111-111111111111";
const ready = { listings: ["Anuncio"], mapping: { Anuncio: UNIT }, unitIds: [UNIT], needsFxRate: false, fxRate: "", reservations: 4, pending: false };

describe("Airbnb import readiness", () => {
  it("permits an explicitly recognized empty pending snapshot", () => {
    expect(airbnbImportDisabledReasons({ ...ready, listings: [], reservations: 0, allowEmptySnapshot: true })).toEqual([]);
  });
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
  it("blocks a missing reservation count as an empty file", () => {
    expect(airbnbImportDisabledReasons({ ...ready, reservations: undefined })).toEqual(["El archivo no tiene reservas para importar"]);
  });
});

describe("remembered Airbnb mapping", () => {
  it("keeps at most 200 entries, prioritizing the latest import over valid older choices", () => {
    const old = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`Listing ${i}`, UNIT]));
    const other = "22222222-2222-2222-2222-222222222222";
    const saved = airbnbMappingToRemember({ Latest: other, "Listing 0": other }, { ...old, Deleted: "removed-unit" }, [UNIT, other]);
    expect(Object.keys(saved)).toHaveLength(200);
    expect(saved).toMatchObject({ Latest: other, "Listing 0": other, "Listing 1": UNIT });
    expect(Object.hasOwn(saved, "Deleted")).toBe(false);
    expect(Object.hasOwn(saved, "Listing 204")).toBe(false);
  });
  it("drops remembered choices whose units no longer exist", () => {
    expect(airbnbMappingToRemember({ Current: UNIT }, { Deleted: "removed-unit", Previous: UNIT }, [UNIT])).toEqual({ Current: UNIT, Previous: UNIT });
  });
  it("caps legacy stored mappings before sending the initial preview", () => {
    const raw = JSON.stringify(Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`Listing ${i}`, UNIT])));
    expect(Object.keys(parseStoredAirbnbMapping(raw, [UNIT]))).toHaveLength(200);
  });
  it("retains only well-formed ids belonging to the current org", () => {
    expect(parseStoredAirbnbMapping(JSON.stringify({ Anuncio: UNIT, Other: "22222222-2222-2222-2222-222222222222", Broken: false }), [UNIT])).toEqual({ Anuncio: UNIT });
  });
  it("ignores missing, invalid and malformed storage", () => {
    for (const raw of [null, "invalid", "[]", "null"]) expect(parseStoredAirbnbMapping(raw, [UNIT])).toEqual({});
  });
});
