import { describe, expect, it } from "vitest";
import { detectImportFileKind } from "./import-file-kind";

describe("detectImportFileKind", () => {
  it.each(["\uFEFFFecha,Tipo,Código de confirmación,Monto", '\uFEFF"Date","Confirmation code","Amount"', "fecha;tipo;código de confirmación;monto"])("recognizes Airbnb before movements: %s", (line) => {
    expect(detectImportFileKind(line)).toBe("airbnb");
  });
  it("recognizes the movements template", () => { expect(detectImportFileKind("fecha,tipo,categoria,monto,moneda\n2026-12-23,gasto")).toBe("movements"); });
  it.each(["", "unknown,headers", "fecha,tipo,descripcion"])("rejects unknown or empty headers", (line) => { expect(detectImportFileKind(line)).toBe("unknown"); });
});
