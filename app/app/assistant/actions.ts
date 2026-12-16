"use server";
import { requireModule } from "@/lib/modules";
import { answerQuickIntent, askAssistant, assistantUsage } from "@/lib/dal/assistant";
import { quickIntentSchema } from "@/lib/domain/assistant/quick-intents";
import { askSchema, answer, ASSISTANT_ERROR } from "@/lib/domain/assistant/messages";

export async function quickIntentAction(intentId: unknown) {
  requireModule("assistant");
  const parsed = quickIntentSchema.safeParse(intentId);
  if (!parsed.success) {
    return answer(ASSISTANT_ERROR);
  }
  return answerQuickIntent(parsed.data);
}
export async function askAssistantAction(raw: unknown) {
  requireModule("assistant");
  const parsed = askSchema.safeParse(raw);
  if (!parsed.success) {
    return answer("Revisa tu mensaje: hasta 1000 caracteres, sin caracteres de control.");
  }
  return askAssistant(parsed.data.history, parsed.data.text);
}
export async function assistantUsageAction() {
  requireModule("assistant");
  return assistantUsage();
}
