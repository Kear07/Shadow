import { useEffect, type Dispatch, type SetStateAction } from "react";
import { useChatStore } from "@/store/chatStore";
import { useDebugStore } from "@/store/debugStore";
import { useSettingsStore } from "@/store/settingsStore";
import { trackMetric } from "@/lib/telemetry";

interface KeyboardShortcutsConfig {
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSessionSwitcherOpen: Dispatch<SetStateAction<boolean>>;
}

/** Handle ⌘⇧⌫ — delete last user+assistant pair */
function handleDeleteLastPair(): void {
  const state = useChatStore.getState();
  const { messages, deleteMessage, abortCurrentSession, activeSessionId, isStreaming } = state;
  if (messages.length === 0 || !activeSessionId) return;
  if (isStreaming) void abortCurrentSession();

  const lastUserIdx = messages.findLastIndex((m) => m.role === "user");
  if (lastUserIdx < 0) return;

  const noop = () => {};
  for (let i = lastUserIdx + 1; i < messages.length; i++) {
    if (messages[i].role !== "assistant") break;
    deleteMessage(activeSessionId, messages[i].id).catch(noop);
  }
  deleteMessage(activeSessionId, messages[lastUserIdx].id).catch(noop);
}

/** Handle ⌘⇧P — toggle plan/build mode */
function handleTogglePlanMode(): void {
  const { sessionInputMode, setSessionInputMode } = useChatStore.getState();
  const newMode = sessionInputMode === "build" ? "plan" : "build";
  setSessionInputMode(newMode);
  trackMetric("chat.input_mode_toggled", "count", 1, { new_mode: newMode, trigger: "shortcut_global" });
}

/** Handle ⌘1/2/3 — sidebar tab navigation */
function handleSidebarTab(key: string): void {
  const tabs = ["agents", "sessions", "plans"] as const;
  const tab = tabs[Number(key) - 1];
  const { setSidebarTab, sidebarOpen, toggleSidebar } = useChatStore.getState();
  setSidebarTab(tab);
  if (!sidebarOpen) toggleSidebar();
}

/** Handle ⌘[/] — session navigation */
function handleSessionNav(key: string, switchSession: (id: string) => Promise<void>, setSessionSwitcherOpen: Dispatch<SetStateAction<boolean>>): void {
  const { sessions: curSessions, activeSessionId: curActiveId } = useChatStore.getState();
  const rootSessions = curSessions.filter((s) => !s.parentId);
  if (rootSessions.length < 2 || !curActiveId) return;
  const currentIndex = rootSessions.findIndex((s) => s.id === curActiveId);
  if (currentIndex < 0) return;
  let nextIndex: number;
  if (key === "]") {
    nextIndex = currentIndex + 1 < rootSessions.length ? currentIndex + 1 : 0;
  } else {
    nextIndex = currentIndex - 1 >= 0 ? currentIndex - 1 : rootSessions.length - 1;
  }
  void switchSession(rootSessions[nextIndex].id);
  setSessionSwitcherOpen(true);
}

/**
 * Atalhos globais de teclado do painel de chat.
 * Cmd+K (palette), Cmd+F (busca), Cmd+N (nova sessão),
 * Cmd+, (config), Cmd+D (debug), Cmd+[/] (navegação sessões),
 * Cmd+Shift+P (toggle plan/build), Cmd+Shift+Backspace (deletar último par).
 */
export function useKeyboardShortcuts({
  setPaletteOpen,
  setSearchOpen,
  setSettingsOpen,
  setSessionSwitcherOpen,
}: KeyboardShortcutsConfig) {
  const createNewSession = useChatStore((s) => s.createNewSession);
  const switchSession = useChatStore((s) => s.switchSession);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (!isMeta) return;

      // Shift combos first
      if (e.shiftKey) {
        if (e.key === "p" || e.key === "P") { e.preventDefault(); handleTogglePlanMode(); return; }
        if (e.key === "Backspace") { e.preventDefault(); handleDeleteLastPair(); return; }
      }

      // Simple meta combos (no shift)
      if (e.shiftKey) return;

      switch (e.key) {
        case "k": e.preventDefault(); setPaletteOpen((v) => !v); return;
        case "f": e.preventDefault(); setSearchOpen((v) => !v); return;
        case "n": e.preventDefault(); createNewSession(); return;
        case ",": e.preventDefault(); setSettingsOpen((v) => !v); return;
        case "d":
          e.preventDefault();
          if (useSettingsStore.getState().enableDebugPanel) useDebugStore.getState().toggle();
          return;
        case "1": case "2": case "3":
          e.preventDefault(); handleSidebarTab(e.key); return;
        case "[": case "]":
          e.preventDefault(); handleSessionNav(e.key, switchSession, setSessionSwitcherOpen); return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Meta" || e.key === "Control") setSessionSwitcherOpen(false);
    };

    window.addEventListener("keydown", handler);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [createNewSession, switchSession, setPaletteOpen, setSearchOpen, setSettingsOpen, setSessionSwitcherOpen]);
}
