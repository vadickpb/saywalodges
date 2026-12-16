import { z } from "zod";

export const quickIntentSchema = z.enum([
  "today", "tomorrow", "week", "balances", "reminders", "new_booking",
]);
export type QuickIntentId = z.infer<typeof quickIntentSchema>;
