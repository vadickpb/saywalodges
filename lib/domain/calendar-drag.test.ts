import { describe, expect, it } from "vitest";
import { calendarDrag, dateAtPoint, type CalendarDrag } from "./calendar-drag";

const press = (free = true) => calendarDrag({ phase: "idle" }, {
  type: "press", date: "2026-12-31", point: { x: 10, y: 20 }, now: 100, free,
});
describe("calendar drag", () => {
  it("waits 300ms, previews across the year, and commits on release", () => {
    let state = press();
    expect(calendarDrag(state, { type: "tick", now: 399 }).phase).toBe("pressing");
    state = calendarDrag(state, { type: "tick", now: 400 });
    expect(state.phase).toBe("dragging");
    state = calendarDrag(state, { type: "move", point: { x: 500, y: 100 }, date: "2027-01-02" });
    expect(calendarDrag(state, { type: "release" })).toMatchObject({
      phase: "committed", anchor: "2026-12-31", date: "2027-01-02",
    });
  });
  it("keeps short taps available and never starts on occupied days", () => {
    expect(press(false).phase).toBe("idle");
    expect(calendarDrag(press(), { type: "release" }).phase).toBe("cancelled");
  });
  it("tolerates 8px but cancels movement beyond 8px before activation", () => {
    expect(calendarDrag(press(), { type: "move", point: { x: 18, y: 20 }, date: null }).phase).toBe("pressing");
    const moved = calendarDrag(press(), { type: "move", point: { x: 16, y: 26 }, date: null });
    expect(calendarDrag(moved, { type: "tick", now: 500 }).phase).toBe("cancelled");
  });
  it("cancels pressing or dragging for scrolling, Escape or pointercancel", () => {
    for (const state of [press(), calendarDrag(press(), { type: "tick", now: 400 })]) {
      const cancelled = calendarDrag(state, { type: "cancel" });
      expect(calendarDrag(cancelled, { type: "release" })).toEqual({ phase: "cancelled" });
    }
  });
  it("keeps the last valid target outside the cells and can start again after cancellation", () => {
    const dragging = calendarDrag(calendarDrag(press(), { type: "tick", now: 400 }), {
      type: "move", point: { x: 50, y: 50 }, date: "2027-01-02",
    });
    const state = calendarDrag(dragging, {
      type: "move", point: { x: -1, y: -1 }, date: null,
    });
    expect(calendarDrag(state, { type: "release" })).toMatchObject({ phase: "committed", date: "2027-01-02" });
    const idle: CalendarDrag = { phase: "cancelled" };
    expect(calendarDrag(idle, { type: "press", date: "2027-01-02", now: 0, point: { x: 0, y: 0 }, free: true })
      .phase).toBe("pressing");
  });
});

describe("dateAtPoint", () => {
  const rects = [
    { date: "2026-12-31", left: 0, top: 10, right: 40, bottom: 50 },
    { date: "2027-01-01", left: 40, top: 10, right: 80, bottom: 50 },
    { date: "2027-01-02", left: 100, top: 100, right: 140, bottom: 140 },
  ];
  it("finds dates in either month and resolves shared boundaries", () => {
    expect(dateAtPoint({ x: 0, y: 10 }, rects)).toBe("2026-12-31");
    expect(dateAtPoint({ x: 40, y: 20 }, rects)).toBe("2027-01-01");
    expect(dateAtPoint({ x: 120, y: 120 }, rects)).toBe("2027-01-02");
  });
  it("returns null for gaps, outside edges and empty grids", () => {
    for (const point of [{ x: 80, y: 20 }, { x: 20, y: 50 }, { x: -1, y: 10 }, { x: 90, y: 90 }]) {
      expect(dateAtPoint(point, rects)).toBeNull();
    }
    expect(dateAtPoint({ x: 0, y: 0 }, [])).toBeNull();
  });
});
