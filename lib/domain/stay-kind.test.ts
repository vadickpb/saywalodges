import { describe, expect, it } from "vitest";
import { isBlockReason, isStay, needsReview, occupancyNights, stayKind, type StayKind, type StayKindInput } from "./stay-kind";

describe("stayKind", () => {
  it.each<[string, StayKindInput, StayKind]>([
    ["a booking", { source: "booking" }, "reservation"],
    ["a manual block without a reason", { source: "manual" }, "personal"],
    ["a personal block", { source: "manual", reason: "personal" }, "personal"],
    ["a maintenance block", { source: "manual", reason: "maintenance" }, "maintenance"],
    ["the shadow of a combined unit", { source: "manual", derived: true }, "mirror"],
    ["dates the channel calls not available", { source: "ical", icalBlocked: true }, "mirror"],
    ["blocked dates on which the owner wrote a guest", { source: "ical", icalBlocked: true, stay: { name: "Ana" } }, "reservation"],
    ["an imported event with a reservation code", { source: "ical", stay: { refCode: "HMABC12345" } }, "reservation"],
    ["an imported event with phone digits", { source: "ical", stay: { phoneLast4: "0123" } }, "reservation"],
    ["an imported event the owner named", { source: "ical", stay: { name: "Ana" } }, "reservation"],
    ["an imported event with no evidence", { source: "ical", stay: null }, "uncertain"],
    ["a later piece of an event stored in several", { source: "ical", piece: true, stay: { name: "Ana" } }, "mirror"],
    ["a named row kept only for its note", { source: "ical", icalBlocked: true, informational: true, stay: { name: "Ana" } }, "mirror"],
    ["an imported event with a blank name", { source: "ical", stay: { name: "  " } }, "uncertain"],
  ])("classifies %s", (_, block, kind) => expect(stayKind(block)).toBe(kind));

  it("only reservations and uncertain events behave as stays", () => {
    const kinds: StayKind[] = ["reservation", "personal", "maintenance", "mirror", "uncertain"];
    expect(kinds.filter(isStay)).toEqual(["reservation", "uncertain"]);
  });
  it("asks for a review only while an uncertain event has no note", () => {
    expect(needsReview("uncertain", null)).toBe(true);
    expect(needsReview("uncertain", "  ")).toBe(true);
    expect(needsReview("uncertain", "Es un bloqueo")).toBe(false);
    expect(needsReview("reservation", null)).toBe(false);
    expect(needsReview("mirror", null)).toBe(false);
  });
  it("accepts only known reasons", () => {
    expect(isBlockReason("maintenance")).toBe(true);
    expect(isBlockReason("other")).toBe(false);
    expect(isBlockReason(undefined)).toBe(false);
  });
});

describe("occupancyNights", () => {
  const stay = { source: "booking" as const, start: "2026-12-10", end: "2026-12-13" };
  it("counts a 3-night stay once when its mirror covers the same dates", () => {
    expect(occupancyNights([stay, { ...stay, source: "ical", icalBlocked: true }, { ...stay, source: "manual", derived: true }], "2026-12"))
      .toEqual({ stays: 3, closed: 0 });
  });
  it("counts the nights of every piece of a sold event (SD-1192)", () => {
    expect(occupancyNights([{ ...stay, source: "ical" }, { source: "ical", piece: true, start: "2026-12-15", end: "2026-12-17" }], "2026-12"))
      .toEqual({ stays: 5, closed: 0 });
  });
  it("keeps closed nights apart, clips to the month and excludes the checkout day", () => {
    expect(occupancyNights([
      stay, { source: "manual", reason: "maintenance", start: "2026-12-13", end: "2026-12-15" },
      { source: "ical", start: "2026-12-30", end: "2027-01-03" },
    ], "2026-12")).toEqual({ stays: 5, closed: 2 });
    expect(occupancyNights([], "2026-12")).toEqual({ stays: 0, closed: 0 });
  });
});
