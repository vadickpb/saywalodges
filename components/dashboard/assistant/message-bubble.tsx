"use client";
import type { AssistantAnswer, AssistantCard } from "@/lib/domain/assistant/messages";
import { BookingDraftCard } from "./booking-draft-card";
import { Button } from "@/components/ui/button";
import { QUICK_INTENTS, type QuickIntent } from "@/lib/domain/assistant/quick-intents";

export type ChatMessage = AssistantAnswer & { role: "user" | "assistant"; id: number };

export function StayCard({ card }: { card: Extract<AssistantCard, { kind: "stay" }> }) {
  return (
    <div className="rounded border bg-background p-3 text-foreground">
      <p className="font-medium">
        {card.name} · {card.unit}
      </p>
      <p>
        {card.events.join(" · ")} · {card.checkIn} → {card.checkOut}
      </p>
    </div>
  );
}

export function BalanceCard({ card }: { card: Extract<AssistantCard, { kind: "balance" }> }) {
  const amount = new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: card.currency,
  }).format(card.balanceCents / 100);
  return (
    <div className="rounded border bg-background p-3 text-foreground">
      <p className="font-medium">
        {card.name} · {card.unit}
      </p>
      <p>{amount} pendiente</p>
    </div>
  );
}

export function MessageBubble({ message, onEdit, onSuggestion, pending }: {
  message: ChatMessage;
  onEdit: () => void;
  onSuggestion: (id: QuickIntent) => void;
  pending: boolean;
}) {
  const color = message.role === "user" ? "ml-6 bg-primary text-primary-foreground" : "mr-2 bg-muted";
  return (
    <div className={`space-y-2 rounded-xl p-3 text-sm ${color}`}>
      <p className="whitespace-pre-wrap break-words">{message.text}</p>
      {message.role === "assistant" && message.suggestions && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Opciones sugeridas">
          {message.suggestions.map((id) => (
            <Button key={id} size="sm" variant="outline" disabled={pending} onClick={() => onSuggestion(id)}>
              {QUICK_INTENTS.find((chip) => chip.id === id)?.label}
            </Button>
          ))}
        </div>
      )}
      {message.cards.map((card, index) => {
        if (card.kind === "draft") {
          return <BookingDraftCard key={card.bookingId} card={card} onEdit={onEdit} />;
        }
        if (card.kind === "stay") {
          return <StayCard key={index} card={card} />;
        }
        return <BalanceCard key={index} card={card} />;
      })}
    </div>
  );
}
