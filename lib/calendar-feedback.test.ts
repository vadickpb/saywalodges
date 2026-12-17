import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { showCalendarSuccess, showCalendarError } from "@/components/dashboard/calendar/feedback";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

describe("calendar success feedback", () => {
  it.each(["Reserva registrada.", "Reserva registrada con su pago.", "Bloqueo creado.", "Bloqueo eliminado.", "Nota guardada."])("announces the exact message for five seconds: %s", (message) => {
    showCalendarSuccess(message);
    const [title, options] = vi.mocked(toast.success).mock.lastCall!;
    expect(options).toEqual({ duration: 5000 });
    // A plain title avoids nesting another live status inside Sonner's live region.
    expect(title).toBe(message);
  });

  it("shows an unexpected failure through toast.error without a success toast", () => {
    const message = "No se pudo registrar la reserva. Inténtalo de nuevo.";
    showCalendarError(message);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
