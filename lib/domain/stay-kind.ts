import { blockedDatesInMonth, type DateRange } from "./availability";
import type { IsoMonth } from "./dates";

// SD-1169: what a calendar block IS, decided in one place. Every kind protects its dates; only a stay has a guest who arrives, leaves,
// pays and leaves a house to clean. Pure: no I/O.

export const BLOCK_REASONS = ["personal", "maintenance"] as const;
export type BlockReason = (typeof BLOCK_REASONS)[number];
export const isBlockReason = (value: unknown): value is BlockReason => BLOCK_REASONS.some((reason) => reason === value);

/**
 * - reservation: a booking of ours, or an imported event with evidence of a guest.
 * - personal / maintenance: a manual block (personal unless the owner says maintenance).
 * - mirror: dates closed because of something else: the shadow of a combined unit, or an iCal event the channel itself calls
 *   "Not available" (`ical_blocked`) and on which the owner has not written a guest name. The stay behind it, if any, is counted where it was sold.
 * - uncertain: an imported event that could be either. It is still treated as a stay (missing a guest is worse) until reviewed.
 */
export type StayKind = "reservation" | "personal" | "maintenance" | "mirror" | "uncertain";

export type StayKindInput = {
  source: "booking" | "ical" | "manual";
  derived?: boolean;
  icalBlocked?: boolean;
  reason?: BlockReason | null;
  /** SD-1192: a later piece of an iCal event stored in several. The stay, if it is one, is counted on the first piece. */
  piece?: boolean;
  /** SD-1192: kept only for its note or reminder; other blocks occupy its nights, so it is never another stay, even with a name. */
  informational?: boolean;
  /** What the feed or the owner saved about the stay. */
  stay?: { name?: string | null; refCode?: string | null; phoneLast4?: string | null } | null;
};

export function stayKind(block: StayKindInput): StayKind {
  if (block.derived) return "mirror";
  if (block.source === "booking") return "reservation";
  if (block.source === "manual") return block.reason === "maintenance" ? "maintenance" : "personal";
  if (block.piece || block.informational) return "mirror";
  const { name, refCode, phoneLast4 } = block.stay ?? {};
  // The owner closed the dates on the channel for a guest and wrote who it is: a real stay sold elsewhere.
  if (name?.trim()) return "reservation";
  if (block.icalBlocked) return "mirror";
  return refCode || phoneLast4 ? "reservation" : "uncertain";
}

/** Only these produce an arrival, a departure, an income to record or a cleaning. */
export const isStay = (kind: StayKind): boolean => kind === "reservation" || kind === "uncertain";

/** Asked once: a name turns the event into a reservation, and any note means the owner already looked at it. */
export const needsReview = (kind: StayKind, note: string | null | undefined): boolean => kind === "uncertain" && !note?.trim();

/** Nights of a unit's month sold as a stay, and nights closed for any other reason. A night is never in both. */
export function occupancyNights(blocks: readonly (StayKindInput & DateRange)[], month: IsoMonth): { stays: number; closed: number } {
  // Nights, not stays: every piece of a sold event is sold.
  const stays = blockedDatesInMonth(blocks.filter((block) => isStay(stayKind({ ...block, piece: false }))), month).length;
  return { stays, closed: blockedDatesInMonth(blocks, month).length - stays };
}
