"use client";

import { useChatStore } from "@/store/chatStore";
import { Plus, MessageSquare, Sparkles } from "lucide-react";
import {
  IconButton,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverItem,
} from "@/design-system";

/** Dropdown do botão "+" — Nova conversa ou Novo agente */
export function NewSessionDropdown() {
  const createNewSession = useChatStore((s) => s.createNewSession);
  const setSidebarTab = useChatStore((s) => s.setSidebarTab);

  return (
    <Popover placement="bottom-end">
      {({ setOpen }) => (
        <>
          <PopoverTrigger asChild>
            <IconButton
              variant="ghost"
              size="sm"
              data-testid="new-session-btn"
              className="hover:bg-muted text-muted-foreground hover:text-foreground"
              title="Nova sessão"
            >
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent width="xs">
            <PopoverItem
              icon={<Sparkles className="h-3.5 w-3.5 text-primary" />}
              label="Novo agente"
              compact
              onClick={() => {
                useChatStore.setState({
                  creatingAgent: false,
                  viewingAgentId: null,
                  activeSessionId: null,
                  messages: [],
                  isStreaming: false,
                  streamingMessage: null,
                  pendingCount: 0,
                  isLoading: false,
                });
                setSidebarTab('agents');
                setOpen(false);
              }}
            />
            <PopoverItem
              icon={<MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />}
              label="Nova conversa"
              compact
              onClick={() => {
                createNewSession();
                setSidebarTab('sessions');
                setOpen(false);
              }}
            />
          </PopoverContent>
        </>
      )}
    </Popover>
  );
}
