"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
import { activeSection, activeTab, routeHref } from "@/lib/domain/nav";

export function SectionTabs({ hiddenHrefs = [], isOwner }: { hiddenHrefs?: string[]; isOwner: boolean }) {
  const pathname = usePathname();
  const section = activeSection(pathname, hiddenHrefs, isOwner);
  const tab = activeTab(pathname, hiddenHrefs, isOwner);
  if (!section || section.routes.length < 2) return null;
  return (
    <nav aria-label={`Secciones de ${section.label}`} className="mb-6 flex gap-1 overflow-x-auto border-b border-border print:hidden">
      {section.routes.map((route) => (
        <Link key={route.href} href={routeHref(route)} aria-current={tab?.href === route.href ? "page" : undefined}
          className={cn("flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", tab?.href === route.href ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {route.label}
        </Link>
      ))}
    </nav>
  );
}
