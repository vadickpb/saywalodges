import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  bookingsContext: vi.fn(),
  calendar: vi.fn(),
  units: vi.fn(),
  reminders: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  require: vi.fn(),
  env: {
    ANTHROPIC_API_KEY: "test",
    ASSISTANT_MONTHLY_LIMIT: 300,
    ASSISTANT_MODEL: "claude-haiku-5-5",
    ASSISTANT_NAME: "Luma",
  },
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/modules", () => ({ requireModule: mocks.require }));
vi.mock("./calendar", () => ({ getCalendarContext: mocks.context, readCalendar: mocks.calendar }));
vi.mock("./bookings", () => ({ getBookingsContext: mocks.bookingsContext, listBookableUnits: mocks.units }));
vi.mock("./stay-details", () => ({ listReminders: mocks.reminders }));
import {
  askAssistant,
  answerQuickIntent,
  assistantUsage,
  assistantMessages,
  type AssistantClient,
} from "./assistant";
import { ASSISTANT_ERROR } from "@/lib/domain/assistant/messages";
const ID = "00000000-0000-4000-8000-000000000001";
const ctx = { orgId: ID, propertyId: ID, supabase: { rpc: mocks.rpc, from: mocks.from } };
const tool = (name: string, input: unknown, id = "tool1"): Anthropic.ToolUseBlock => ({
  type: "tool_use",
  id,
  name,
  input,
  caller: { type: "direct" },
});
const response = (
  content: Anthropic.ContentBlock[] = [{ type: "text", text: "Listo para revisar.", citations: null }],
  stop_reason: Anthropic.StopReason = "end_turn",
) => ({
  content,
  stop_reason,
  usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 },
});
function client(...responses: ReturnType<typeof response>[]) {
  const create = vi.fn<AssistantClient["messages"]["create"]>();
  for (const r of responses) {
    create.mockResolvedValueOnce(r);
  }
  return { messages: { create } };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T15:00:00Z"));
  mocks.env.ANTHROPIC_API_KEY = "test";
  mocks.env.ASSISTANT_MONTHLY_LIMIT = 300;
  mocks.require.mockImplementation(() => {});
  mocks.context.mockResolvedValue(ctx);
  mocks.bookingsContext.mockResolvedValue({ ...ctx, isOwner: true });
  mocks.rpc.mockImplementation(async (name: string) => ({
    data: name === "assistant_consume" ? { ok: true, used: 1, limit: 300 } : { messages: 1 },
    error: null,
  }));
  mocks.units.mockResolvedValue([{ id: ID, name: "Cabaña 1", maxGuests: 4 }]);
  mocks.calendar.mockResolvedValue({
    units: [{ id: ID, name: "Cabaña 1" }],
    blocks: [
      {
        id: "block",
        unitId: ID,
        start: "2026-12-16",
        end: "2026-12-18",
        source: "ical",
        derived: false,
        stay: { name: "Ana Pérez", phone: "987654321" },
      },
    ],
  });
  mocks.reminders.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("assistant DAL", () => {
  it("routes typed quick requests before AI, quota and the missing-key check", async () => {
    const ai = client();
    for (const key of ["test", ""]) {
      mocks.env.ANTHROPIC_API_KEY = key;
      expect(await askAssistant([], "que hay hoy", ai)).toEqual(await answerQuickIntent("today"));
    }
    expect(ai.messages.create).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("answers small talk and noise locally with at most four valid suggestions", async () => {
    const ai = client();
    for (const key of ["test", ""]) {
      mocks.env.ANTHROPIC_API_KEY = key;
      for (const [text, reply] of [
        ["hola", "¡Hola! Soy Luma"], ["hola buenas", "¡Hola! Soy Luma"],
        ["hey", "¡Hola! Soy Luma"], ["saludos", "¡Hola! Soy Luma"],
        ["gracias", "¡Con gusto!"], ["muchas gracias", "¡Con gusto!"],
        ["ok", "Listo 👍"], ["perfecto", "Listo 👍"], ["chau", "¡Hasta pronto!"], ["adiós", "¡Hasta pronto!"],
        ["asdfgh", "No te entendí"], ["!!!", "No te entendí"], ["asdfg asdfg", "No te entendí"],
      ]) {
        const result = await askAssistant([], text, ai);
        expect(result.suggestions).toEqual(["today", "balances", "reminders", "new_booking"]);
        expect(result.text).toContain(reply);
        expect(result.fromModel).toBeUndefined();
      }
    }
    expect(ai.messages.create).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("offers suggestions for unmatched text without AI and sends it to the model with AI", async () => {
    const ai = client(response());
    mocks.env.ANTHROPIC_API_KEY = "";
    expect((await askAssistant([], "cuanto cuesta una noche", ai)).suggestions).toHaveLength(4);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.env.ANTHROPIC_API_KEY = "test";
    expect((await askAssistant([], "cuanto cuesta una noche", ai)).fromModel).toBe(true);
    expect(ai.messages.create).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("assistant_consume", { p_org_id: ID, p_limit: 300 });
  });
  it("does not mark local fallbacks, quota refusals or mapped provider refusals as model replies", async () => {
    const empty = client(response([]));
    expect((await askAssistant([], "Unidades", empty)).fromModel).toBeUndefined();
    const refused = client(response([], "refusal"));
    expect((await askAssistant([], "Unidades", refused)).fromModel).toBeUndefined();
    mocks.rpc.mockResolvedValue({ data: { ok: false, used: 300, limit: 300 }, error: null });
    expect((await askAssistant([], "Unidades", client())).fromModel).toBeUndefined();
  });
  it("refuses more than 500 characters locally while allowing exactly 500 on the AI path", async () => {
    const ai = client(response());
    expect((await askAssistant([], "una consulta ".repeat(40), ai)).text).toContain("500 caracteres");
    expect(ai.messages.create).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    await askAssistant([], "a ".repeat(249) + "ab", ai);
    expect(ai.messages.create).toHaveBeenCalledOnce();
  });
  it("drops leading assistant history and a leading assistant exposed by the ten-message slice", async () => {
    const ai = client(response());
    await askAssistant(
      [
        { role: "assistant", content: "Hola soy Luma" },
        { role: "assistant", content: "Otra respuesta" },
        { role: "user", content: "Consulta anterior" },
      ],
      "Consulta del alojamiento",
      ai,
    );
    expect(ai.messages.create.mock.calls[0][0].messages[0]).toEqual({
      role: "user",
      content: "Consulta anterior",
    });
    const history = Array.from({ length: 11 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `turn${index}`,
    }));
    const messages = assistantMessages(history, "Ahora");
    expect(messages[0]).toEqual({ role: "user", content: "turn2" });
    expect(messages).toHaveLength(10);
    const onlyGreeting = assistantMessages([{ role: "assistant", content: "Hola" }], "Ahora");
    expect(onlyGreeting).toHaveLength(1);
    expect(onlyGreeting[0].role).toBe("user");
  });
  it("bounds tool data sent to the model, including an accurate total", async () => {
    mocks.units.mockResolvedValue(
      Array.from({ length: 75 }, (_, index) => ({
        id: ID,
        name: `Unidad ${index}`,
        maxGuests: 4,
      })),
    );
    const ai = client(response([tool("list_units", {})], "tool_use"), response());
    await askAssistant([], "Unidades", ai);
    const serialized = JSON.stringify(ai.messages.create.mock.calls[1][0].messages);
    expect(serialized).toContain('\\"total\\":75');
    expect(serialized).toContain('\\"truncated\\":true');
    expect(serialized).toContain("Unidad 49");
    expect(serialized).not.toContain("Unidad 50");
  });
  it("labels arrivals, departures and in-house stays relative to the queried range", async () => {
    const common = { unitId: ID, source: "ical", derived: false };
    mocks.calendar.mockResolvedValue({
      units: [{ id: ID, name: "Cabaña" }],
      blocks: [
        { ...common, start: "2026-12-16", end: "2026-12-18" },
        { ...common, start: "2026-12-14", end: "2026-12-16" },
        { ...common, start: "2026-12-14", end: "2026-12-18" },
      ],
    });
    const result = await answerQuickIntent("today");
    expect(result.cards.map((card) => (card.kind === "stay" ? card.events : []))).toEqual([
      ["Llega"],
      ["Sale"],
      ["Alojado"],
    ]);
  });
  it("answers today's chip with no API key, SDK call or quota consumption", async () => {
    mocks.env.ANTHROPIC_API_KEY = "";
    const result = await answerQuickIntent("today");
    expect(result.text).toContain("hoy");
    expect(result.cards).toEqual([
      {
        kind: "stay",
        unit: "Cabaña 1",
        name: "Ana",
        checkIn: "2026-12-16",
        checkOut: "2026-12-18",
        events: ["Llega"],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("987654321");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("covers tomorrow, week, reminders and the guided booking prompt without AI", async () => {
    for (const intent of ["tomorrow", "week", "reminders", "new_booking"]) {
      expect((await answerQuickIntent(intent)).text.length).toBeGreaterThan(0);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("calculates balances from approved payments and confirmed bookings with org filters", async () => {
    const results = [
      { data: [{ id: ID, name: "Cabaña 1" }], error: null },
      {
        data: [
          { id: "b1", unit_id: ID, total_cents: 30000, currency: "PEN", guest_name: null, guest_id: "g1" },
          { id: "b2", unit_id: ID, total_cents: 10000, currency: "PEN", guest_name: "Luis", guest_id: null },
        ],
        error: null,
      },
      {
        data: [
          { booking_id: "b1", amount_cents: 10000 },
          { booking_id: "b2", amount_cents: 10000 },
        ],
        error: null,
      },
      { data: [{ id: "g1", name: "Ana Pérez" }], error: null },
    ];
    const builder: Record<string, unknown> = {};
    const calls: unknown[][] = [];
    for (const method of ["select", "eq", "order", "range", "in", "gte"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(results.shift()).then(resolve);
    mocks.from.mockReturnValue(builder);
    const result = await answerQuickIntent("balances");
    expect(result.cards).toEqual([
      { kind: "balance", unit: "Cabaña 1", name: "Ana", balanceCents: 20000, currency: "PEN" },
    ]);
    expect(calls).toContainEqual(["eq", "status", "confirmed"]);
    expect(calls).toContainEqual(["gte", "check_out", "2026-10-17"]);
    expect(calls).toContainEqual(["eq", "status", "approved"]);
    expect(calls.filter((c) => c[1] === "org_id")).toHaveLength(4);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("includes first-day departures from the previous month and deduplicates month reads", async () => {
    vi.setSystemTime(new Date("2027-01-01T15:00:00Z"));
    mocks.calendar.mockResolvedValue({
      units: [{ id: ID, name: "Cabaña 1" }],
      blocks: [
        { id: "block", unitId: ID, start: "2026-12-30", end: "2027-01-01", source: "ical", derived: false },
      ],
    });
    expect((await answerQuickIntent("today")).cards).toHaveLength(1);
    expect(mocks.calendar.mock.calls.map((c) => c[1])).toEqual(["2026-12", "2027-01"]);
  });
  it("does not count pending bookings, derived blocks or maintenance as guests", async () => {
    mocks.calendar.mockResolvedValue({
      units: [],
      blocks: [
        { source: "manual" },
        { source: "booking", booking: { status: "pending_payment" } },
        { source: "booking" },
        { source: "ical", derived: true },
      ],
    });
    expect((await answerQuickIntent("today")).cards).toEqual([]);
  });
  it("returns safe quick errors and enforces owner/module checks", async () => {
    mocks.calendar.mockResolvedValue({ units: [], blocks: [], invalidUnit: true });
    expect((await answerQuickIntent("today")).text).toBe(ASSISTANT_ERROR);
    mocks.calendar.mockRejectedValue(new Error("secret"));
    expect((await answerQuickIntent("today")).text).toBe(ASSISTANT_ERROR);
    mocks.bookingsContext.mockResolvedValue({ ...ctx, isOwner: false });
    await expect(answerQuickIntent("today")).rejects.toThrow(ASSISTANT_ERROR);
    mocks.require.mockImplementation(() => {
      throw new Error("404");
    });
    await expect(askAssistant([], "Hola", client())).rejects.toThrow("404");
  });
  it("keeps AI off for missing key or a zero limit", async () => {
    const ai = client();
    mocks.env.ANTHROPIC_API_KEY = "";
    expect((await askAssistant([], "Unidades", ai)).text).toContain("Por ahora entiendo");
    mocks.env.ANTHROPIC_API_KEY = "test";
    mocks.env.ASSISTANT_MONTHLY_LIMIT = 0;
    expect((await askAssistant([], "Unidades", ai)).text).toContain("Por ahora entiendo");
    expect(ai.messages.create).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses at the quota without contacting the provider", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, used: 300, limit: 300 }, error: null });
    const ai = client();
    expect((await askAssistant([], "Unidades", ai)).text).toContain("límite del mes");
    expect(ai.messages.create).not.toHaveBeenCalled();
  });
  it("fails closed on a DB error or malformed quota", async () => {
    const ai = client();
    for (const result of [
      { data: null, error: { message: "secret" } },
      { data: { ok: true }, error: null },
    ]) {
      mocks.rpc.mockResolvedValue(result);
      expect((await askAssistant([], "Unidades", ai)).text).toBe(ASSISTANT_ERROR);
    }
    expect(ai.messages.create).not.toHaveBeenCalled();
  });
  it("replays full content and all tool results together, then records all token categories", async () => {
    const blocks = [
      tool("list_units", {}, "u"),
      tool("list_stays", { from: "2026-12-16", to: "2026-12-16", unitId: null }, "s"),
    ];
    const ai = client(response(blocks, "tool_use"), response());
    expect((await askAssistant([{ role: "user", content: "¿Cómo va todo?" }], "Consulta del alojamiento", ai)).cards).toHaveLength(
      1,
    );
    const params = ai.messages.create.mock.calls[1][0];
    expect(params.messages.slice(-3, -2)[0]).toEqual({ role: "assistant", content: blocks });
    expect(params.messages.find((m) => m.role === "user" && Array.isArray(m.content))).toMatchObject({
      content: [
        { type: "tool_result", tool_use_id: "u" },
        { type: "tool_result", tool_use_id: "s" },
      ],
    });
    expect(params).toMatchObject({
      max_tokens: 2000,
      output_config: { effort: "low" },
      cache_control: { type: "ephemeral" },
      tool_choice: { type: "auto" },
    });
    for (const key of ["temperature", "top_p", "top_k", "thinking", "budget_tokens"]) {
      expect(params).not.toHaveProperty(key);
    }
    expect(params.system).not.toContain("2026-12-16");
    expect(JSON.stringify(params.messages)).toContain("Hoy en Lima: 2026-12-16");
    expect(mocks.rpc).toHaveBeenCalledWith("assistant_record_tokens", {
      p_org_id: ID,
      p_input: 30,
      p_output: 10,
    });
  });
  it("responds with tool errors for invalid JSON, invalid schemas and unknown tools", async () => {
    for (const block of [
      tool("list_stays", "{bad"),
      tool("list_stays", { from: "2027-02-29", to: "2027-03-01", unitId: null }),
      tool("delete_booking", {}),
    ]) {
      const ai = client(response([block], "tool_use"), response());
      await askAssistant([], "Unidades", ai);
      expect(
        ai.messages.create.mock.calls[1][0].messages.find(
          (m) => Array.isArray(m.content) && m.role === "user",
        ),
      ).toMatchObject({ content: [{ is_error: true }] });
    }
    expect(mocks.calendar).not.toHaveBeenCalled();
  });
  it("stops after four model iterations", async () => {
    const ai = client(...Array.from({ length: 4 }, () => response([tool("list_units", {})], "tool_use")));
    expect((await askAssistant([], "Unidades", ai)).text).toContain("más concreta");
    expect(ai.messages.create).toHaveBeenCalledTimes(4);
  });
  it("maps refusal and max_tokens to friendly messages while accounting for usage", async () => {
    for (const reason of ["refusal", "max_tokens"] as const) {
      const result = await askAssistant([], "Unidades", client(response([], reason)));
      expect(result.text).toContain(reason === "refusal" ? "No puedo" : "demasiado larga");
    }
    expect(mocks.rpc.mock.calls.filter((c) => c[0] === "assistant_record_tokens")).toHaveLength(2);
  });
  it("handles typed provider errors without exposing messages or personal data", async () => {
    const ai = client();
    ai.messages.create.mockRejectedValue(
      new Anthropic.RateLimitError(
        429,
        { error: { message: "secret provider" } },
        "secret provider",
        new Headers(),
      ),
    );
    expect((await askAssistant([], "Ana", ai)).text).toBe(ASSISTANT_ERROR);
    expect(console.error).toHaveBeenCalledWith("assistant.failed", { errorName: "RateLimitError" });
  });
  it("uses a generic error for API failures and still records earlier usage", async () => {
    const ai = client(response([tool("list_units", {})], "tool_use"));
    ai.messages.create.mockRejectedValueOnce(
      new Anthropic.APIError(500, undefined, "secret database provider", new Headers()),
    );
    expect((await askAssistant([], "Unidades", ai)).text).toBe(ASSISTANT_ERROR);
    expect(console.error).toHaveBeenCalledWith("assistant.failed", { errorName: "APIError" });
    const partial = client(response([tool("list_units", {})], "tool_use"));
    partial.messages.create.mockRejectedValue(new Error("timeout secret"));
    expect((await askAssistant([], "Unidades", partial)).text).toBe(ASSISTANT_ERROR);
    expect(mocks.rpc).toHaveBeenCalledWith("assistant_record_tokens", {
      p_org_id: ID,
      p_input: 15,
      p_output: 5,
    });
  });
  it("returns a draft card with stable confirmation IDs and never invokes a booking write", async () => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq"]) {
      builder[method] = () => builder;
    }
    builder.single = async () => ({ data: { currency: "PEN" }, error: null });
    mocks.from.mockReturnValue(builder);
    const draft = {
      unitId: ID,
      checkIn: "2027-01-31",
      checkOut: "2027-02-02",
      guests: 2,
      name: "Ana Pérez",
      phone: "987654321",
      agreedTotal: "300",
      paid: "200",
      method: "yape",
      channel: null,
      channelRef: null,
      note: null,
    };
    const ai = client(response([tool("draft_booking", draft)], "tool_use"), response());
    const result = await askAssistant([], "Reserva para Ana", ai);
    expect(result.cards[0]).toMatchObject({ kind: "draft", unit: "Cabaña 1", currency: "PEN", input: draft });
    const toolResults = ai.messages.create.mock.calls[1][0].messages.find(
      (m) => m.role === "user" && Array.isArray(m.content),
    );
    expect(JSON.stringify(toolResults)).not.toContain("987654321");
    expect(mocks.rpc.mock.calls.map((c) => c[0])).toEqual(["assistant_consume", "assistant_record_tokens"]);
  });
  it("rejects draft units outside the org or exceeding capacity", async () => {
    const draft = {
      unitId: ID,
      checkIn: "2027-01-31",
      checkOut: "2027-02-02",
      guests: 5,
      name: null,
      phone: null,
      agreedTotal: null,
      paid: null,
      method: null,
      channel: null,
      channelRef: null,
      note: null,
    };
    const ai = client(response([tool("draft_booking", draft)], "tool_use"), response());
    expect((await askAssistant([], "Reserva", ai)).cards).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("reads only usage through its guarded RPC and treats missing schema as unknown usage", async () => {
    expect(await assistantUsage()).toEqual({ used: 1, limit: 300 });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await assistantUsage()).toEqual({ used: null, limit: 300 });
  });
});
