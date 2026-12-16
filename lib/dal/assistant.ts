import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { env } from "@/lib/env";
import { requireModule } from "@/lib/modules";
import { getCalendarContext, readCalendar } from "./calendar";
import { getBookingsContext, listBookableUnits } from "./bookings";
import { listReminders } from "./stay-details";
import { addDays, monthBounds, todayInLima } from "@/lib/domain/dates";
import { assistantTools, rangeSchema, toolNameSchema, toolSchemas } from "@/lib/domain/assistant/tools";
import { answer, answerSchema, askSchema, ASSISTANT_ERROR, AI_OFF, type AssistantAnswer, type AssistantCard } from "@/lib/domain/assistant/messages";
import { buildQuickAnswer, intentRange, quickIntentSchema } from "@/lib/domain/assistant/quick-intents";
import { assistantPrompt } from "@/lib/domain/assistant/prompt";
import { toolResultJSON } from "@/lib/domain/assistant/privacy";

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "Sin nombre";
const consumeSchema = z.object({ ok: z.boolean(), used: z.number().int().nonnegative(), limit: z.number().int() });
type Context = NonNullable<Awaited<ReturnType<typeof getCalendarContext>>>;
async function context() {
  requireModule("assistant");
  const ctx = await getCalendarContext();
  const bookingCtx = await getBookingsContext();
  if (!ctx || !bookingCtx?.isOwner || ctx.orgId !== bookingCtx.orgId) throw new Error(ASSISTANT_ERROR);
  return ctx;
}

async function stays(ctx: Context, raw: unknown): Promise<AssistantCard[]> {
  const { from, to, unitId } = toolSchemas.list_stays.parse(raw);
  // Include check-outs on the first day, including across a month boundary.
  const blocks = [];
  const units = new Map<string, string>();
  let month = from === "0001-01-01" ? "0001-01" : addDays(from, -1).slice(0, 7);
  while (month <= to.slice(0, 7)) {
    const calendar = await readCalendar(ctx, month, unitId ?? undefined);
    if (calendar.invalidUnit) throw new Error(ASSISTANT_ERROR);
    blocks.push(...calendar.blocks);
    for (const u of calendar.units) units.set(u.id, u.name);
    const next = monthBounds(month).endExclusive;
    if (!next) break;
    month = next.slice(0, 7);
  }
  const seen = new Set<string>();
  return blocks.filter((b) => {
    if (b.derived || b.source === "manual" || (b.source === "booking" && b.booking?.status !== "confirmed")) return false;
    const key = `${b.unitId}:${b.start}:${b.end}`;
    if (seen.has(key) || b.start > to || b.end < from) return false;
    seen.add(key); return true;
  }).map((b) => ({ kind: "stay", unit: units.get(b.unitId) ?? "Unidad", name: firstName(b.stay?.name), checkIn: b.start, checkOut: b.end }));
}

async function balances(ctx: Context): Promise<AssistantCard[]> {
  const cards: AssistantCard[] = [];
  const units = await ctx.supabase.from("units").select("id, name").eq("org_id", ctx.orgId);
  if (units.error) throw new Error(ASSISTANT_ERROR);
  const names = new Map(units.data.map((u) => [u.id, u.name]));
  for (let offset = 0; ; offset += 100) {
    const bookings = await ctx.supabase.from("bookings").select("id, unit_id, guest_name, guest_id, total_cents, currency")
      .eq("org_id", ctx.orgId).eq("status", "confirmed").order("id").range(offset, offset + 99);
    if (bookings.error) throw new Error(ASSISTANT_ERROR);
    const rows = bookings.data;
    if (!rows.length) break;
    const paid = new Map<string, number>();
    // Paginate payments as a booking can have many approved payments.
    for (let p = 0; ; p += 1000) {
      const payments = await ctx.supabase.from("payments").select("booking_id, amount_cents").eq("org_id", ctx.orgId)
        .eq("status", "approved").in("booking_id", rows.map((b) => b.id)).order("id").range(p, p + 999);
      if (payments.error) throw new Error(ASSISTANT_ERROR);
      for (const payment of payments.data) paid.set(payment.booking_id, (paid.get(payment.booking_id) ?? 0) + payment.amount_cents);
      if (payments.data.length < 1000) break;
    }
    const ids = rows.flatMap((b) => b.guest_id ? [b.guest_id] : []);
    const guests = ids.length ? await ctx.supabase.from("guests").select("id, name").eq("org_id", ctx.orgId).in("id", ids) : { data: [], error: null };
    if (guests.error) throw new Error(ASSISTANT_ERROR);
    const guestsById = new Map(guests.data.map((g) => [g.id, g.name]));
    for (const b of rows) {
      const balanceCents = b.total_cents - (paid.get(b.id) ?? 0);
      if (balanceCents > 0) cards.push({ kind: "balance", unit: names.get(b.unit_id) ?? "Unidad", name: firstName(b.guest_name ?? (b.guest_id ? guestsById.get(b.guest_id) : null)), balanceCents, currency: b.currency });
    }
    if (rows.length < 100) break;
  }
  return cards;
}

async function reminders(raw: unknown) {
  const { from, to } = rangeSchema.parse(raw);
  return (await listReminders(from, to)).map((r) => ({ date: r.remindOn, name: firstName(r.name), note: r.note?.slice(0, 500) ?? "", requests: r.requests }));
}

export async function answerQuickIntent(raw: unknown): Promise<AssistantAnswer> {
  const intent = quickIntentSchema.parse(raw);
  const ctx = await context();
  try {
    const range = intentRange(intent, todayInLima());
    if (intent === "new_booking") return answerSchema.parse(buildQuickAnswer(intent, []));
    if (intent === "reminders") return answerSchema.parse(buildQuickAnswer(intent, [], (await reminders(range)).map((r) => `${r.date} · ${r.name}: ${r.note.slice(0, 120) || r.requests.join(", ") || "Revisar estadía"}`)));
    return answerSchema.parse(buildQuickAnswer(intent, intent === "balances" ? await balances(ctx) : await stays(ctx, { ...range, unitId: null })));
  } catch { return answer(ASSISTANT_ERROR); }
}

export async function assistantUsage() {
  const ctx = await context();
  const { data, error } = await ctx.supabase.rpc("assistant_usage_summary", { p_org_id: ctx.orgId });
  const parsed = z.object({ messages: z.number().int().nonnegative() }).safeParse(data);
  return { used: !error && parsed.success ? parsed.data.messages : null, limit: env.ASSISTANT_MONTHLY_LIMIT };
}

async function executeTool(ctx: Context, name: string, raw: unknown, cards: AssistantCard[]) {
  const tool = toolNameSchema.parse(name);
  // SDK already parses input; a text payload from a mock/provider still goes through JSON.parse and zod.
  const input: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (tool === "list_stays") { const result = await stays(ctx, input); cards.push(...result); return result; }
  if (tool === "get_balances") { toolSchemas.get_balances.parse(input); const result = await balances(ctx); cards.push(...result); return result; }
  if (tool === "get_reminders") return reminders(input);
  const bookingCtx = await getBookingsContext();
  if (!bookingCtx || bookingCtx.orgId !== ctx.orgId) throw new Error(ASSISTANT_ERROR);
  if (tool === "list_units") { toolSchemas.list_units.parse(input); return listBookableUnits(bookingCtx); }
  const draft = toolSchemas.draft_booking.parse(input);
  const units = await listBookableUnits(bookingCtx);
  const unit = units.find((u) => u.id === draft.unitId && draft.guests <= u.maxGuests);
  if (!unit) throw new Error(ASSISTANT_ERROR);
  const currencyResult = await ctx.supabase.from("properties").select("currency").eq("id", ctx.propertyId).eq("org_id", ctx.orgId).single();
  if (currencyResult.error) throw new Error(ASSISTANT_ERROR);
  const card = { kind: "draft" as const, unit: unit.name, currency: currencyResult.data.currency, bookingId: crypto.randomUUID(), paymentId: crypto.randomUUID(), input: draft };
  cards.push(card);
  // No phone or note is echoed back to the provider.
  return { draft: true, unit: unit.name, checkIn: draft.checkIn, checkOut: draft.checkOut, guests: draft.guests, name: firstName(draft.name), requiresOwnerConfirmation: true };
}

type AssistantResponse = Pick<Anthropic.Message, "content" | "stop_reason"> & { usage: Pick<Anthropic.Usage, "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens"> };
export type AssistantClient = { messages: { create: (params: Anthropic.MessageCreateParamsNonStreaming, options?: { signal?: AbortSignal }) => Promise<AssistantResponse> } };
export async function askAssistant(history: unknown, text: unknown, client?: AssistantClient): Promise<AssistantAnswer> {
  const input = askSchema.parse({ history, text });
  const ctx = await context();
  if (!env.ANTHROPIC_API_KEY || env.ASSISTANT_MONTHLY_LIMIT === 0) return answer(AI_OFF);
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const consumed = await ctx.supabase.rpc("assistant_consume", { p_org_id: ctx.orgId, p_limit: env.ASSISTANT_MONTHLY_LIMIT });
    const quota = consumeSchema.safeParse(consumed.data);
    if (consumed.error || !quota.success) return answer(ASSISTANT_ERROR);
    if (!quota.data.ok) return answer("Llegaste al límite del mes. Los botones gratuitos siguen disponibles.");
    const anthropic = client ?? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 25000 });
    const messages: Anthropic.MessageParam[] = [...input.history.slice(-10).map((m) => ({ role: m.role, content: m.content })), { role: "user", content: `Hoy en Lima: ${todayInLima()}.\n${input.text}` }];
    const cards: AssistantCard[] = [];
    const signal = AbortSignal.timeout(25000);
    for (let iteration = 0; iteration < 4; iteration++) {
      const response = await anthropic.messages.create({ model: env.ASSISTANT_MODEL, max_tokens: 2000, output_config: { effort: "low" }, cache_control: { type: "ephemeral" }, system: assistantPrompt(env.ASSISTANT_NAME), tools: assistantTools, tool_choice: { type: "auto" }, messages }, { signal });
      inputTokens += response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
      outputTokens += response.usage.output_tokens;
      if (response.stop_reason === "refusal") return answer("No puedo ayudar con esa solicitud. Prueba una consulta sobre tu alojamiento.");
      if (response.stop_reason === "max_tokens") return answer("La respuesta fue demasiado larga. Prueba una consulta más breve.");
      messages.push({ role: "assistant", content: response.content });
      if (response.stop_reason !== "tool_use") {
        const text = response.content.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n");
        return answerSchema.parse({ text: text || "Revisa los datos en las tarjetas.", cards });
      }
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) if (block.type === "tool_use") {
        try { results.push({ type: "tool_result", tool_use_id: block.id, content: toolResultJSON(await executeTool(ctx, block.name, block.input, cards)) }); }
        catch { results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: "No se pudo consultar o validar esos datos. Revisa la unidad, las fechas y los importes." }); }
      }
      messages.push({ role: "user", content: results });
    }
    return answer("Necesito más pasos para responder. Prueba una consulta más concreta.");
  } catch (error) {
    const errorName = error instanceof Anthropic.RateLimitError ? "RateLimitError" : error instanceof Anthropic.APIError ? "APIError" : "AssistantError";
    console.error("assistant.failed", { errorName });
    return answer(ASSISTANT_ERROR);
  } finally {
    if (inputTokens || outputTokens) {
      try { const result = await ctx.supabase.rpc("assistant_record_tokens", { p_org_id: ctx.orgId, p_input: inputTokens, p_output: outputTokens }); if (result.error) console.error("assistant.tokens_failed"); }
      catch { console.error("assistant.tokens_failed"); }
    }
  }
}
