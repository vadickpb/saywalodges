import { z } from "zod";
import { format } from "@/lib/domain/format";
import { ICAL_CHANNELS } from "@/lib/domain/ical-feeds";
import { emailMessages, type EmailLang } from "./messages";
import { DEFAULT_BRAND_NAME } from "./config";

// Every template is a pure function (lang, props) → EmailContent. One shared
// layout renders it to HTML and one function to plain text, so a new template
// (SD-407) is copy + props schema, not markup.
export type EmailContent = {
  subject: string;
  preheader: string;
  heading: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
};

// Anything that reaches a template prop is user-controlled (guest names...).
// Strip control characters (CR/LF would otherwise reach the subject) and cap
// length. HTML escaping is done by React when the layout renders.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
export const cleanText = (value: string, max: number) => value.replace(CONTROL_CHARS, " ").trim().slice(0, max);

export const httpsUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "must be an https URL");

// No .max(): a unit name the database accepts (up to 200 characters) must not make the
// alert fail validation and vanish silently; it is shortened to 100 instead.
const displayName = z
  .string()
  .transform((value) => cleanText(value, 100))
  .optional();

// `build` validates its props with the schema first, so callers can pass raw,
// untrusted values; invalid ones throw a ZodError.
function defineTemplate<S extends z.ZodType>(schema: S, build: (lang: EmailLang, props: z.output<S>, brand: string) => EmailContent) {
  return { build: (lang: EmailLang, raw: z.input<S>, brand: string = DEFAULT_BRAND_NAME): EmailContent => build(lang, schema.parse(raw), brand) };
}

// SD-1138: items of the owner digest (database values; the free text was typed by guests or the owner).
const digestText = (max: number) => z.string().transform((v) => cleanText(v, max));
const digestStay = z.object({
  date: z.iso.date(), unit: digestText(200), name: digestText(200).nullable(), phone: digestText(30).nullable(),
  guests: z.number().int().min(1).max(100).nullable(), channel: digestText(30).nullable(),
});
const digestReminder = z.object({ date: z.iso.date(), unit: digestText(200), name: digestText(200).nullable(), phone: digestText(30).nullable(), note: digestText(500).nullable() });
const digestBalance = z.object({
  checkIn: z.iso.date(), checkOut: z.iso.date(), unit: digestText(200), name: digestText(200).nullable(),
  currency: z.enum(["PEN", "USD"]), balanceCents: z.number().int().min(1).max(10_000_000_000),
});

export const bookingEvents = ["received", "confirmed", "rejected", "arrival", "owner_booking", "owner_voucher"] as const;
export const templates = {
  booking: defineTemplate(z.object({
    event: z.enum(bookingEvents), unit: z.string().transform(v => cleanText(v, 200)),
    checkIn: z.iso.date(), checkOut: z.iso.date(),
    instructions: z.string().trim().min(1).max(4000).optional(),
  }).refine(p => p.event !== "arrival" || Boolean(p.instructions)), (lang, props, brand) => {
    const m = emailMessages[lang].booking;
    const body = props.event === "arrival" ? cleanText(props.instructions ?? "", 4000)
      : m[`${props.event}Body`];
    return {
      subject: `${m[props.event]} · ${brand}`, preheader: m[props.event], heading: m[props.event],
      paragraphs: [format(m.stay, { unit: props.unit, checkIn: props.checkIn, checkOut: props.checkOut }), body],
    };
  }),
  test: defineTemplate(z.object({ name: displayName }), (lang, props, brand) => {
    const m = emailMessages[lang].test;
    return {
      subject: format(m.subject, { brand }),
      preheader: m.preheader,
      heading: m.heading,
      paragraphs: [props.name ? format(m.greeting, { name: props.name }) : m.greetingAnonymous, format(m.body, { brand }), m.note],
    };
  }),
  // SD-307. Business data only (channel + unit name): no guest names, dates, URLs of feeds or amounts.
  icalConflict: defineTemplate(
    z.object({ channel: z.enum(ICAL_CHANNELS), unitName: displayName, count: z.number().int().min(1).max(100000), url: httpsUrl.optional() }),
    (lang, props, brand) => {
      const m = emailMessages[lang].icalConflict;
      const vars = { channel: emailMessages[lang].channels[props.channel], unit: props.unitName ?? "-", count: String(props.count) };
      return {
        subject: format(m.subject, { brand }),
        preheader: m.preheader,
        heading: m.heading,
        paragraphs: [m.greeting, format(props.count === 1 ? m.bodyOne : m.bodyMany, vars), m.note],
        ...(props.url ? { cta: { label: m.cta, url: props.url } } : {}),
      };
    },
  ),
  icalFeedDown: defineTemplate(
    z.object({ channel: z.enum(ICAL_CHANNELS), unitName: displayName, url: httpsUrl.optional() }),
    (lang, props, brand) => {
      const m = emailMessages[lang].icalFeedDown;
      return {
        subject: format(m.subject, { brand }),
        preheader: m.preheader,
        heading: m.heading,
        paragraphs: [m.greeting, format(m.body, { channel: emailMessages[lang].channels[props.channel], unit: props.unitName ?? "-" }), m.note],
        ...(props.url ? { cta: { label: m.cta, url: props.url } } : {}),
      };
    },
  ),
  // SD-1138. Owner digest. Props come from cron_claim_owner_digest (database values); names and notes are guest-typed, so they are cleaned.
  ownerDigest: defineTemplate(
    z.object({
      date: z.iso.date(),
      arrivals: z.array(digestStay).max(25), departures: z.array(digestStay).max(25),
      reminders: z.array(digestReminder).max(25), balances: z.array(digestBalance).max(25),
    }),
    (lang, props, brand) => {
      const m = emailMessages[lang].ownerDigest;
      const tomorrow = new Date(Date.parse(`${props.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const when = (day: string) => (day === props.date ? m.today : day === tomorrow ? m.tomorrow : day);
      const label = (name: string | null) => name ?? m.noName;
      const extraOf = (parts: (string | null)[]) => parts.filter(Boolean).map((v) => ` · ${v}`).join("");
      const channelOf = (c: string | null) => (c === null ? null : c === "direct" ? m.direct : (emailMessages[lang].channels as Record<string, string>)[c] ?? c);
      const stay = (i: z.output<typeof digestStay>) => format(m.stay, { when: when(i.date), unit: i.unit, name: label(i.name),
        extra: extraOf([i.guests === null ? null : `${i.guests} p.`, i.phone, channelOf(i.channel)]) });
      const section = (title: string, count: number, lines: string[]) => (count === 0 ? [] : [format(title, { count: String(count) }), ...lines]);
      const paragraphs = [
        ...section(m.arrivals, props.arrivals.length, props.arrivals.map(stay)),
        ...section(m.departures, props.departures.length, props.departures.map(stay)),
        ...section(m.reminders, props.reminders.length, props.reminders.map((i) => format(m.reminder, { unit: i.unit, name: label(i.name), extra: extraOf([i.note, i.phone]) }))),
        ...section(m.balances, props.balances.length, props.balances.map((i) => format(m.balance, {
          unit: i.unit, name: label(i.name), checkIn: i.checkIn, checkOut: i.checkOut, amount: `${i.currency} ${(i.balanceCents / 100).toFixed(2)}` }))),
      ];
      const capped = [props.arrivals, props.departures, props.reminders, props.balances].some((l) => l.length >= 25);
      return {
        subject: format(m.subject, { date: props.date, brand }), preheader: m.preheader, heading: m.heading,
        paragraphs: [...paragraphs, ...(capped ? [m.moreItems] : []), m.note],
      };
    },
  ),
  // SD-1111. Owner-facing notification of a vendor-site lead; props come from leadSchema (already cleaned).
  vendorLead: defineTemplate(
    z.object({
      name: z.string().transform((v) => cleanText(v, 100)), email: z.string().transform((v) => cleanText(v, 254)),
      phone: z.string().transform((v) => cleanText(v, 30)).optional(), properties: z.enum(["1", "2-3", "4+"]),
      package: z.enum(["base", "pro", "unsure"]), message: z.string().transform((v) => cleanText(v, 1000)).optional(),
    }),
    (lang, props, brand) => {
      const m = emailMessages[lang].vendorLead;
      return {
        subject: format(m.subject, { brand }), preheader: m.preheader, heading: m.heading,
        paragraphs: [
          format(m.lines, { name: props.name, email: props.email, phone: props.phone || m.none }),
          format(m.details, { properties: props.properties, package: props.package }),
          ...(props.message ? [format(m.messageLabel, { message: props.message })] : []),
        ],
      };
    },
  ),
};

export type TemplateName = keyof typeof templates;
export type TemplateInput<N extends TemplateName> = Parameters<(typeof templates)[N]["build"]>[1];
export type EmailMessage = { [N in TemplateName]: { template: N; lang: EmailLang; props: TemplateInput<N> } }[TemplateName];

export function buildContent(message: EmailMessage, brand: string = DEFAULT_BRAND_NAME): EmailContent {
  // Safe: `template` and `props` are tied together by the EmailMessage union.
  return (templates[message.template].build as (lang: EmailLang, props: unknown, brand: string) => EmailContent)(message.lang, message.props, brand);
}
