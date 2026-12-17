type ErrorFocusTarget = {
  focus: (options?: FocusOptions) => void;
  scrollIntoView: (options?: ScrollIntoViewOptions) => void;
};

/** The summary stays pinned while a field is focused; hidden-only errors focus the summary itself. */
export function revealBookingErrors(field: ErrorFocusTarget | null, summary: ErrorFocusTarget | null) {
  const target = field ?? summary;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
}

export function invalidBookingControl(form: HTMLFormElement | null): HTMLElement | null {
  return form?.querySelector<HTMLElement>(
    'input[aria-invalid="true"]:not([type="hidden"]):not(:disabled), select[aria-invalid="true"]:not(:disabled), textarea[aria-invalid="true"]:not(:disabled)',
  ) ?? null;
}
