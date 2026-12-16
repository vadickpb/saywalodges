export type DragPoint = { x: number; y: number };
type ActivePress = { anchor: string; date: string | null; origin: DragPoint; startedAt: number };
export type CalendarDrag =
  | { phase: "idle" | "cancelled" }
  | (ActivePress & { phase: "pressing" | "dragging" | "committed" });
export type DragEvent =
  | { type: "press"; date: string; point: DragPoint; now: number; free: boolean }
  | { type: "move"; point: DragPoint; date: string | null }
  | { type: "tick"; now: number }
  | { type: "release" }
  | { type: "cancel" };

export const LONG_PRESS_MS = 300;
export const PRESS_TOLERANCE = 8;

/** Time and hit-testing are supplied by the caller; no timers or DOM in the state machine. */
export function calendarDrag(state: CalendarDrag, event: DragEvent): CalendarDrag {
  if (event.type === "cancel") return { phase: "cancelled" };
  if (event.type === "press") {
    return event.free
      ? { phase: "pressing", anchor: event.date, date: event.date, origin: event.point, startedAt: event.now }
      : { phase: "idle" };
  }
  if (state.phase !== "pressing" && state.phase !== "dragging") return state;
  if (event.type === "move") {
    if (state.phase === "pressing"
      && Math.hypot(event.point.x - state.origin.x, event.point.y - state.origin.y) > PRESS_TOLERANCE) {
      return { phase: "cancelled" };
    }
    return { ...state, date: event.date ?? state.date };
  }
  if (event.type === "tick" && state.phase === "pressing" && event.now - state.startedAt >= LONG_PRESS_MS) {
    return { ...state, phase: "dragging" };
  }
  if (event.type === "release") return state.phase === "dragging"
    ? { ...state, phase: "committed" } : { phase: "cancelled" };
  return state;
}

export type DateRect = { date: string; left: number; top: number; right: number; bottom: number };

/** Half-open edges avoid choosing two adjacent cells at their shared border. */
export function dateAtPoint(point: DragPoint, rects: readonly DateRect[]): string | null {
  return rects.find((r) => point.x >= r.left && point.x < r.right && point.y >= r.top && point.y < r.bottom)?.date ?? null;
}
