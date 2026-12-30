"use client";

import { useActionState } from "react";
import { exclusiveOccupancyAction, type ExclusiveOccupancyState } from "@/app/app/settings/actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ExclusiveOccupancyLocale, ExclusiveOccupancyText } from "@/dictionaries/exclusive-occupancy";
import { format } from "@/lib/domain/format";
import { formatSpecialDateRange } from "@/lib/domain/special-dates";

export function ExclusiveOccupancy({ enabled, text, lang }: { enabled: boolean | null; text: ExclusiveOccupancyText; lang: ExclusiveOccupancyLocale }) {
  const [state, action, pending] = useActionState<ExclusiveOccupancyState | null, FormData>(exclusiveOccupancyAction, null);
  return <Card>
    <CardHeader><CardTitle>{text.title}</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p id="exclusive-occupancy-help" className="text-sm text-muted-foreground">{text.description}</p>
      {enabled === null ? <p className="text-sm">{text.unavailable}</p> : <form action={action}>
        <input type="hidden" name="enabled" value={String(!enabled)} />
        <button type="submit" role="switch" aria-checked={enabled} aria-label={text.label} aria-describedby="exclusive-occupancy-help" disabled={pending}
          className="flex min-h-11 w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60">
          <span aria-hidden="true" className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 ${enabled ? "justify-end bg-primary" : "justify-start bg-muted-foreground/40"}`}>
            <span className="size-5 rounded-full bg-background" />
          </span>
          <span className="flex-1 font-medium">{text.label}</span>
          <span className="text-muted-foreground">{pending ? text.saving : enabled ? text.on : text.off}</span>
        </button>
      </form>}
      {state?.ok && <p role="status" className="text-sm">{state.enabled ? text.savedOn : text.savedOff}</p>}
      {state && !state.ok && <div role="alert" className="space-y-2 text-sm text-destructive">
        {state.reason === "conflicts" ? <>
          <p>{text.conflictTitle}</p>
          <ul className="list-disc space-y-1 pl-5">
            {state.conflicts.map((c) => <li key={`${c.starts}-${c.ends}-${c.units.join("-")}`}>
              {format(text.conflict, { a: c.units[0], b: c.units[1], dates: `${formatSpecialDateRange(c.starts, c.ends, lang)} ${c.ends.slice(0, 4)}` })}
            </li>)}
          </ul>
          {state.total > state.conflicts.length && <p>{format(text.more, { count: state.total - state.conflicts.length })}</p>}
        </> : <p>{state.reason === "owner" ? text.ownerOnly : state.reason === "unavailable" ? text.unavailable : text.error}</p>}
      </div>}
    </CardContent>
  </Card>;
}
