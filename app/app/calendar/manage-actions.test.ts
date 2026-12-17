import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ context: vi.fn(), update: vi.fn(), create: vi.fn(), cancel: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/dal/calendar", () => ({ getCalendarContext: mocks.context, updateManualBlockNote: mocks.update,
  CALENDAR_ERROR: "Error seguro" }));
vi.mock("@/lib/dal/bookings", () => ({ createCalendarBooking: mocks.create, cancelBooking: mocks.cancel }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { cancelBookingFromCalendarAction, convertBlockToBookingAction, updateManualBlockNoteAction } from "./actions";
const id = "ee114400-0000-4000-8000-000000000001";
const ctx = { orgId: "verified", isOwner: true };
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const booking = { unitId: id, replaceBlockId: id, checkIn: "2027-01-02", checkOut: "2027-01-04", guests: "2",
  lang: "es", bookingId: id, paymentId: id, name: "", email: "", phone: "", agreedTotal: "", paid: "", method: "",
  reference: "", fxRate: "", note: "", remindOn: "" };
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T17:00:00Z"));
  vi.clearAllMocks();
  mocks.context.mockResolvedValue(ctx);
  mocks.update.mockResolvedValue({ ok: true });
  mocks.cancel.mockResolvedValue({ ok: true });
  mocks.create.mockResolvedValue({ ok: true, paidCents: 0 });
});
it("validates notes and uses only the verified tenant", async () => {
  expect(await updateManualBlockNoteAction(form({ id, note: "  Nota  ", orgId: "forged" }))).toEqual({ ok: true });
  expect(mocks.update).toHaveBeenCalledWith(ctx, { id, note: "Nota" });
  expect(mocks.revalidate).toHaveBeenCalledWith("/app/calendar");
  mocks.update.mockClear();
  expect((await updateManualBlockNoteAction(form({ id, note: "\u202e" }))).ok).toBe(false);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("converts with a required origin UUID and the calendar context", async () => {
  expect((await convertBlockToBookingAction(null, form(booking))).ok).toBe(true);
  expect(mocks.create).toHaveBeenCalledWith(ctx, expect.objectContaining({ replaceBlockId: id, unitId: id }));
  mocks.create.mockClear();
  expect((await convertBlockToBookingAction(null, form({ ...booking, replaceBlockId: "" }))).ok).toBe(false);
  expect(mocks.create).not.toHaveBeenCalled();
});
it("cancels only for owners and rejects invalid/oversized reasons", async () => {
  expect((await cancelBookingFromCalendarAction(form({ bookingId: id, reason: " Cambio " }))).ok).toBe(true);
  expect(mocks.cancel).toHaveBeenCalledWith(ctx, id, "Cambio");
  mocks.cancel.mockClear();
  mocks.context.mockResolvedValue({ ...ctx, isOwner: false });
  expect((await cancelBookingFromCalendarAction(form({ bookingId: id, reason: "" }))).ok).toBe(false);
  mocks.context.mockResolvedValue(ctx);
  expect((await cancelBookingFromCalendarAction(form({ bookingId: id, reason: "a".repeat(201) }))).ok).toBe(false);
  expect(mocks.cancel).not.toHaveBeenCalled();
});
it("contains exceptions and does not revalidate failed mutations", async () => {
  mocks.update.mockRejectedValue(new Error("secret"));
  expect(await updateManualBlockNoteAction(form({ id, note: "" }))).toEqual({ ok: false, error: "Error seguro" });
  mocks.cancel.mockRejectedValue(new Error("secret"));
  expect(await cancelBookingFromCalendarAction(form({ bookingId: id, reason: "" }))).toEqual({ ok: false, error: "Error seguro" });
  mocks.create.mockRejectedValue(new Error("secret"));
  expect(await convertBlockToBookingAction(null, form(booking))).toMatchObject({ ok: false });
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("returns Spanish field errors without reaching the DAL", async () => {
  expect(await convertBlockToBookingAction(null, form({ ...booking, phone: "abc", email: "bad", guests: "0" })))
    .toMatchObject({ ok: false, fieldErrors: { phone: expect.stringContaining("El teléfono"), email: "Escribe un correo válido", guests: "Debe haber al menos 1 huésped" } });
  expect(mocks.create).not.toHaveBeenCalled();
});
it("preserves contextual field errors returned by the DAL", async () => {
  mocks.create.mockResolvedValue({ ok: false, error: "Revisa los datos marcados.", fieldErrors: { fxRate: "Indica el tipo de cambio" } });
  expect(await convertBlockToBookingAction(null, form(booking))).toMatchObject({ ok: false, fieldErrors: { fxRate: "Indica el tipo de cambio" } });
});
it.each(["", "Revisa los datos marcados."])("replaces an unexplained DAL failure (%s) with an honest fallback", async (error) => {
  mocks.create.mockResolvedValue({ ok: false, error });
  expect(await convertBlockToBookingAction(null, form(booking))).toEqual({
    ok: false, error: "No se pudo registrar la reserva. Inténtalo de nuevo en unos minutos.",
  });
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
