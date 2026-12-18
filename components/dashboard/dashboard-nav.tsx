"use client";

import { usePathname } from "next/navigation";
import { SidebarNav } from "@/components/ui/sidebar-nav";
import { MobileBottomNav } from "@/components/ui/mobile-bottom-nav";
import { activeSection, visibleSections } from "@/lib/domain/nav";
import { NAV_ICONS } from "@/components/dashboard/nav-icons";

// Lucide components stay on the client; only serializable icon ids live in the config.
export function DashboardNav({ hiddenHrefs = [], isOwner }: { hiddenHrefs?: string[]; isOwner: boolean }) {
  const pathname = usePathname();
  const items = visibleSections(hiddenHrefs, isOwner).map((section) => ({ ...section, icon: NAV_ICONS[section.icon] }));
  const activeHref = activeSection(pathname, hiddenHrefs, isOwner)?.href ?? pathname;
  return (
    <>
      <SidebarNav items={items} activeHref={activeHref} />
      <MobileBottomNav items={items} activeHref={activeHref} />
    </>
  );
}
