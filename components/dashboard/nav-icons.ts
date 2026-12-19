"use client";

import { Activity, BookOpenCheck, CalendarDays, FileText, Globe, House, MessageCircle, Settings, Tag, Users, Wallet, MessagesSquare, CalendarSync, type LucideIcon } from "lucide-react";
import type { NavIcon } from "@/lib/domain/nav";

export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: House, calendar: CalendarDays, bookings: BookOpenCheck, wallet: Wallet,
  settings: Settings, quote: FileText, guests: Users, rates: Tag, web: Globe,
  whatsapp: MessageCircle, messages: MessagesSquare, channels: CalendarSync, activity: Activity,
};
