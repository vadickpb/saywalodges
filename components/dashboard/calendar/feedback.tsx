"use client";

import { toast } from "sonner";

/** Sonner's container is a polite live region; the title also exposes an explicit status role. */
export function showCalendarSuccess(message: string) {
  toast.success(<span role="status">{message}</span>, { duration: 5000 });
}
