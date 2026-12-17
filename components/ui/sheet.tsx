"use client";

import "@/lib/security/style-nonce";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "./button";

/** Radix owns focus trapping, Escape, outside clicks and restoration to the trigger. */
export function Sheet({
  trigger,
  title,
  description,
  children,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          className={[
            "dashboard fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l",
            "bg-background text-foreground shadow-xl sm:max-w-md",
          ].join(" ")}
        >
          <header className="flex items-start justify-between border-b p-4">
            <div>
              <Dialog.Title className="font-semibold">{title}</Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground">{description}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Cerrar asistente">
                <X className="size-5" />
              </Button>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
