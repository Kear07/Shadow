"use client";

import { useState, useRef, useMemo, useEffect } from "react";
import { useChatStore } from "@/store/chatStore";
import { DropdownBackdrop, Input, IconButton } from "@/design-system";
import { Search, X, ArrowUp, ArrowDown } from "lucide-react";

interface SearchBarProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Busca de mensagens no chat — barra flutuante sobre as mensagens.
 */
export function SearchBar({ open, onClose }: Readonly<SearchBarProps>) {
  const [query, setQuery] = useState("");
  const [currentMatch, setCurrentMatch] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const messages = useChatStore((s) => s.messages);

  // Focus input when opened (replaces ref={(el) => el?.focus()} for a11y)
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  // Buscar matches
  const matches = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    const results: { messageId: string; index: number }[] = [];

    messages.forEach((msg) => {
      if (msg.role === "system") return;
      const content = msg.content.toLowerCase();
      let idx = content.indexOf(q);
      while (idx !== -1) {
        results.push({ messageId: msg.id, index: idx });
        idx = content.indexOf(q, idx + 1);
      }
    });

    return results;
  }, [query, messages]);

  const goToMatch = (index: number) => {
    if (matches.length === 0) return;
    const wrapped = ((index % matches.length) + matches.length) % matches.length;
    setCurrentMatch(wrapped);

    // Scroll para a mensagem
    const match = matches[wrapped];
    const el = document.getElementById(`msg-${match.messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      // Highlight temporário
      el.classList.add("ring-2", "ring-primary/50");
      setTimeout(() => el.classList.remove("ring-2", "ring-primary/50"), 2000);
    }
  };

  if (!open) return null;

  return (
    <>
    <DropdownBackdrop onClose={onClose} className="z-[29]" />
    <div className="absolute top-14 right-3 z-30 flex items-center gap-1.5 bubble rounded-xl px-3 py-1.5 shadow-lg">
      <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <Input
        ref={inputRef}
        variant="ghost"
        type="text"
        placeholder="Buscar nas mensagens..."
        value={query}
        onChange={(e) => { setQuery(e.target.value); setCurrentMatch(0); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            goToMatch(e.shiftKey ? currentMatch - 1 : currentMatch + 1);
          } else if (e.key === "Escape") {
            onClose();
          }
        }}
        className="w-48 text-xs h-auto px-0 focus-visible:ring-0"
      />
      {query && (
        <span className="text-xs text-muted-foreground shrink-0">
          {matches.length > 0 ? `${currentMatch + 1}/${matches.length}` : "0/0"}
        </span>
      )}
      <div className="flex items-center gap-0.5">
        <IconButton
          size="xs"
          variant="ghost"
          onClick={() => goToMatch(currentMatch - 1)}
          disabled={matches.length === 0}
        >
          <ArrowUp className="h-3 w-3" />
        </IconButton>
        <IconButton
          size="xs"
          variant="ghost"
          onClick={() => goToMatch(currentMatch + 1)}
          disabled={matches.length === 0}
        >
          <ArrowDown className="h-3 w-3" />
        </IconButton>
      </div>
      <IconButton
        size="xs"
        variant="ghost"
        onClick={onClose}
        className="hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </IconButton>
    </div>
    </>
  );
}
