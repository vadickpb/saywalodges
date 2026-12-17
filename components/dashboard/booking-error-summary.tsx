"use client";

import type { RefObject } from "react";
import { bookingErrorSummary, type BookingFieldErrors } from "@/lib/domain/booking-validation";

export function BookingErrorSummary({ errors, renderedFields, form, summaryRef, labels }: {
  errors: BookingFieldErrors; renderedFields: readonly string[]; form: RefObject<HTMLFormElement | null>;
  summaryRef: RefObject<HTMLDivElement | null>; labels?: Record<string, string>;
}) {
  const items = bookingErrorSummary(errors, renderedFields, labels);
  if (!items.length) return null;
  function focusField(name: string) {
    const control = form.current?.elements.namedItem(name);
    const element = control instanceof RadioNodeList ? control.item(0) : control;
    if (element instanceof HTMLElement) {
      element.focus();
      element.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  return <div ref={summaryRef} tabIndex={-1} role="alert"
    className="sticky bottom-0 z-10 max-h-[40vh] space-y-2 overflow-y-auto rounded-md border border-destructive bg-background p-3 text-sm text-destructive focus-visible:outline-2">
    <p>Revisa los datos marcados:</p>
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item, index) => <li key={`${item.field}-${index}`}>
        {item.focusable ? <button type="button" className="text-left underline focus-visible:outline-2"
          onClick={() => focusField(item.field)}>{item.message}</button> : item.message}
      </li>)}
    </ul>
  </div>;
}
