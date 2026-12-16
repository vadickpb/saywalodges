"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Moon } from "lucide-react";
import Link from "next/link";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { quickIntentAction, askAssistantAction, assistantUsageAction } from "@/app/app/assistant/actions";
import { QUICK_INTENTS, type QuickIntent } from "@/lib/domain/assistant/quick-intents";
import { ASSISTANT_ERROR, type AssistantAnswer } from "@/lib/domain/assistant/messages";
import { MessageBubble, type ChatMessage } from "./message-bubble";

type IntentChip = { id: QuickIntent; label: string };
type Props = { name: string; aiEnabled: boolean; orgId: string };

export function AssistantWidget({ name, aiEnabled, orgId }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 0,
      role: "assistant",
      text: `Hola 👋 soy ${name}. Pregúntame cómo va todo o registra una reserva.`,
      cards: [],
    },
  ]);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [usagePending, startUsageTransition] = useTransition();
  const [modelReplies, setModelReplies] = useState(0);
  const [usage, setUsage] = useState<{ used: number | null; limit: number } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);

  useEffect(() => {
    if (!open || !aiEnabled) {
      return;
    }
    startUsageTransition(async () => {
      try {
        setUsage(await assistantUsageAction());
      } catch {
        setUsage(null);
      }
    });
  }, [open, modelReplies, aiEnabled]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  function send(intent?: IntentChip) {
    const content = intent?.label ?? text.trim();
    if (pending || !content) {
      return;
    }
    const history = messages
      .filter((message) => message.id !== 0)
      .slice(-10)
      .map((message) => ({
        role: message.role,
        content: message.text.replace(/\s+/g, " ").slice(0, 1000),
      }));
    setMessages((current) => [
      ...current,
      {
        id: nextId.current++,
        role: "user",
        text: content,
        cards: [],
      },
    ]);
    setText("");
    startTransition(async () => {
      let result: AssistantAnswer;
      try {
        result = intent
          ? await quickIntentAction(intent.id)
          : await askAssistantAction({ history, text: content });
      } catch {
        result = { text: ASSISTANT_ERROR, cards: [] };
      }
      setMessages((current) => [
        ...current,
        {
          ...result,
          role: "assistant",
          id: nextId.current++,
        },
      ]);
      if (result.fromModel) {
        setModelReplies((count) => count + 1);
      }
      input.current?.focus();
    });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      title={`${name} · tu asistente`}
      description="Los botones son gratuitos. Solo tú confirmas y guardas las reservas."
      trigger={
        <Button
          className="fixed right-4 bottom-20 z-40 size-14 rounded-full shadow-lg print:hidden md:bottom-6"
          aria-label={`Abrir ${name}, tu asistente`}
        >
          <Moon className="size-6" />
        </Button>
      }
    >
      <div
        className="flex-1 space-y-3 overflow-y-auto p-4"
        role="log"
        aria-live="polite"
        aria-label={`Conversación con ${name}`}
        aria-busy={pending}
      >
        {messages.map((message) => (
          <MessageBubble
            key={`${orgId}:${message.id}`}
            message={message}
            onEdit={() => setOpen(false)}
            pending={pending}
            onSuggestion={(id) => {
              const chip = QUICK_INTENTS.find((candidate) => candidate.id === id);
              if (chip) send(chip);
            }}
          />
        ))}
        {pending && (
          <p role="status" className="text-sm text-muted-foreground">
            Consultando…
          </p>
        )}
        <div ref={bottom} />
      </div>
      <div className="space-y-3 border-t p-4">
        <div className="flex flex-wrap gap-2" aria-label="Mensajes gratuitos">
          {QUICK_INTENTS.map((chip) => (
            <Button
              key={chip.id}
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => send(chip)}
              className="h-auto whitespace-normal text-left"
            >
              {chip.label}
            </Button>
          ))}
        </div>
        <Link className="text-xs underline" href="/app/calendar" onClick={() => setOpen(false)}>
          Abrir calendario para registrar o editar
        </Link>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <Input
            ref={input}
            aria-label={`Mensaje para ${name}`}
            value={text}
            maxLength={1000}
            readOnly={pending}
            onChange={(event) => setText(event.target.value)}
            placeholder="Escribe o toca una opción…"
          />
          <Button type="submit" disabled={pending || !text.trim()}>
            Enviar
          </Button>
        </form>
        {aiEnabled && (
          <p className="text-xs text-muted-foreground" aria-busy={usagePending}>
            Mensajes con IA este mes: {usage?.used ?? "—"} de {usage?.limit ?? "—"}
          </p>
        )}
      </div>
    </Sheet>
  );
}
