"use client";

import { Button } from "@/design-system"
import { useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { useEscapeKey } from "@/hooks/useEscapeKey";

export function AvatarLightbox({ src, alt, size = "h-6 w-6" }: Readonly<{ src: string; alt: string; size?: string }>) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEscapeKey(close, open);
  return (
    <>
      {/* ds-guardrail-ignore — raw button required for a11y: wraps non-interactive <img> */}
      <button
        type="button"
        className={cn(size, "rounded-full overflow-hidden cursor-pointer hover:opacity-80 transition-opacity p-0 border-0 bg-transparent")}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        <img
          src={src}
          alt={alt}
          className="h-full w-full object-cover"
        />
      </button>
      {open && createPortal(
        <div
          role="presentation"
          className="fixed inset-0 z-70 flex items-center justify-center bg-overlay animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              close();
            }
          }}
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
        >
          <div role="dialog" aria-modal="true" className="relative animate-in zoom-in-90 duration-150">
            <img
              src={src}
              alt={alt}
              className="w-48 h-48 rounded-xl object-cover shadow-2xl ring-4 ring-border/20"
            />
            <Button size="icon" variant="ghost"
              aria-label="Fechar"
              onClick={close}
              className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-background/90 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
