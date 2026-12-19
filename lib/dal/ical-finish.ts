import type { ImportedEvent } from "@/lib/ical/import";

export type SnapshotEvent = ImportedEvent;

/**
 * Expand/contract (SD-1129, SD-1160): events may carry Airbnb's reservation code, phone last-4 and blocked flag. A database without the
 * migration yet answers 22023 "invalid event" for the extra keys, and rolls the whole call back: the lease is intact, so the
 * same snapshot is sent once more with only uid/start/end and the sync never stops because of a pending migration.
 */
export async function finishWithFallback<T extends { error: { code?: string } | null }>(
  finish: (events: SnapshotEvent[]) => PromiseLike<T>,
  events: SnapshotEvent[],
): Promise<T> {
  const result = await finish(events);
  if (result.error?.code === "22023" && events.some((e) => e.code || e.last4 || e.blocked)) {
    return finish(events.map(({ uid, start, end }) => ({ uid, start, end })));
  }
  return result;
}
