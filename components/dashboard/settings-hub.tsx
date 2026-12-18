"use client";

import Link from "next/link";
import { settingsHubRoutes } from "@/lib/domain/nav";
import { NAV_ICONS } from "@/components/dashboard/nav-icons";

export function SettingsHub({ hiddenHrefs, isOwner }: { hiddenHrefs: string[]; isOwner: boolean }) {
  const routes = settingsHubRoutes(isOwner, hiddenHrefs);
  return (
    <section aria-labelledby="settings-title" className="space-y-4">
      <h1 id="settings-title" className="text-2xl font-semibold">Ajustes</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {routes.map((route) => {
          const Icon = NAV_ICONS[route.icon];
          return (
            <Link key={route.href} href={route.hub?.anchor ? `${route.href}#${route.hub.anchor}` : route.href}
              className="flex min-h-11 items-start gap-3 rounded-xl border border-border bg-card p-5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary">
              <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
              <div><p className="font-medium">{route.hub?.title}</p><p className="mt-1 text-sm text-muted-foreground">{route.hub?.description}</p></div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
