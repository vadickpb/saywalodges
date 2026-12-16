"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { calendarDrag, dateAtPoint, LONG_PRESS_MS, type CalendarDrag, type DragPoint } from "@/lib/domain/calendar-drag";
import type { CalendarBlock } from "@/lib/domain/calendar";
import { rangeContains } from "@/lib/domain/availability";
import { selectCalendarDate, type CalendarSelection } from "@/lib/domain/calendar-selection";

export function useTouchDrag({ grid: gridRef, blocks, selection, onPreview, onCommit, suppressClickRef }: {
  grid: RefObject<HTMLDivElement | null>; blocks: CalendarBlock[]; selection: CalendarSelection;
  onPreview: (selection: CalendarSelection) => void;
  onCommit: (anchor: string, date: string) => void;
  suppressClickRef: RefObject<boolean>;
}) {
  const latest = useRef({ blocks, selection, onPreview, onCommit });
  useEffect(() => { latest.current = { blocks, selection, onPreview, onCommit }; }, [blocks, selection, onPreview, onCommit]);
  const state = useRef<CalendarDrag>({ phase: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointer = useRef<number | null>(null);
  const dragged = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (state.current.phase === "dragging") suppressClickRef.current = true;
    if (gridRef.current) gridRef.current.style.touchAction = "";
    state.current = calendarDrag(state.current, { type: "cancel" });
    pointer.current = null;
    latest.current.onPreview(null);
  }, [gridRef, suppressClickRef]);

  useEffect(() => {
    const root = gridRef.current;
    if (!root) return;
    function hit(point: DragPoint) {
      // Measure both visible months, including when implicit touch capture keeps the event target on the arrival.
      const rects = Array.from(root!.querySelectorAll<HTMLButtonElement>("[data-date]")).map((cell) => {
        const { left, right, top, bottom } = cell.getBoundingClientRect();
        return { date: cell.dataset.date!, left, right, top, bottom };
      });
      return dateAtPoint(point, rects);
    }
    function move(point: DragPoint) {
      state.current = calendarDrag(state.current, { type: "move", point, date: hit(point) });
      const next = state.current;
      if (next.phase === "dragging") {
        latest.current.onPreview(next.date
          ? selectCalendarDate({ start: next.anchor, end: null }, next.date, latest.current.blocks) : null);
      }
    }
    function down(event: PointerEvent) {
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      dragged.current = false;
      if (pointer.current !== null || !event.isPrimary || event.button !== 0) { cancel(); return; }
      const cell = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-date]") : null;
      const date = cell?.dataset.date;
      if (!date || !root!.contains(cell)) return;
      suppressClickRef.current = false;
      // Finish a pending arrival with taps (including slow taps); cancel it before starting a fresh drag.
      if (latest.current.selection && !latest.current.selection.end) return;
      state.current = calendarDrag(state.current, {
        type: "press", date, point: { x: event.clientX, y: event.clientY }, now: performance.now(),
        free: !latest.current.blocks.some((block) => rangeContains(block, date)),
      });
      if (state.current.phase !== "pressing") return;
      pointer.current = event.pointerId;
      timer.current = setTimeout(() => {
        state.current = calendarDrag(state.current, { type: "tick", now: performance.now() });
        if (state.current.phase !== "dragging") return;
        root!.style.touchAction = "none";
        dragged.current = true;
        suppressClickRef.current = true;
        navigator.vibrate?.(10);
        latest.current.onPreview({ start: state.current.anchor, end: null });
      }, LONG_PRESS_MS + 1);
    }
    function pointerMove(event: PointerEvent) {
      if (event.pointerId !== pointer.current) return;
      if (state.current.phase === "dragging" && event.cancelable) event.preventDefault();
      move({ x: event.clientX, y: event.clientY });
    }
    function up(event: PointerEvent) {
      if (event.pointerId !== pointer.current) return;
      move({ x: event.clientX, y: event.clientY });
      const next = calendarDrag(state.current, { type: "release" });
      cancel();
      state.current = next;
      if (next.phase === "committed" && next.date) latest.current.onCommit(next.anchor, next.date);
    }
    function touchMove(event: TouchEvent) {
      if (event.touches.length !== 1) { cancel(); return; }
      if (state.current.phase === "dragging" && event.cancelable) event.preventDefault();
    }
    function scroll() { if (state.current.phase === "pressing") cancel(); }
    function key(event: KeyboardEvent) { if (event.key === "Escape") cancel(); }
    function context(event: Event) { if (state.current.phase === "dragging") event.preventDefault(); }
    document.addEventListener("pointerdown", down);
    root.addEventListener("contextmenu", context);
    document.addEventListener("pointermove", pointerMove);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("touchmove", touchMove, { passive: false });
    document.addEventListener("scroll", scroll, true);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", cancel);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (state.current.phase === "dragging") latest.current.onPreview(null);
      state.current = { phase: "idle" };
      pointer.current = null;
      root.style.touchAction = "";
      document.removeEventListener("pointerdown", down);
      root.removeEventListener("contextmenu", context);
      document.removeEventListener("pointermove", pointerMove);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
      document.removeEventListener("touchmove", touchMove);
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", cancel);
    };
  }, [cancel, gridRef, suppressClickRef]);

  return { cancel, wasDrag: () => dragged.current };
}
