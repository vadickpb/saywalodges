import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { isStay, stayKind } from "@/lib/domain/stay-kind";
import { z } from "zod";
import { env } from "@/lib/env";
import { requireModule } from "@/lib/modules";
import { getCalendarContext, readCalendar } from "./calendar";
import { getBookingsContext, listBookableUnits } from "./bookings";
import { listReminders } from "./stay-details";
import { addDays, monthBounds, todayInLima } from "@/lib/domain/dates";
import { assistantTools, rangeSchema, toolNameSchema, toolSchemas } from "@/lib/domain/assistant/tools";
import {
  answer,
  answerSchema,
  askSchema,
  historySchema,
  ASSISTANT_ERROR,
  AI_OFF,
  type AssistantAnswer,
  type AssistantCard,
} from "@/lib/domain/assistant/messages";
import {
  boundedAnswer,
  buildQuickAnswer,
  intentRange,
  quickIntentSchema,
} from "@/lib/domain/assistant/quick-intents";
import { assistantPrompt } from "@/lib/domain/assistant/prompt";
import { routeQuickIntent, smallTalkKind, looksLikeNoise } from "@/lib/domain/assistant/router";
import type { QuickIntentId } from "@/lib/domain/assistant/intent-schema";
import { boundToolResult, toolResultJSON } from "@/lib/domain/assistant/privacy";

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "Sin nombre";
const consumeSchema = z.object({
  ok: z.boolean(),
  used: z.number().int().nonnegative(),
  limit: z.number().int(),
});
type Context = NonNullable<Awaited<ReturnType<typeof getCalendarContext>>>;

async function context() {
  requireModule("assistant");
  const ctx = await getCalendarContext();
  const bookingCtx = await getBookingsContext();
  if (!ctx || !bookingCtx?.isOwner || ctx.orgId !== bookingCtx.orgId) {
    throw new Error(ASSISTANT_ERROR);
  }
  return ctx;
}

function stayEvents(start: string, end: string, from: string, to: string) {
  const events: ("Llega" | "Sale" | "Alojado")[] = [];
  if (start >= from && start <= to) {
    events.push("Llega");
  }
  if (end >= from && end <= to) {
    events.push("Sale");
  }
  if (!events.length) {
    events.push("Alojado");
  }
  return events;
}

async function stays(ctx: Context, raw: unknown): Promise<AssistantCard[]> {
  const { from, to, unitId } = toolSchemas.list_stays.parse(raw);
  const blocks = [];
  const units = new Map<string, string>();
  // Read the previous day to include first-day departures across month boundaries.
  // At the minimum supported civil date there is no previous day.
  let month = from === "0001-01-01" ? "0001-01" : addDays(from, -1).slice(0, 7);
  while (month <= to.slice(0, 7)) {
    const calendar = await readCalendar(ctx, month, unitId ?? undefined);
    if (calendar.invalidUnit) {
      throw new Error(ASSISTANT_ERROR);
    }
    blocks.push(...calendar.blocks);
    for (const unit of calendar.units) {
      units.set(unit.id, unit.name);
    }
    const next = monthBounds(month).endExclusive;
    if (!next) {
      break;
    }
    month = next.slice(0, 7);
  }
  const seen = new Set<string>();
  return blocks
    .filter((block) => {
      const unconfirmed = block.source === "booking" && block.booking?.status !== "confirmed";
      if (!isStay(stayKind(block)) || unconfirmed) {
        return false;
      }
      const key = `${block.unitId}:${block.start}:${block.end}`;
      if (seen.has(key) || block.start > to || block.end < from) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .map((block) => ({
      kind: "stay",
      unit: units.get(block.unitId) ?? "Unidad",
      name: firstName(block.stay?.name),
      checkIn: block.start,
      checkOut: block.end,
      events: stayEvents(block.start, block.end, from, to),
    }));
}

async function unitNames(ctx: Context) {
  const result = await ctx.supabase.from("units").select("id, name").eq("org_id", ctx.orgId);
  if (result.error) {
    throw new Error(ASSISTANT_ERROR);
  }
  return new Map(result.data.map((unit) => [unit.id, unit.name]));
}

async function readBalancePage(ctx: Context, offset: number) {
  const result = await ctx.supabase
    .from("bookings")
    .select("id, unit_id, guest_name, guest_id, total_cents, currency")
    .eq("org_id", ctx.orgId)
    .eq("status", "confirmed")
    .gte("check_out", addDays(todayInLima(), -60))
    .order("id")
    .range(offset, offset + 99);
  if (result.error) {
    throw new Error(ASSISTANT_ERROR);
  }
  return result.data;
}
type BalanceBooking = Awaited<ReturnType<typeof readBalancePage>>[number];

async function approvedPaymentTotals(ctx: Context, rows: BalanceBooking[]) {
  const totals = new Map<string, number>();
  // A booking can have many approved payments: paginate rather than silently cap totals.
  for (let offset = 0; ; offset += 1000) {
    const result = await ctx.supabase
      .from("payments")
      .select("booking_id, amount_cents")
      .eq("org_id", ctx.orgId)
      .eq("status", "approved")
      .in(
        "booking_id",
        rows.map((booking) => booking.id),
      )
      .order("id")
      .range(offset, offset + 999);
    if (result.error) {
      throw new Error(ASSISTANT_ERROR);
    }
    for (const payment of result.data) {
      totals.set(payment.booking_id, (totals.get(payment.booking_id) ?? 0) + payment.amount_cents);
    }
    if (result.data.length < 1000) {
      break;
    }
  }
  return totals;
}

async function guestNames(ctx: Context, rows: BalanceBooking[]) {
  const ids = rows.flatMap((booking) => (booking.guest_id ? [booking.guest_id] : []));
  const names = new Map<string, string>();
  if (!ids.length) {
    return names;
  }
  const result = await ctx.supabase.from("guests").select("id, name").eq("org_id", ctx.orgId).in("id", ids);
  if (result.error) {
    throw new Error(ASSISTANT_ERROR);
  }
  for (const guest of result.data) {
    names.set(guest.id, guest.name);
  }
  return names;
}

async function balances(ctx: Context): Promise<AssistantCard[]> {
  const cards: AssistantCard[] = [];
  const units = await unitNames(ctx);
  for (let offset = 0; ; offset += 100) {
    const rows = await readBalancePage(ctx, offset);
    if (!rows.length) {
      break;
    }
    const paid = await approvedPaymentTotals(ctx, rows);
    const guests = await guestNames(ctx, rows);
    for (const booking of rows) {
      const balanceCents = booking.total_cents - (paid.get(booking.id) ?? 0);
      if (balanceCents <= 0) {
        continue;
      }
      const name = booking.guest_name ?? (booking.guest_id ? guests.get(booking.guest_id) : null);
      cards.push({
        kind: "balance",
        unit: units.get(booking.unit_id) ?? "Unidad",
        name: firstName(name),
        balanceCents,
        currency: booking.currency,
      });
    }
    if (rows.length < 100) {
      break;
    }
  }
  return cards;
}

async function reminders(raw: unknown) {
  const { from, to } = rangeSchema.parse(raw);
  return (await listReminders(from, to)).map((reminder) => ({
    date: reminder.remindOn,
    name: firstName(reminder.name),
    note: reminder.note?.slice(0, 500) ?? "",
    requests: reminder.requests,
  }));
}

async function quickAnswer(ctx: Context, intent: z.infer<typeof quickIntentSchema>) {
  const range = intentRange(intent, todayInLima());
  if (intent === "new_booking") {
    return buildQuickAnswer(intent, []);
  }
  if (intent === "reminders") {
    const lines = (await reminders(range)).map((reminder) => {
      const description = reminder.note.slice(0, 120) || reminder.requests.join(", ") || "Revisar estadía";
      return `${reminder.date} · ${reminder.name}: ${description}`;
    });
    return buildQuickAnswer(intent, [], lines);
  }
  const cards = intent === "balances" ? await balances(ctx) : await stays(ctx, { ...range, unitId: null });
  return buildQuickAnswer(intent, cards);
}

export async function answerQuickIntent(raw: unknown): Promise<AssistantAnswer> {
  const intent = quickIntentSchema.parse(raw);
  const ctx = await context();
  return answerQuickIntentWithContext(ctx, intent);
}

async function answerQuickIntentWithContext(ctx: Context, intent: QuickIntentId): Promise<AssistantAnswer> {
  try {
    return answerSchema.parse(await quickAnswer(ctx, intent));
  } catch {
    return answer(ASSISTANT_ERROR);
  }
}

export async function assistantUsage() {
  const ctx = await context();
  const result = await ctx.supabase.rpc("assistant_usage_summary", { p_org_id: ctx.orgId });
  const parsed = z.object({ messages: z.number().int().nonnegative() }).safeParse(result.data);
  return {
    used: !result.error && parsed.success ? parsed.data.messages : null,
    limit: env.ASSISTANT_MONTHLY_LIMIT,
  };
}

async function draftBooking(ctx: Context, input: unknown, cards: AssistantCard[]) {
  const draft = toolSchemas.draft_booking.parse(input);
  const bookingCtx = await getBookingsContext();
  if (!bookingCtx || bookingCtx.orgId !== ctx.orgId) {
    throw new Error(ASSISTANT_ERROR);
  }
  const units = await listBookableUnits(bookingCtx);
  const unit = units.find(
    (candidate) => candidate.id === draft.unitId && draft.guests <= candidate.maxGuests,
  );
  if (!unit) {
    throw new Error(ASSISTANT_ERROR);
  }
  const result = await ctx.supabase
    .from("properties")
    .select("currency")
    .eq("id", ctx.propertyId)
    .eq("org_id", ctx.orgId)
    .single();
  if (result.error) {
    throw new Error(ASSISTANT_ERROR);
  }
  cards.push({
    kind: "draft",
    unit: unit.name,
    currency: result.data.currency,
    bookingId: crypto.randomUUID(),
    paymentId: crypto.randomUUID(),
    input: draft,
  });
  // No phone or note is echoed back to the provider.
  return {
    draft: true,
    unit: unit.name,
    checkIn: draft.checkIn,
    checkOut: draft.checkOut,
    guests: draft.guests,
    name: firstName(draft.name),
    requiresOwnerConfirmation: true,
  };
}

async function executeTool(ctx: Context, name: string, raw: unknown, cards: AssistantCard[]) {
  const tool = toolNameSchema.parse(name);
  // The SDK parses input; a text payload still goes through JSON.parse and local Zod validation.
  const input: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (tool === "list_stays" || tool === "get_balances") {
    if (tool === "get_balances") {
      toolSchemas.get_balances.parse(input);
    }
    const result = tool === "list_stays" ? await stays(ctx, input) : await balances(ctx);
    cards.push(...result);
    return result;
  }
  if (tool === "get_reminders") {
    return reminders(input);
  }
  if (tool === "list_units") {
    toolSchemas.list_units.parse(input);
    const bookingCtx = await getBookingsContext();
    if (!bookingCtx || bookingCtx.orgId !== ctx.orgId) {
      throw new Error(ASSISTANT_ERROR);
    }
    return listBookableUnits(bookingCtx);
  }
  return draftBooking(ctx, input, cards);
}

type AssistantResponse = Pick<Anthropic.Message, "content" | "stop_reason"> & {
  usage: Pick<
    Anthropic.Usage,
    "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens"
  >;
};
export type AssistantClient = {
  messages: {
    create: (
      params: Anthropic.MessageCreateParamsNonStreaming,
      options?: { signal?: AbortSignal },
    ) => Promise<AssistantResponse>;
  };
};

export function assistantMessages(
  history: z.infer<typeof historySchema>,
  text: string,
): Anthropic.MessageParam[] {
  const recent = history.slice(-10);
  while (recent[0]?.role === "assistant") {
    recent.shift();
  }
  return [
    ...recent.map((message) => ({ role: message.role, content: message.content })),
    { role: "user", content: `Hoy en Lima: ${todayInLima()}.\n${text}` },
  ];
}

function buildRequest(messages: Anthropic.MessageParam[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: env.ASSISTANT_MODEL,
    max_tokens: 2000,
    output_config: { effort: "low" },
    cache_control: { type: "ephemeral" },
    system: assistantPrompt(env.ASSISTANT_NAME),
    tools: assistantTools,
    tool_choice: { type: "auto" },
    messages,
  };
}

async function toolResults(ctx: Context, content: Anthropic.ContentBlock[], cards: AssistantCard[]) {
  const results: Anthropic.ToolResultBlockParam[] = [];
  for (const block of content) {
    if (block.type !== "tool_use") {
      continue;
    }
    try {
      const result = await executeTool(ctx, block.name, block.input, cards);
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: toolResultJSON(boundToolResult(result)),
      });
    } catch {
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        is_error: true,
        content: "No se pudo consultar o validar esos datos. Revisa la unidad, las fechas y los importes.",
      });
    }
  }
  return results;
}

async function recordTokens(ctx: Context, input: number, output: number) {
  if (!input && !output) {
    return;
  }
  try {
    const result = await ctx.supabase.rpc("assistant_record_tokens", {
      p_org_id: ctx.orgId,
      p_input: input,
      p_output: output,
    });
    if (result.error) {
      console.error("assistant.tokens_failed");
    }
  } catch {
    console.error("assistant.tokens_failed");
  }
}

export async function askAssistant(
  history: unknown,
  text: unknown,
  client?: AssistantClient,
): Promise<AssistantAnswer> {
  const input = askSchema.parse({ history, text });
  const ctx = await context();
  const intent = routeQuickIntent(input.text);
  if (intent) {
    return answerQuickIntentWithContext(ctx, intent);
  }
  const suggestions: QuickIntentId[] = ["today", "balances", "reminders", "new_booking"];
  const kind = smallTalkKind(input.text);
  if (kind) {
    const replies = {
      greeting: `¡Hola! Soy ${env.ASSISTANT_NAME} 👋. Aquí estoy para ayudarte con tu alojamiento.`,
      thanks: "¡Con gusto!",
      goodbye: "¡Hasta pronto!",
      acknowledgement: "Listo 👍",
    };
    return answer(replies[kind], suggestions);
  }
  if (looksLikeNoise(input.text)) {
    return answer("No te entendí 🙈. Prueba con una de estas opciones:", suggestions);
  }
  if (!env.ANTHROPIC_API_KEY || env.ASSISTANT_MONTHLY_LIMIT === 0) {
    return answer(AI_OFF, suggestions);
  }
  if (input.text.length > 500) {
    return answer("Tu mensaje es un poco largo. Prueba con una consulta de hasta 500 caracteres.", suggestions);
  }
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const consumed = await ctx.supabase.rpc("assistant_consume", {
      p_org_id: ctx.orgId,
      p_limit: env.ASSISTANT_MONTHLY_LIMIT,
    });
    const quota = consumeSchema.safeParse(consumed.data);
    if (consumed.error || !quota.success) {
      return answer(ASSISTANT_ERROR);
    }
    if (!quota.data.ok) {
      return answer("Llegaste al límite del mes. Los botones gratuitos siguen disponibles.");
    }
    const anthropic =
      client ??
      new Anthropic({
        apiKey: env.ANTHROPIC_API_KEY,
        maxRetries: 0,
        timeout: 25000,
      });
    const messages = assistantMessages(input.history, input.text);
    const cards: AssistantCard[] = [];
    const signal = AbortSignal.timeout(25000);
    for (let iteration = 0; iteration < 4; iteration++) {
      const response = await anthropic.messages.create(buildRequest(messages), { signal });
      inputTokens +=
        response.usage.input_tokens +
        (response.usage.cache_creation_input_tokens ?? 0) +
        (response.usage.cache_read_input_tokens ?? 0);
      outputTokens += response.usage.output_tokens;
      if (response.stop_reason === "refusal") {
        return answer("No puedo ayudar con esa solicitud. Prueba una consulta sobre tu alojamiento.");
      }
      if (response.stop_reason === "max_tokens") {
        return answer("La respuesta fue demasiado larga. Prueba una consulta más breve.");
      }
      messages.push({ role: "assistant", content: response.content });
      if (response.stop_reason !== "tool_use") {
        const reply = response.content
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join("\n");
        return answerSchema.parse({
          ...boundedAnswer(reply || "Revisa los datos en las tarjetas.", cards),
          fromModel: reply ? true : undefined,
        });
      }
      messages.push({ role: "user", content: await toolResults(ctx, response.content, cards) });
    }
    return answer("Necesito más pasos para responder. Prueba una consulta más concreta.");
  } catch (error) {
    const errorName =
      error instanceof Anthropic.RateLimitError
        ? "RateLimitError"
        : error instanceof Anthropic.APIError
          ? "APIError"
          : "AssistantError";
    console.error("assistant.failed", { errorName });
    return answer(ASSISTANT_ERROR);
  } finally {
    await recordTokens(ctx, inputTokens, outputTokens);
  }
}
