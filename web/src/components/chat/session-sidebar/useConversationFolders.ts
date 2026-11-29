import { useCallback, useMemo, useState } from "react";

// ─── Types ──────────────────────────────────────────────────────────

export interface ConversationFolder {
  id: string;
  name: string;
  sessionIds: string[];
}

const STORAGE_KEY = "conversations-folders";

// ─── Persistence ────────────────────────────────────────────────────

function loadFolders(): ConversationFolder[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ConversationFolder[]) : [];
  } catch { return []; }
}

function saveFolders(folders: ConversationFolder[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(folders)); } catch {}
}

// ─── Hook ───────────────────────────────────────────────────────────

export function useConversationFolders() {
  const [folders, setFolders] = useState<ConversationFolder[]>(loadFolders);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const hasFolders = folders.length > 0;

  const createFolder = useCallback((name: string) => {
    setFolders((prev) => {
      const next = [...prev, { id: crypto.randomUUID(), name, sessionIds: [] }];
      saveFolders(next);
      return next;
    });
    setCreatingFolder(false);
  }, []);

  const startCreatingFolder = useCallback(() => setCreatingFolder(true), []);
  const cancelCreatingFolder = useCallback(() => setCreatingFolder(false), []);

  const renameFolder = useCallback((folderId: string, name: string) => {
    setFolders((prev) => {
      const next = prev.map((f) => (f.id === folderId ? { ...f, name } : f));
      saveFolders(next);
      return next;
    });
  }, []);

  const deleteFolder = useCallback((folderId: string) => {
    setFolders((prev) => {
      const next = prev.filter((f) => f.id !== folderId);
      saveFolders(next);
      return next;
    });
  }, []);

  const addToFolder = useCallback((folderId: string, sessionId: string) => {
    setFolders((prev) => {
      const cleaned = prev.map((f) => ({
        ...f,
        sessionIds: f.sessionIds.filter((id) => id !== sessionId),
      }));
      const next = cleaned.map((f) =>
        f.id === folderId ? { ...f, sessionIds: [...f.sessionIds, sessionId] } : f,
      );
      saveFolders(next);
      return next;
    });
  }, []);

  const removeFromFolder = useCallback((sessionId: string) => {
    setFolders((prev) => {
      const next = prev.map((f) => ({
        ...f,
        sessionIds: f.sessionIds.filter((id) => id !== sessionId),
      }));
      saveFolders(next);
      return next;
    });
  }, []);

  const toggleCollapsed = useCallback((folderId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  const folderedSessionIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of folders) {
      for (const id of f.sessionIds) set.add(id);
    }
    return set;
  }, [folders]);

  return {
    folders,
    hasFolders,
    folderedSessionIds,
    collapsedIds,
    creatingFolder,
    dragOverFolderId,
    setDragOverFolderId,
    startCreatingFolder,
    cancelCreatingFolder,
    createFolder,
    renameFolder,
    deleteFolder,
    addToFolder,
    removeFromFolder,
    toggleCollapsed,
  };
}
