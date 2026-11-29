import { useCallback, useEffect, useRef, useState } from "react";
import { useChatStore } from "@/store/chatStore";
import { rebuildSessionsMap } from "@/store/chat/types";
import { getActiveBridge } from "@/store/providerStore";
import { usePlansStore } from "@/store/plansStore";

/**
 * Hook for session action operations: rename, delete (with confirmation), compact, reload.
 */
export function useSessionActions() {
  const sessions = useChatStore((s) => s.sessions);
  const loadSessions = useChatStore((s) => s.loadSessions);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const compactSession = useChatStore((s) => s.compactSession);

  // Loading state for reload
  const [isLoading, setIsLoading] = useState(false);

  // Inline editing (rename)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const editInputRef = useRef<HTMLInputElement>(null);

  // Compaction loading per session
  const [compactingSessionId, setCompactingSessionId] = useState<string | null>(null);

  // Delete confirmation (ID of session awaiting confirmation)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmDeleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Focus edit input when entering rename mode
  useEffect(() => {
    if (editingSessionId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingSessionId]);

  const handleReload = useCallback(async () => {
    setIsLoading(true);
    try {
      await loadSessions();
    } finally {
      setIsLoading(false);
    }
  }, [loadSessions]);

  /** Inicia fluxo de confirmação de delete — auto-cancela após 3s */
  const requestDelete = useCallback((sessionId: string) => {
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
    setConfirmDeleteId(sessionId);
    confirmDeleteTimer.current = setTimeout(() => {
      setConfirmDeleteId(null);
      confirmDeleteTimer.current = null;
    }, 3000);
  }, []);

  /** Confirma e executa o delete */
  const confirmDelete = useCallback(
    (sessionId: string) => {
      if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
      setConfirmDeleteId(null);
      confirmDeleteTimer.current = null;
      void deleteSession(sessionId);
    },
    [deleteSession],
  );

  /** Iniciar edição inline (duplo-clique) */
  const startRename = useCallback((sessionId: string, currentTitle: string) => {
    setEditingSessionId(sessionId);
    setEditingTitle(currentTitle);
  }, []);

  /** Obter título original de uma sessão */
  const getOriginalTitle = useCallback(
    (sessionId: string) => {
      return sessions.find((s) => s.id === sessionId)?.title ?? "";
    },
    [sessions],
  );

  /** Confirmar rename */
  const confirmRename = useCallback(() => {
    if (!editingSessionId) return;
    const trimmed = editingTitle.trim();
    if (trimmed && trimmed !== getOriginalTitle(editingSessionId)) {
      const bridge = getActiveBridge();
      if (bridge) {
        bridge.sessions.rename(editingSessionId, trimmed).catch((err: unknown) => {
          console.warn("[SessionSidebar] Erro ao renomear sessão:", err);
        });
      }
      useChatStore.setState((state) => {
        const newSessions = state.sessions.map((s) =>
          s.id === editingSessionId ? { ...s, title: trimmed } : s,
        );
        return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
      });
    }
    setEditingSessionId(null);
    setEditingTitle("");
  }, [editingSessionId, editingTitle, getOriginalTitle]);

  /** Cancelar rename */
  const cancelRename = useCallback(() => {
    setEditingSessionId(null);
    setEditingTitle("");
  }, []);

  return {
    isLoading,
    editingSessionId,
    editingTitle,
    editInputRef,
    compactingSessionId,
    confirmDeleteId,
    handleReload,
    requestDelete,
    confirmDelete,
    startRename,
    confirmRename,
    cancelRename,
    setEditingTitle,
    setCompactingSessionId,
    setEditingSessionId,
    compactSession,
  };
}

/**
 * Hook for sidebar data loading on open.
 */
export function useSidebarInit(
  sidebarOpen: boolean,
  handleReload: () => Promise<void>,
  setSearchQuery: (q: string) => void,
  setEditingSessionId: (id: string | null) => void,
) {
  const fetchPlans = usePlansStore((s) => s.fetchPlans);

  useEffect(() => {
    if (sidebarOpen) {
      void handleReload();
      void fetchPlans();
      setSearchQuery("");
      setEditingSessionId(null);
    }
  }, [sidebarOpen, handleReload, fetchPlans, setSearchQuery, setEditingSessionId]);
}
