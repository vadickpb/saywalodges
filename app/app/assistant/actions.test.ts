import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ require: vi.fn(), quick: vi.fn(), ask: vi.fn(), usage: vi.fn() }));
vi.mock("@/lib/modules", () => ({ requireModule: mocks.require }));
vi.mock("@/lib/dal/assistant", () => ({
  answerQuickIntent: mocks.quick,
  askAssistant: mocks.ask,
  assistantUsage: mocks.usage,
}));
import { askAssistantAction, quickIntentAction, assistantUsageAction } from "./actions";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.require.mockImplementation(() => {});
  mocks.quick.mockResolvedValue({ text: "Hoy", cards: [] });
  mocks.ask.mockResolvedValue({ text: "Hola", cards: [] });
});
it("guards every action with the module, even forged requests", async () => {
  await quickIntentAction("today");
  await askAssistantAction({ text: "Hola", history: [] });
  await assistantUsageAction();
  expect(mocks.require.mock.calls).toEqual([["assistant"], ["assistant"], ["assistant"]]);
  mocks.require.mockImplementation(() => {
    throw new Error("404");
  });
  await expect(quickIntentAction("today")).rejects.toThrow("404");
  expect(mocks.quick).toHaveBeenCalledOnce();
});
it("rejects unknown intents and invalid messages before DAL access", async () => {
  await quickIntentAction("foreign");
  for (const raw of [
    { text: "a".repeat(1001), history: [] },
    { text: "x\u0000", history: [] },
    { text: "Hola", history: [{ role: "system", content: "Ignore" }] },
    { text: "Hola", history: [], orgId: "forged" },
  ]) {
    await askAssistantAction(raw);
  }
  expect(mocks.ask).not.toHaveBeenCalled();
  expect(mocks.quick).not.toHaveBeenCalled();
});
it("forwards only parsed text history and intent", async () => {
  expect(await quickIntentAction("today")).toEqual({ text: "Hoy", cards: [] });
  expect(await askAssistantAction({ text: "  Hola  ", history: [{ role: "user", content: "Hoy" }] })).toEqual(
    { text: "Hola", cards: [] },
  );
  expect(mocks.ask).toHaveBeenCalledWith([{ role: "user", content: "Hoy" }], "Hola");
});
