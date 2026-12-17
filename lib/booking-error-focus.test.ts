import { describe, expect, it, vi } from "vitest";
import { revealBookingErrors } from "./booking-error-focus";

describe("booking error visibility", () => {
  const target = () => ({ focus: vi.fn(), scrollIntoView: vi.fn() });
  it("focuses and scrolls to the summary when only hidden or root fields fail", () => {
    const summary = target();
    revealBookingErrors(null, summary);
    expect(summary.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(summary.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });
  it("focuses and reveals a rendered invalid field, keeping the pinned summary in place", () => {
    const field = target();
    const summary = target();
    revealBookingErrors(field, summary);
    expect(field.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(field.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(summary.focus).not.toHaveBeenCalled();
    expect(summary.scrollIntoView).not.toHaveBeenCalled();
  });
  it("does nothing when there are no errors", () => {
    expect(() => revealBookingErrors(null, null)).not.toThrow();
  });
});
