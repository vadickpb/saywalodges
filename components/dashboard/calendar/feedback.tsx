"use client";

import { toast } from "sonner";

/** Sonner's container already announces the message through its polite live region. */
export function showCalendarSuccess(message: string) {
  toast.success(message, { duration: 5000 });
}

/** Only unexpected failures reach this helper; validation errors stay inline. */
export function showCalendarError(message: string) {
  toast.error(message);
}
