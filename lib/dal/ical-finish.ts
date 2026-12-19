import type { ImportedEvent } from "@/lib/ical/import";

export type SnapshotEvent = ImportedEvent;

/**
 * Expand/contract (SD-1160): the existing database accepts reservation code and phone last-4, but rejects the new blocked key
 * with 22023 "invalid event" and rolls the whole call back. The lease is intact, so retry once without blocked,
 * preserving the stay hints while the migration is pending.
 */
export async function finishWithFallback<T extends { error: { code?: string } | null }>(
  finish: (events: SnapshotEvent[]) => PromiseLike<T>,
  events: SnapshotEvent[],
): Promise<T> {
  const result = await finish(events);
  if (result.error?.code === "22023" && events.some((e) => e.blocked)) {
    return finish(events.map((event) => {
      const compatible = { ...event };
      delete compatible.blocked;
      return compatible;
    }));
  }
  return result;
}
