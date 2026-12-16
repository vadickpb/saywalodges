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
import { BookingDraftCard } from "./booking-draft-card";

type Message = AssistantAnswer & { role: "user" | "assistant"; id: number };
export function AssistantWidget({ name, aiEnabled, orgId }: { name: string; aiEnabled: boolean; orgId: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{ id: 0, role: "assistant", text: `Hola 👋 soy ${name}. Pregúntame cómo va todo o registra una reserva.`, cards: [] }]);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [usage, setUsage] = useState<{ used: number | null; limit: number } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  useEffect(() => { if (open) startTransition(async () => { try { setUsage(await assistantUsageAction()); } catch { setUsage(null); } }); }, [open]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, open]);
  function send(intent?: QuickIntent) {
    const content = intent ? QUICK_INTENTS.find((q) => q.id === intent)!.label : text.trim();
    if (pending || !content) return;
    const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.text.replace(/\s+/g, " ").slice(0, 1000) }));
    setMessages((current) => [...current, { id: nextId.current++, role: "user", text: content, cards: [] }]);
    setText("");
    startTransition(async () => {
      let result: AssistantAnswer;
      try { result = intent ? await quickIntentAction(intent) : await askAssistantAction({ history, text: content }); }
      catch { result = { text: ASSISTANT_ERROR, cards: [] }; }
      setMessages((current) => [...current, { ...result, role: "assistant", id: nextId.current++ }]);
      try { setUsage(await assistantUsageAction()); } catch { setUsage(null); }
    });
  }
  return <Sheet open={open} onOpenChange={setOpen} title={`${name} · tu asistente`} description="Los botones son gratuitos. Solo tú confirmas y guardas las reservas."
    trigger={<Button className="fixed right-4 bottom-20 z-40 size-14 rounded-full shadow-lg print:hidden md:bottom-6" aria-label={`Abrir ${name}, tu asistente`}><Moon className="size-6" /></Button>}>
    <div className="flex-1 space-y-3 overflow-y-auto p-4" role="log" aria-live="polite" aria-label={`Conversación con ${name}`} aria-busy={pending}>
      {messages.map((m) => <div key={`${orgId}:${m.id}`} className={`space-y-2 rounded-xl p-3 text-sm ${m.role === "user" ? "ml-6 bg-primary text-primary-foreground" : "mr-2 bg-muted"}`}>
        <p className="whitespace-pre-wrap break-words">{m.text}</p>
        {m.cards.map((card, index) => card.kind === "draft" ? <BookingDraftCard key={card.bookingId} card={card} onEdit={() => setOpen(false)} /> : <div key={index} className="rounded border bg-background p-3 text-foreground">
          <p className="font-medium">{card.name} · {card.unit}</p>
          <p>{card.kind === "stay" ? `${card.checkIn} → ${card.checkOut}` : `${new Intl.NumberFormat("es-PE", { style: "currency", currency: card.currency }).format(card.balanceCents / 100)} pendiente`}</p>
        </div>)}
      </div>)}
      {pending && <p role="status" className="text-sm text-muted-foreground">Consultando…</p>}<div ref={bottom} />
    </div>
    <div className="space-y-3 border-t p-4">
      <div className="flex flex-wrap gap-2" aria-label="Mensajes gratuitos">{QUICK_INTENTS.map((q) => <Button key={q.id} size="sm" variant="outline" disabled={pending} onClick={() => send(q.id)} className="h-auto whitespace-normal text-left">{q.label}</Button>)}</div>
      <Link className="text-xs underline" href="/app/calendar" onClick={() => setOpen(false)}>Abrir calendario para registrar o editar</Link>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <Input aria-label="Mensaje para el asistente" value={text} maxLength={1000} disabled={!aiEnabled || pending} onChange={(e) => setText(e.target.value)} placeholder={aiEnabled ? "Pregúntame sobre tu alojamiento…" : "Escribe usando los botones o pide al administrador activar el asistente"} />
        <Button type="submit" disabled={!aiEnabled || pending || !text.trim()}>Enviar</Button>
      </form>
      {!aiEnabled && <p className="text-xs text-muted-foreground">Los botones siguen disponibles. Pide al administrador activar el asistente.</p>}
      <p className="text-xs text-muted-foreground">Mensajes con IA este mes: {usage?.used ?? "—"} de {usage?.limit ?? "—"}</p>
    </div>
  </Sheet>;
}
