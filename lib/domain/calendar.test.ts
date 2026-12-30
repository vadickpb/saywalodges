import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { arrangeInformational, canBlockOverMirror, calendarBlockVisual, calendarShadowOriginName, calendarBlockBarLabel, calendarBlockLabel, calendarNeedsGuestName, calendarMonth, manualBlockSchema, parseCalendarPeriod, blockStyle, calendarBlockPresentation, CALENDAR_SOURCES, visibleMonths, visiblePeriod, monthLabel, shortDateLabel, rangeTotal, monthWeeks, weekBars, compactPrice, type CalendarBlock } from "./calendar";
import { rangeContains } from "./availability";
import { EMPTY_STAY } from "./stay-details";
const input = { unitId: "2c19ef14-e784-4a6b-aafd-82af02488d42", start: "2027-12-31", end: "2028-01-02", note: "  Mantenimiento  " };

describe("converted block presentation (SD-1152)", () => {
  const manual: CalendarBlock = { id: "old", unitId: "villa", start: "2026-12-26", end: "2026-12-28", source: "manual", note: null, derived: false };
  const booking: CalendarBlock = { ...manual, id: "new", source: "booking", end: "2026-12-27", stay: { ...EMPTY_STAY, name: "Ana Pérez" } };
  const shadow = (origin: CalendarBlock): CalendarBlock => ({ ...origin, id: `shadow-${origin.id}`, unitId: "part", source: "manual", derived: true, stay: null, origin: { ...origin, unitName: "Casa completa" } });

  it.each([false, true])("replaces manual identity with the one-night reservation, shadow=%s", (derived) => {
    const before = derived ? shadow(manual) : manual;
    const after = derived ? shadow(booking) : booking;
    expect(calendarBlockPresentation(before).label).toBe("Bloqueado");
    expect(calendarBlockPresentation(after)).toEqual({ style: CALENDAR_SOURCES.booking, guest: "Ana", label: "Ana" });
    // Fresh props contain only the new booking/shadow; the unused last night is free.
    expect([after].find((block) => block.id === before.id)).toBeUndefined();
    expect(rangeContains(after, "2026-12-26")).toBe(true);
    expect(rangeContains(after, "2026-12-27")).toBe(false);
    expect(weekBars([after], monthWeeks("2026-12")[3]).every((bar) => bar.block.id === after.id)).toBe(true);
  });

  it("labels a reservation without guest or payment data as Reserva", () => {
    expect(calendarBlockPresentation({ ...booking, stay: null }).label).toBe("Reserva");
    expect(calendarBlockPresentation(shadow({ ...booking, stay: null })).style).toBe(CALENDAR_SOURCES.booking);
  });

  it("shows a converted December 26 one-night shadow as a reservation even after a full reload", () => {
    const old = { ...manual, end: "2026-12-27" };
    expect(calendarBlockPresentation(shadow(old)).style).toBe(CALENDAR_SOURCES.manual);
    // These are the actual persisted row shapes: booking origin + source=manual shadow.
    const persisted = shadow({ ...booking, stay: null });
    expect(persisted.source).toBe("manual");
    expect(calendarBlockPresentation(persisted)).toEqual({ style: CALENDAR_SOURCES.booking, guest: null, label: "Reserva" });
  });

  it("keeps a shadow occupied when its origin could not be read", () => {
    expect(calendarBlockPresentation({ ...shadow(booking), origin: undefined }).label).toBe("Bloqueado");
  });

  it("gives the compact overview a green reservation identity and the origin guest", () => {
    const presentation = calendarBlockPresentation(shadow(booking));
    expect(presentation.style.className).toContain("bg-emerald-100");
    expect(presentation.style.short).toBe("D");
    expect(presentation.guest).toBe("Ana");
    expect(calendarBlockPresentation(shadow({ ...booking, stay: null })).label).toBe("Reserva");
    const missing = calendarBlockPresentation({ ...shadow(booking), origin: undefined });
    expect(missing.style.className).toContain("bg-amber-100");
    expect(missing.label).toBe("Bloqueado");
    expect(missing.guest).toBeNull();
  });

  it.each(["airbnb", "booking"] as const)("keeps the %s channel style and name of an iCal shadow's origin", (channel) => {
    const origin: CalendarBlock = { ...booking, source: "ical", channel };
    const presentation = calendarBlockPresentation(shadow(origin));
    expect(presentation.style).toBe(channel === "airbnb" ? CALENDAR_SOURCES.airbnb : CALENDAR_SOURCES.bookingChannel);
    expect(presentation.guest).toBe("Ana");
    expect(presentation.label).toBe("Ana");
    expect(calendarBlockPresentation(shadow({ ...origin, stay: null })).label).toBe(channel === "airbnb" ? "Airbnb" : "Booking");
  });
});
describe("manual calendar input", () => {
  it("accepts year crossings and trims optional notes", () => {
    expect(manualBlockSchema.parse(input).note).toBe("Mantenimiento");
    expect(manualBlockSchema.parse({ ...input, note: " " }).note).toBe("");
  });
  it.each([
    { end: "2027-12-31" }, { end: "2027-12-30" }, { start: "2027-02-29" },
    { start: "infinity" }, { start: "2027-01-01T00:00:00Z" }, { unitId: "invalid" }, { note: "x".repeat(501) },
    { start: "2027-01-01", end: "2028-01-03" },
  ])("rejects malformed or unbounded form input %o", (override) => {
    expect(manualBlockSchema.safeParse({ ...input, ...override }).success).toBe(false);
  });
  it("accepts exactly 366 nights and a 500 character note", () => {
    expect(manualBlockSchema.safeParse({ ...input, start: "2028-01-01", end: "2029-01-01", note: "x".repeat(500) }).success).toBe(true);
  });
});
describe("calendar presentation", () => {
  it("parses finite half-open periods, including Postgres quoted dates", () => {
    expect(parseCalendarPeriod('["2027-12-31","2028-01-02")')).toEqual({ start: input.start, end: input.end });
    expect(parseCalendarPeriod("[2027-12-31,2028-01-02)")).toEqual({ start: input.start, end: input.end });
  });
  it.each(["empty", "(2027-01-01,2027-01-03]", "[,)", "[2027-02-29,2027-03-02)", "[2027-01-02,2027-01-02)", null, "[2027-01-01,infinity)"])("rejects unsupported DB ranges %s", (value) => {
    expect(() => parseCalendarPeriod(value)).toThrow("Invalid calendar period");
  });
  it("builds Monday-first leap months and safe boundary navigation", () => {
    expect(calendarMonth("2028-02")).toMatchObject({ days: 29, offset: 1, previous: "2028-01", next: "2028-03" });
    expect(calendarMonth("2028-02").dates.at(-1)).toBe("2028-02-29");
    expect(calendarMonth("0001-01").previous).toBeNull();
    expect(calendarMonth("9999-12").next).toBeNull();
    expect(calendarMonth("2027-12").next).toBe("2028-01");
    expect(CALENDAR_SOURCES.ical.label).toContain("sin identificar");
  });
});

describe("block channel style", () => {
  it("uses the feed channel for iCal blocks and falls back when unknown", () => {
    expect(blockStyle({ source: "ical", channel: "airbnb" }).label).toBe("Airbnb");
    expect(blockStyle({ source: "ical", channel: "booking" }).label).toBe("Booking");
    expect(blockStyle({ source: "ical", channel: "vrbo" }).label).toBe("Vrbo");
    expect(blockStyle({ source: "ical", channel: "other" }).label).toContain("sin identificar");
    expect(blockStyle({ source: "booking", channel: "airbnb" })).toBe(CALENDAR_SOURCES.airbnb);
    expect(blockStyle({ source: "booking", channel: "booking" })).toBe(CALENDAR_SOURCES.bookingChannel);
    expect(blockStyle({ source: "booking", channel: null })).toBe(CALENDAR_SOURCES.booking);
    expect(blockStyle({ source: "booking", channel: "other" })).toBe(CALENDAR_SOURCES.other);
    expect(blockStyle({ source: "ical" }).label).toContain("sin identificar");
    expect(blockStyle({ source: "manual", channel: "airbnb" }).label).toBe("Manual");
  });
});

describe("visible months (SD-1135)", () => {
  it("covers consecutive months across the year boundary", () => {
    expect(visibleMonths("2026-12")).toEqual(["2026-12", "2027-01"]);
    expect(visibleMonths("2026-12", 1)).toEqual(["2026-12"]);
    expect(visibleMonths("9999-12")).toEqual(["9999-12"]);
    expect(visiblePeriod("2026-12")).toBe("[2026-12-01,2027-02-01)");
    expect(visiblePeriod("2026-12", 1)).toBe("[2026-12-01,2027-01-01)");
    expect(visiblePeriod("9999-11")).toBe("[9999-11-01,9999-12-31]");
  });
  it("labels months and dates in Spanish without the host locale", () => {
    expect(monthLabel("2026-12")).toBe("diciembre 2026");
    expect(monthLabel("2027-01")).toBe("enero 2027");
    expect(shortDateLabel("2026-12-31")).toBe("31 dic");
    expect(shortDateLabel("2027-01-02")).toBe("2 ene");
  });
  it("sums nightly prices of the stay, excluding the departure day", () => {
    const prices = { "2026-12-31": 30000, "2027-01-01": 35000, "2027-01-02": null };
    expect(rangeTotal(prices, "2026-12-31", "2027-01-02")).toBe(65000);
    expect(rangeTotal(prices, "2026-12-31", "2027-01-03")).toBeNull();
    expect(rangeTotal({}, "2026-12-31", "2027-01-01")).toBeNull();
  });
});

describe("Airbnb-style weeks and bars (SD-1136)", () => {
  const stay = (start: string, end: string, id = "b"): CalendarBlock => ({ id, unitId: "u", start, end, source: "booking", note: null, derived: false });
  it("lays a month out in Monday-first weeks padded with nulls", () => {
    const weeks = monthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weeks.at(-1)?.[3]).toBe("2026-12-31");
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
  it("draws a stay from the middle of arrival to the middle of departure", () => {
    const week = monthWeeks("2026-12")[1]; // Mon 7 .. Sun 13
    expect(weekBars([stay("2026-12-08", "2026-12-10")], week)).toEqual([expect.objectContaining({ left: 1.5, right: 3.5, opensHere: true, closesHere: true })]);
  });
  it("splits a stay that crosses a week and keeps the loose end open", () => {
    const weeks = monthWeeks("2026-12");
    const block = stay("2026-12-12", "2026-12-16");
    expect(weekBars([block], weeks[1])).toEqual([expect.objectContaining({ left: 5.5, right: 7, opensHere: true, closesHere: false })]);
    expect(weekBars([block], weeks[2])).toEqual([expect.objectContaining({ left: 0, right: 2.5, opensHere: false, closesHere: true })]);
  });
  it("shows the departure half-day when the departure falls on the first column", () => {
    const weeks = monthWeeks("2026-12");
    expect(weekBars([stay("2026-12-11", "2026-12-14")], weeks[2])).toEqual([expect.objectContaining({ left: 0, right: 0.5, closesHere: true })]);
    expect(weekBars([stay("2026-12-01", "2026-12-07")], weeks[1])).toEqual([expect.objectContaining({ left: 0, right: 0.5 })]);
  });
  it("clips to the days of the month and ignores stays outside the week", () => {
    const weeks = monthWeeks("2026-12");
    const last = weeks.at(-1) ?? [];
    expect(weekBars([stay("2026-12-30", "2027-01-03")], last)).toEqual([expect.objectContaining({ left: 2.5, right: 4, opensHere: true, closesHere: false })]);
    expect(weekBars([stay("2027-01-10", "2027-01-12")], last)).toEqual([]);
    expect(weekBars([stay("2026-11-01", "2026-11-05")], weeks[1])).toEqual([]);
    expect(weekBars([], weeks[1])).toEqual([]);
  });
  it("continues a stay that began in the previous month", () => {
    const first = monthWeeks("2027-01")[0]; // Fri 1 Jan 2027 is column 4
    expect(weekBars([stay("2026-12-30", "2027-01-03")], first)).toEqual([expect.objectContaining({ left: 4, right: 6.5, opensHere: false, closesHere: true })]);
  });
});

describe("compact nightly price (SD-1136)", () => {
  it("shows whole units with the currency symbol", () => {
    expect(compactPrice(22000, "USD")).toBe("$220");
    expect(compactPrice(18050, "PEN")).toBe("S/181");
    expect(compactPrice(123456700, "PEN")).toBe("S/1,234,567");
  });
});


describe("unit and guest labels (SD-1153)", () => {
  const block: CalendarBlock = { id: "reservation", unitId: "unit", start: "2026-12-26", end: "2026-12-28", source: "booking", note: null, derived: false };
  const named: CalendarBlock = { ...block, stay: { ...EMPTY_STAY, name: "  Ana María Pérez  " } };
  const shadow: CalendarBlock = { ...block, source: "manual", derived: true, stay: { ...EMPTY_STAY, name: "Wrong guest" }, origin: { ...named, unitName: "Casa del río" } };

  it("distinguishes shadows in every channel without fading text", () => {
    for (const channel of ["airbnb", "booking", "vrbo", "other", null] as const) {
      const own = { ...named, channel };
      const derived = { ...shadow, origin: { ...own, unitName: "Casa del río" } };
      const visual = calendarBlockVisual(derived);
      expect(visual.bar).toContain(blockStyle(own).className);
      expect(visual.className).toContain("calendar-shadow border border-dotted");
      expect(visual.cell).toContain("calendar-shadow");
      expect(visual.cell).toContain("bg-");
      expect(visual.cell).toContain("text-");
      expect(visual.cell.split(" ").some((token) => token.startsWith("border"))).toBe(false);
      expect(visual.bar).not.toContain("opacity-");
      expect(calendarBlockVisual(own).bar).toContain("border-solid");
      expect(calendarBlockVisual(own).bar).not.toContain("calendar-shadow");
      expect(visual.bar).not.toBe(calendarBlockVisual(own).bar);
    }
  });
  it("names only a single distinct origin in the occupancy legend", () => {
    expect(calendarShadowOriginName([])).toBeNull();
    expect(calendarShadowOriginName([named])).toBeNull();
    expect(calendarShadowOriginName([named, shadow, { ...shadow, id: "another-shadow" }])).toBe("Casa del río");
    expect(calendarShadowOriginName([shadow, { ...shadow, origin: { ...named, unitId: "other-origin", unitName: "Casa del río" } }])).toBeNull();
    expect(calendarShadowOriginName([shadow, { ...shadow, origin: { ...named, unitId: "another-origin", unitName: "Casa del bosque" } }])).toBeNull();
    expect(calendarShadowOriginName([{ ...shadow, origin: undefined }])).toBeNull();
    expect(calendarShadowOriginName([shadow, { ...shadow, origin: undefined }])).toBeNull();
  });
  it("prioritizes origin names and shortens one-night own guests", () => {
    expect(calendarBlockBarLabel(shadow)).toBe("↳ Casa del río · Ana");
    expect(calendarBlockBarLabel(named)).toBe("Ana María Pérez");
    expect(calendarBlockBarLabel({ ...named, end: "2026-12-27" })).toBe("Ana");
    expect(calendarBlockBarLabel(block)).toBe("Directa");
    expect(calendarBlockBarLabel({ ...block, end: "2026-12-27", channel: "airbnb", stay: { ...EMPTY_STAY, name: "  " } })).toBe("Airbnb");
    expect(calendarBlockBarLabel({ ...shadow, origin: undefined })).toBe("↳ otra unidad");
    expect(calendarBlockBarLabel({ ...shadow, origin: { ...block, unitName: "Casa del río" } })).toBe("↳ Casa del río");
  });
  it("keeps long and HTML origin names as escaped text in short labels", () => {
    const unitName = `<img src=x> ${"Casa".repeat(100)}`;
    const label = calendarBlockBarLabel({ ...shadow, origin: { ...named, unitName } });
    expect(label).toBe(`↳ ${unitName} · Ana`);
    const html = renderToStaticMarkup(createElement("span", null, label));
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  it("uses the configured unit and complete guest name, omitting only the unit in a single-unit bar", () => {
    expect(calendarBlockLabel(named, "Suite del jardín")).toBe("Suite del jardín · Ana María Pérez");
    expect(calendarBlockLabel(named, "Suite del jardín", { includeUnit: false })).toBe("Ana María Pérez");
  });
  it.each([
    [{ ...block }, "Directa"],
    [{ ...block, source: "ical", channel: "airbnb" }, "Airbnb"],
    [{ ...block, source: "ical", channel: "booking" }, "Booking"],
    [{ ...block, source: "ical", channel: "vrbo" }, "Vrbo"],
    [{ ...block, channel: "other" }, "Otro"],
  ] satisfies [CalendarBlock, string][])("falls back to the actual channel: %o", (reservation, channel) => {
    expect(calendarBlockLabel(reservation, "Unidad propia")).toBe(`Unidad propia · ${channel}`);
  });
  it("always identifies a manual block, even if stale stay data is present", () => {
    expect(calendarBlockLabel({ ...named, source: "manual" }, "Unidad propia")).toBe("Unidad propia · Bloqueado");
  });
  it("names the reason of a manual block and never invites a guest name on known blocks (SD-1169)", () => {
    expect(calendarBlockLabel({ ...block, source: "manual", reason: "maintenance" }, "Suite")).toBe("Suite · Mantenimiento");
    expect(calendarBlockPresentation({ ...block, source: "manual", reason: "personal" }).label).toBe("Uso personal");
    const blocked: CalendarBlock = { ...block, source: "ical", channel: "airbnb", icalBlocked: true, stay: EMPTY_STAY };
    expect(calendarNeedsGuestName(blocked)).toBe(false);
    expect(calendarBlockLabel(blocked, "Suite", { inviteGuestName: true })).toBe("Suite · Airbnb · no disponible");
  });
  it("explains shadows with the origin unit and its complete guest name", () => {
    expect(calendarBlockLabel(shadow, "Suite")).toBe("Suite · Ocupada por Casa del río · Ana María Pérez");
    expect(calendarBlockLabel(shadow, "Suite", { includeUnit: false })).toBe("Ocupada por Casa del río · Ana María Pérez");
  });
  it("never substitutes the shadow guest or a channel for a missing origin guest", () => {
    expect(calendarBlockLabel({ ...shadow, origin: { ...block, unitName: "Casa del río" } }, "Suite")).toBe("Suite · Ocupada por Casa del río");
    expect(calendarBlockLabel({ ...shadow, origin: undefined }, "Suite")).toBe("Suite · Ocupada por otra unidad");
  });
  it("invites adding a name only on unnamed Airbnb iCal stays", () => {
    const airbnb: CalendarBlock = { ...block, source: "ical", channel: "airbnb", stay: { ...EMPTY_STAY, name: "  " } };
    expect(calendarNeedsGuestName(airbnb)).toBe(true);
    expect(calendarBlockLabel(airbnb, "Suite", { includeUnit: false, inviteGuestName: true })).toBe("Airbnb · añadir nombre");
    expect(calendarBlockLabel(airbnb, "Suite", { inviteGuestName: true })).toBe("Suite · Airbnb · añadir nombre");
    expect(calendarNeedsGuestName({ ...airbnb, stay: named.stay })).toBe(false);
    expect(calendarNeedsGuestName({ ...airbnb, source: "booking" })).toBe(false);
    expect(calendarNeedsGuestName({ ...airbnb, channel: "booking" })).toBe(false);
    expect(calendarNeedsGuestName({ ...airbnb, derived: true })).toBe(false);
    expect(calendarBlockLabel({ ...airbnb, stay: named.stay }, "Suite", { inviteGuestName: true })).toBe("Suite · Ana María Pérez");
  });
  it("returns long and unusual names unchanged and renders them as escaped text", () => {
    const name = `María & <img src=x onerror=alert(1)> "雪" ${"Á".repeat(150)}`;
    const unit = "Cabaña <norte> & sur";
    const label = calendarBlockLabel({ ...named, stay: { ...EMPTY_STAY, name } }, unit);
    expect(label).toBe(`${unit} · ${name}`);
    const html = renderToStaticMarkup(createElement("span", { title: label }, label));
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;norte&gt;");
    expect(html).toContain("&amp;");
    expect(html).not.toContain("<img");
  });
});

describe("informational rows and pieces (SD-1192)", () => {
  const base = { unitId: "b", source: "ical" as const, note: null, derived: false, start: "2027-01-10", end: "2027-01-14" };
  const shadow = { ...base, id: "shadow", source: "manual" as const, derived: true };
  const info = { ...base, id: "info", icalBlocked: true, informational: true };
  it("returns the same list when there is none", () => {
    const blocks = [shadow, { ...base, id: "real" }];
    expect(arrangeInformational(blocks)).toBe(blocks);
  });
  it("shows the real stay first, then the note, and only the shadows that go beyond it", () => {
    const longer = { ...shadow, id: "longer", end: "2027-01-16" };
    const otherUnit = { ...shadow, id: "other", unitId: "a" };
    expect(arrangeInformational([shadow, longer, otherUnit, info, { ...base, id: "real" }]).map((b) => b.id)).toEqual(["real", "info", "longer", "other"]);
  });
  it("paints the note over a longer shadow", () => {
    const week = monthWeeks("2027-01")[2]; // Mon 11 .. Sun 17
    expect(weekBars([info, { ...shadow, id: "longer", end: "2027-01-16" }], week).map((bar) => bar.block.id)).toEqual(["longer", "info"]);
  });
  it("offers a Saywa block only over an unnamed Airbnb closure of an exclusive property", () => {
    const mirror = { ...base, id: "m", channel: "airbnb" as const, icalBlocked: true };
    expect(canBlockOverMirror(mirror, true, "2027-01-01")).toBe(true);
    expect(canBlockOverMirror(mirror, false, "2027-01-01")).toBe(false);
    expect(canBlockOverMirror(mirror, true, mirror.end)).toBe(false);
    expect(canBlockOverMirror({ ...mirror, informational: true }, true, "2027-01-01")).toBe(false);
    expect(canBlockOverMirror({ ...mirror, icalBlocked: false }, true, "2027-01-01")).toBe(false);
    expect(canBlockOverMirror({ ...mirror, channel: "booking" }, true, "2027-01-01")).toBe(false);
    expect(canBlockOverMirror({ ...mirror, stay: { ...EMPTY_STAY, name: "Ana" } }, true, "2027-01-01")).toBe(false);
  });
  it("asks for the guest name only once", () => {
    expect(calendarNeedsGuestName({ ...base, id: "1", channel: "airbnb" })).toBe(true);
    expect(calendarNeedsGuestName({ ...base, id: "2", channel: "airbnb", piece: true })).toBe(false);
  });
});
