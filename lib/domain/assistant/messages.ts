import { z } from "zod";
import { draftSchema } from "./tools";

const control =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;
export const messageTextSchema = z
  .string()
  .refine((v) => !control.test(v), "Evita caracteres de control.")
  .trim()
  .min(1)
  .max(1000);
export const historySchema = z
  .array(z.strictObject({ role: z.enum(["user", "assistant"]), content: messageTextSchema }))
  .max(10);
export const askSchema = z.strictObject({ history: historySchema, text: messageTextSchema });
export const stayCardSchema = z.object({
  kind: z.literal("stay"),
  unit: z.string().max(200),
  name: z.string().max(200),
  checkIn: z.iso.date(),
  checkOut: z.iso.date(),
  events: z
    .array(z.enum(["Llega", "Sale", "Alojado"]))
    .min(1)
    .max(2),
});
export const balanceCardSchema = z.object({
  kind: z.literal("balance"),
  unit: z.string().max(200),
  name: z.string().max(200),
  balanceCents: z.number().int().nonnegative(),
  currency: z.enum(["PEN", "USD"]),
});
export const draftCardSchema = z.object({
  kind: z.literal("draft"),
  unit: z.string().max(200),
  currency: z.enum(["PEN", "USD"]),
  bookingId: z.uuid(),
  paymentId: z.uuid(),
  input: draftSchema,
});
export const cardSchema = z.discriminatedUnion("kind", [stayCardSchema, balanceCardSchema, draftCardSchema]);
export const answerSchema = z.object({ text: z.string().max(12000), cards: z.array(cardSchema) });
export type AssistantAnswer = z.infer<typeof answerSchema>;
export type AssistantCard = z.infer<typeof cardSchema>;
export type BookingDraftCard = z.infer<typeof draftCardSchema>;
export const answer = (text: string): AssistantAnswer => ({ text, cards: [] });
export const ASSISTANT_ERROR = "No pude responder ahora. Inténtalo de nuevo en unos minutos.";
export const AI_OFF =
  "Puedes usar los botones gratuitos. Pide al administrador activar las consultas con IA.";
