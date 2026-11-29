import type { SessionListItem, ChildSessionInfo, CustomAgent } from "@shadow/shared";

/** Props for session item rendering */
export interface SessionItemProps {
  session: SessionListItem;
  /** All agents from the store — passed down so resolveSessionAgent can match pivot/agentConfig */
  storeAgents: CustomAgent[];
  isActive: boolean;
  isActiveTree: boolean;
  isBusy: boolean;
  hasError: boolean;
  hasQuestion: boolean;
  hasUnread: boolean;
  isEditing: boolean;
  editingTitle: string;
  childCount: number;
  isExpanded: boolean;
  confirmDeleteId: string | null;
  compactingSessionId?: string | null;
  childSessions?: SessionListItem[];
  children?: SessionListItem[];
  childSessionsMap: Record<string, Record<string, ChildSessionInfo>>;
  busySessionIds: string[];
  questionSessionIds: string[];
  errorSessionIds: string[];
  activeSessionId: string | null;
  folders?: Array<{ id: string; name: string; sessionIds?: string[] }>;
  onMoveToFolder?: (folderId: string, sessionId: string) => void;
  onRemoveFromFolder?: (sessionId: string) => void;
  onSwitchSession: (id: string) => void;
  onClosePlan: () => void;
  onToggleExpanded: (id: string) => void;
  onStartPopoverTimer?: (id: string) => void;
  onCancelPopover?: () => void;
  onStartRename: (id: string, title: string) => void;
  onSetEditingTitle: (title: string) => void;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  onRequestDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onSetSessionItemRef: (id: string, el: HTMLElement | null) => void;
}

/** Props for child session item rendering */
export interface ChildSessionItemProps {
  child: SessionListItem;
  parentId: string;
  idx: number;
  isExpanded: boolean;
  childIsActive: boolean;
  childIsBusy: boolean;
  childHasError: boolean;
  childHasQuestion: boolean;
  childInfo: ChildSessionInfo | undefined;
  confirmDeleteId: string | null;
  onSwitchSession: (id: string) => void;
  onClosePlan: () => void;
  onRequestDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onSetSessionItemRef: (id: string, el: HTMLElement | null) => void;
}

/** Popover state returned by usePopover */
export interface PopoverState {
  popoverSessionId: string | null;
  popoverPos: { top: number; left: number } | null;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  startPopoverTimer: (sessionId: string) => void;
  cancelPopover: () => void;
  cancelPopoverNow: () => void;
  sessionItemRefs: React.RefObject<Map<string, HTMLElement>>;
}

/** Action popover props */
export interface ActionPopoverProps {
  popoverSessionId: string;
  popoverPos: { top: number; left: number };
  popoverRef: React.RefObject<HTMLDivElement | null>;
  popoverCloseTimer: React.RefObject<ReturnType<typeof setTimeout> | null>;
  popoverTimer: React.RefObject<ReturnType<typeof setTimeout> | null>;
  confirmDeleteId: string | null;
  compactingSessionId?: string | null;
  sessions: SessionListItem[];
  onCancelPopover?: () => void;
  onCancelPopoverNow: () => void;
  onStartRename: (id: string, title: string) => void;
  onCompactSession: (id: string) => Promise<boolean>;
  onSetCompactingSessionId: (id: string | null) => void;
  onRequestDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
}
