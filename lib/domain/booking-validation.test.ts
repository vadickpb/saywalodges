import { describe, expect, it } from "vitest";
import { z } from "zod";
import { bookingErrorSummary, bookingFailureMessage, bookingFieldErrors, unrenderedBookingErrors } from "./booking-validation";

describe("visible booking errors", () => {
  it("retains every root and repeated field issue", () => {
    const error = new z.ZodError([
      { code: "custom", path: [], message: "Reabre el panel" },
      { code: "custom", path: [], message: "Inténtalo otra vez" },
      { code: "custom", path: ["phone"], message: "Mensaje uno" },
      { code: "custom", path: ["phone"], message: "Mensaje dos" },
    ]);
    const errors = bookingFieldErrors(error);
    expect(errors).toEqual({ _form: "Reabre el panel\nInténtalo otra vez", phone: "Mensaje uno\nMensaje dos" });
    expect(bookingErrorSummary(errors, ["phone"])).toHaveLength(4);
  });
  it("finds root, hidden and future fields without discarding visible errors from the summary", () => {
    const errors = { _form: "Reabre", unitId: "Unidad incorrecta", phone: "Teléfono inválido", future: "Corrige este dato" };
    expect(unrenderedBookingErrors(errors, ["phone"])).toEqual({ _form: "Reabre", unitId: "Unidad incorrecta", future: "Corrige este dato" });
    expect(bookingErrorSummary(errors, ["phone"])).toEqual([
      { field: "_form", message: "Reabre", focusable: false },
      { field: "unitId", message: "Unidad: Unidad incorrecta", focusable: false },
      { field: "phone", message: "Teléfono: Teléfono inválido", focusable: true },
      { field: "future", message: "Corrige este dato", focusable: false },
    ]);
    expect(bookingErrorSummary({ note: "Nota: máximo 500 caracteres" }, ["note"])[0].message).toBe("Nota: máximo 500 caracteres");
    expect(unrenderedBookingErrors({}, [])).toEqual({});
  });
  it("replaces empty validation instructions with the honest generic failure", () => {
    const fallback = "No se pudo registrar la reserva. Inténtalo de nuevo en unos minutos.";
    for (const error of ["", "  ", "Revisa los datos marcados.", "Revisa los datos marcados:"]) {
      expect(bookingFailureMessage(error, {}, fallback)).toBe(fallback);
    }
    expect(bookingFailureMessage("Revisa los datos marcados.", { phone: "Corrige" }, fallback)).toBe("Revisa los datos marcados.");
    expect(bookingFailureMessage("Fechas ocupadas", undefined, fallback)).toBe("Fechas ocupadas");
  });
});
