import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { showCalendarSuccess } from "@/components/dashboard/calendar/feedback";

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

describe("calendar success feedback", () => {
  it.each(["Reserva registrada.", "Reserva registrada con su pago.", "Bloqueo creado.", "Bloqueo eliminado.", "Nota guardada."])("announces the exact message for five seconds: %s", (message) => {
    showCalendarSuccess(message);
    const [title, options] = vi.mocked(toast.success).mock.lastCall!;
    expect(options).toEqual({ duration: 5000 });
    expect(renderToStaticMarkup(title as ReactElement)).toBe(`<span role="status">${message}</span>`);
  });
});
