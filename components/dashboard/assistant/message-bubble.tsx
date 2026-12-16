"use client";
import type { AssistantAnswer, AssistantCard } from "@/lib/domain/assistant/messages";
import { BookingDraftCard } from "./booking-draft-card";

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

export function MessageBubble({ message, onEdit }: { message: ChatMessage; onEdit: () => void }) {
  const color = message.role === "user" ? "ml-6 bg-primary text-primary-foreground" : "mr-2 bg-muted";
  return (
    <div className={`space-y-2 rounded-xl p-3 text-sm ${color}`}>
      <p className="whitespace-pre-wrap break-words">{message.text}</p>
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
