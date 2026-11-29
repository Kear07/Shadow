"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { cn } from "@/lib/utils";
import { useChatStore, EMPTY_QUEUE, PENDING_QUEUE_KEY } from "@/store/chatStore";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore, isMacOS } from "@/store/settingsStore";
import { useMigration } from "@/hooks/useMigration";
import { onOpenSettings, onAuthUpdated } from "@/lib/settings-events";
import { SessionSidebar } from "./session-sidebar";
import { SettingsDialog } from "./SettingsDialog";
import { ChatInput } from "./ChatInput";
import type { ChatInputActions } from "./ChatInput";
import { CommandPalette } from "./CommandPalette";
import { SearchBar } from "./SearchBar";
import DebugPanel from "./DebugPanel";
import { useDebugStore } from "@/store/debugStore";
import { ExportDialog } from "./ExportDialog";
import { UpdateBanner } from "./UpdateBanner";
import { PluginUpdateBanner } from "./PluginUpdateBanner";
import { DriveAuthBanner } from "./DriveAuthBanner";
import { SubAgentBreadcrumb } from "./SubAgentBreadcrumb";
import { AgentCreationForm } from "./AgentCreationForm";
import { AgentEmptyState } from "./AgentEmptyState";
import { AgentWelcome } from "./AgentWelcome";
import { useSessionAgent } from "@/hooks/useSessionAgent";
import { usePageVisibility } from "@/hooks/usePageVisibility";
import { useStreamingClass } from "@/hooks/useStreamingClass";
import { useIdleDetector } from "@/hooks/useIdleDetector";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSSOStore } from "@/features/sso/store/ssoStore";
import { PluginSidebar } from "@/components/plugins/PluginSidebar";
import { WorkflowsTab } from "@/features/workflow/components/WorkflowsTab";
import { usePlansStore } from "@/store/plansStore";
import { StreamingAurora } from "./StreamingAurora";
import { CollapseProvider } from "./CollapseContext";
import { ProcessingPill } from "./ProcessingPill";
import { PlanOverlay } from "./PlanOverlay";
import { SystemNotification } from "./SystemNotification";
import { SessionSummaryCard } from "./SessionSummaryCard";
import type { FileAttachment, ReplyReference, QuestionRequest } from "@shadow/shared";
import { processFileList } from "./FileUpload";

// Decomposed sub-modules
import {
  NativeScrollChat,
  ChannelHeader,
  ChildSessionView,
  SessionSwitcherOverlay,
  useKeyboardShortcuts,
  useDisplayItems,
  useMessageCallbacks,
} from "./chat-panel";

/** Processing pill floating overlay — extracted to reduce ChatPanel CC */
function ProcessingPillOverlay({ isStreaming, retryInfo }: Readonly<{ isStreaming: boolean; retryInfo: { attempt: number; maxAttempts: number } | null }>) {
  return (
    <div
      className={cn(
        "relative flex justify-center z-30 pointer-events-none h-0 mt-4",
        isStreaming ? "processing-pill-enter" : "processing-pill-exit",
      )}
      aria-hidden={!isStreaming}
    >
      <div className={cn(
        "absolute -bottom-2",
        isStreaming ? "pointer-events-auto" : "pointer-events-none",
      )}>
        <ProcessingPill label="Trabalhando" retryInfo={retryInfo} />
      </div>
    </div>
  );
}

/** Determine if ChatInput should be visible */
function shouldShowChatInput(
  viewingChildSessionId: string | null, activePlan: unknown, creatingAgent: boolean,
  hasMessages: boolean, isLoading: boolean, isProcessing: boolean, isStreaming: boolean,
  activeSessionIsAgent: boolean, viewingAgentId: string | null, sidebarTab: string,
): boolean {
  if (viewingChildSessionId || activePlan || creatingAgent) return false;
  return hasMessages || isLoading || isProcessing || isStreaming || activeSessionIsAgent || !!viewingAgentId || sidebarTab !== 'agents';
}

/** Apply non-reactive startup settings (sidebar default, notifications) */
function applyStartupSettings(): void {
  const { sidebarDefaultOpen } = useSettingsStore.getState();
  if (sidebarDefaultOpen) {
    useChatStore.setState({ sidebarOpen: true });
  }
  requestNotificationPermission();
}

/** Resolve auth error banners → success state when auth is updated */
function resolveAuthErrors(): void {
  const { messages } = useChatStore.getState();
  const isAuthError = (cat?: string) => cat === "auth" || cat === "not_configured";
  const hasAuthErrors = messages.some((m) => isAuthError(m.errorCategory));
  if (hasAuthErrors) {
    useChatStore.setState({
      messages: messages.map((m) =>
        isAuthError(m.errorCategory) ? { ...m, errorCategory: "auth_resolved" } : m,
      ),
    });
  }
}

/** Request notification permission if appropriate */
function requestNotificationPermission(): void {
  if (
    typeof Notification !== 'undefined' &&
    Notification.permission === 'default' &&
    useSettingsStore.getState().desktopNotifications
  ) {
    void Notification.requestPermission().catch(() => { });
  }
}

type SendMessageFn = (content: string, attachments?: FileAttachment[]) => Promise<void>;

/** Handle first-message session creation for local agents */
async function createLocalAgentSession(content: string, attachments: FileAttachment[] | undefined, sendMsg: SendMessageFn): Promise<boolean> {
  const agentId = useChatStore.getState().viewingAgentId;
  if (!agentId) return false;
  const title = content.length > 50 ? content.slice(0, 50).trim() + "..." : content.trim();
  try {
    await useChatStore.getState().createAgentSession(agentId, title);
    await sendMsg(content, attachments);
  } catch (err) {
    console.error("[ChatPanel] Failed to create agent session:", err);
    useChatStore.setState({ isStreaming: false, streamingMessage: null, pendingCount: 0, isLoading: false });
  }
  return true;
}

/** Empty state selector — extracted to reduce ChatPanel cognitive complexity */
function ChatEmptyStates({
  viewingAgentId, creatingAgent, hasMessages,
  isLoading, isProcessing, activeSessionIsAgent, sidebarTab,
}: Readonly<{
  viewingAgentId: string | null;
  creatingAgent: boolean; hasMessages: boolean; isLoading: boolean;
  isProcessing: boolean; activeSessionIsAgent: boolean; sidebarTab: string;
}>) {
  if (creatingAgent) return <AgentCreationForm />;
  if (viewingAgentId && !hasMessages) return <AgentWelcome />;
  if (!viewingAgentId && !hasMessages) {
    if ((isLoading || isProcessing)) {
      return (
        <div className="flex flex-col items-center justify-center h-full gap-3 px-4">
          <div className="relative flex items-center justify-center" style={{ width: 40, height: 40 }}>
            <span className="thinking-ring" />
            <span className="thinking-ring thinking-ring-2" />
            <div className="thinking-orb-centered" />
          </div>
          <span className="text-xs text-muted-foreground/70 thinking-label-appear">Pensando...</span>
        </div>
      );
    }
    if (!activeSessionIsAgent && sidebarTab === 'agents') return <AgentEmptyState />;
  }
  return null;
}

/** Render full-page views for special sidebar tabs, or children for default chat */
function SidebarTabContent({ sidebarTab, children }: Readonly<{ sidebarTab: string; children: React.ReactNode }>) {
  if (sidebarTab === "workflows") return <WorkflowsTab />;
  return <>{children}</>;
}

/**
 * Componente principal de chat standalone.
 * Orquestra: sidebar, header, mensagens, streaming, input flutuante, scroll, reply, settings,
 * command palette, search, export, quick prompts, file upload.
 */
export function ChatPanel() {
  // ─── Page visibility (pause animations when tab is hidden) ────────
  usePageVisibility();
  // ─── Streaming class (pause non-essential animations during streaming) ──
  useStreamingClass();
  // ─── Idle detector (blur caret + pause animations after 5s inactivity) ──
  useIdleDetector();

  // ─── Zustand selectors ──────────────────────────────────────────────
  // NOTA: `messages` NÃO é subscribed aqui — vive em useDisplayItems e useMessageCallbacks.
  // O ChatPanel só precisa saber se há mensagens (boolean primitivo = estável, sem re-render a cada token).
  const hasMessages = useChatStore((s) => s.messages.length > 0);
  const pendingCount = useChatStore((s) => s.pendingCount);
  const isLoading = useChatStore((s) => s.isLoading);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const retryInfo = useChatStore((s) => s.retryInfo);
  const systemNotifications = useChatStore(useShallow((s) => s.systemNotifications));
  const replyingTo = useChatStore((s) => s.replyingTo);
  const busySessionIds = useChatStore(useShallow((s) => s.busySessionIds));
  const unreadSessionIds = useChatStore(useShallow((s) => s.unreadSessionIds));
  const viewingChildSessionId = useChatStore((s) => s.viewingChildSessionId);
  // Only subscribe to the specific child session being viewed (not the whole object)
  const viewingChildInfo = useChatStore(
    (s) => (s.viewingChildSessionId ? s.childSessions[s.viewingChildSessionId] : undefined),
  );
  const childViewMessages = useChatStore(useShallow((s) => s.childViewMessages));
  const childViewLoading = useChatStore((s) => s.childViewLoading);
  const parentSessionTitle = useChatStore((s) => s.parentSessionTitle);

  // Zustand actions
  const dismissNotification = useChatStore((s) => s.dismissNotification);
  const loadMessages = useChatStore((s) => s.loadMessages);
  const initializeProvider = useChatStore((s) => s.initializeProvider);
  const abortCurrentSession = useChatStore((s) => s.abortCurrentSession);
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const creatingAgent = useChatStore((s) => s.creatingAgent);
  const sidebarTab = useChatStore((s) => s.sidebarTab);
  const viewingAgentId = useChatStore((s) => s.viewingAgentId);
  const answerQuestion = useChatStore((s) => s.answerQuestion);
  const rejectQuestion = useChatStore((s) => s.rejectQuestion);
  const cleanupStaleQuestions = useChatStore((s) => s.cleanupStaleQuestions);

  // Delegate
  const acceptDelegate = useChatStore((s) => s.acceptDelegate);
  const inlineDelegate = useChatStore((s) => s.inlineDelegate);
  const discardDelegate = useChatStore((s) => s.discardDelegate);
  const cleanupStaleDelegates = useChatStore((s) => s.cleanupStaleDelegates);
  const activePendingDelegate = useChatStore((s) =>
    s.pendingDelegates.length > 0 ? s.pendingDelegates[0] : null,
  );
  const restoreLastSession = useChatStore((s) => s.restoreLastSession);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const sessions = useChatStore((s) => s.sessions);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const navigateBack = useChatStore((s) => s.navigateBack);

  // Message Queue
  const activeQueue = useChatStore((s) => {
    const key = s.activeSessionId ?? PENDING_QUEUE_KEY;
    return s.messageQueues[key] ?? EMPTY_QUEUE;
  });

  // Pergunta pendente — primeira da fila. Booleano primitivo pro blur gate,
  // objeto completo só quando truthy (evita novo objeto a cada render).
  // Tamanho da fila é seletor primitivo pra o QuestionWizard mostrar "1 de N".
  const hasPendingQuestion = useChatStore((s) => s.pendingQuestions.length > 0);
  const pendingQueueSize = useChatStore((s) => s.pendingQuestions.length);
  const activePendingQuestion: QuestionRequest | null = useChatStore((s) =>
    s.pendingQuestions.length > 0 ? s.pendingQuestions[0] : null,
  );

  // Plans state
  const activePlan = usePlansStore((s) => s.activePlan);
  const closePlan = usePlansStore((s) => s.closePlan);

  // Sessão ativa — dados mínimos para resolução de agente (lookup O(1) via sessionsMap)
  const sessionsMap = useChatStore((s) => s.sessionsMap);
  const activeSessionForAgent = useMemo(() => {
    if (!activeSessionId) return undefined;
    return sessionsMap.get(activeSessionId);
  }, [activeSessionId, sessionsMap]);

  // Resolve agente + avatar pra sessão ativa (reativo — atualiza em rename/create/delete)
  const { agent: activeAgent, avatarUrl: activeAgentAvatar } = useSessionAgent(activeSessionForAgent);
  const activeSessionIsAgent = !!activeAgent;
  const agentDisplayName = activeAgent?.name ?? "Shadow";

  // Build AgentInfo for avatar hover popover
  const activeAgentInfo = useMemo(() => {
    if (!activeAgent) return undefined;
    return {
      name: activeAgent.name,
      role: activeAgent.role,
      avatar: activeAgentAvatar,
      emoji: activeAgent.emoji,
      skills: activeAgent.skillSlugs,
      tone: activeAgent.tone,
      behavior: activeAgent.behavior,
      memoryPolicy: activeAgent.memoryPolicy,
      createdAt: activeAgent.createdAt,
      updatedAt: activeAgent.updatedAt,
      lastInteraction: activeAgent.lastInteraction,
    };
  }, [activeAgent, activeAgentAvatar]);

  const userProfile = useUserProfile();
  const userName = userProfile?.name?.split(/\s+/)[0];

  // SSO avatar for user messages
  const userAvatarUrl = useSSOStore((s) => s.user?.picture);

  // Settings
  const showStreamingAurora = useSettingsStore((s) => s.showStreamingAurora);
  const showTimestamps = useSettingsStore((s) => s.showTimestamps);
  const enableDebugPanel = useSettingsStore((s) => s.enableDebugPanel);
  const debugPanelOpen = useDebugStore((s) => s.open);

  // ─── Custom hooks ──────────────────────────────────────────────────
  useMigration();

  // Detecta macOS para aplicar padding dos traffic lights (esquerda da janela)
  // Windows/Linux usam title bar nativo com botões na direita — sem padding extra
  const isMac = useMemo(() => isMacOS(), []);

  const {
    displayItems,
    compactionDividerIndex,
    lastTodoMessageId: _lastTodoMessageId,
    toolCallCount: _toolCallCount,
    userMessageHistory,
  } = useDisplayItems();

  const {
    handleReply,
    handleClearReply,
    handleBookmark,
    handleRegenerate,
    handleFork,
    handleDeleteMessage,
    handleSendMessage: baseSendMessage,
    handleAuthRetry,
  } = useMessageCallbacks();

  // ─── Local state ────────────────────────────────────────────────────
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<string | undefined>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [sessionSwitcherOpen, setSessionSwitcherOpen] = useState(false);
  const [isInitialLoadDone, setIsInitialLoadDone] = useState(false);

  useKeyboardShortcuts({ setPaletteOpen, setSearchOpen, setSettingsOpen, setSessionSwitcherOpen });

  // Listen for global "open settings" events (from auth error banners, etc.)
  useEffect(() => {
    return onOpenSettings((tab) => {
      setSettingsInitialTab(tab);
      setSettingsOpen(true);
    });
  }, []);

  // Listen for auth-updated events — resolve auth error banners → success state
  useEffect(() => {
    return onAuthUpdated(resolveAuthErrors);
  }, []);

  const isProcessing = pendingCount > 0;
  const showStopButton = isStreaming || isProcessing;
  const showChatInput = shouldShowChatInput(viewingChildSessionId, activePlan, creatingAgent, hasMessages, isLoading, isProcessing, isStreaming, activeSessionIsAgent, viewingAgentId, sidebarTab);
  const activeSessionTitle = activeSessionId ? sessionsMap.get(activeSessionId)?.title : undefined;
  const showDebugPanel = enableDebugPanel && debugPanelOpen;

  const handleSendMessage = useCallback(
    async (content: string, attachments?: FileAttachment[]) => {
      if (await createLocalAgentSession(content, attachments, sendMessage)) return;
      baseSendMessage(content, attachments);
    },
    [sendMessage, baseSendMessage],
  );

  // ─── Initialization ────────────────────────────────────────────────
  useEffect(() => {
    void initializeProvider();
    void restoreLastSession().then(() => {
      if (!useChatStore.getState().activeSessionId) {
        void loadMessages();
      }
      setIsInitialLoadDone(true);
    });
    void useChatStore.getState().loadSessions();
    applyStartupSettings();
  }, [loadMessages, initializeProvider, restoreLastSession]);

  // ─── Periodic stale-question cleanup ─────────────────────────────
  useEffect(() => {
    const id = setInterval(cleanupStaleQuestions, 60_000);
    return () => clearInterval(id);
  }, [cleanupStaleQuestions]);

  // ─── Periodic stale-delegate cleanup ─────────────────────────────
  useEffect(() => {
    const id = setInterval(cleanupStaleDelegates, 60_000);
    return () => clearInterval(id);
  }, [cleanupStaleDelegates]);


  // ─── Drag & Drop na área do chat ──────────────────────────────────
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const dragCounter = useRef(0);
  const addFilesRef = useRef<((files: FileAttachment[]) => void) | null>(null);
  const inputActionsRef = useRef<ChatInputActions | null>(null);

  // Track if streaming has been active at least once — prevents exit animation on initial mount.
  const hasStreamedRef = useRef(false);
  if (isStreaming) hasStreamedRef.current = true;

  const handleChatDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current++;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDraggingOver(true);
    }
  }, []);

  const handleChatDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) setIsDraggingOver(false);
  }, []);

  const handleChatDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const handleChatDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = 0;
    setIsDraggingOver(false);
    if (e.dataTransfer.files.length === 0) return;
    void processFileList(e.dataTransfer.files, activeSessionId ?? undefined).then((processed) => {
      if (processed.length > 0) addFilesRef.current?.(processed);
    });
  }, [activeSessionId]);

  // ─── Render ─────────────────────────────────────────────────────────
  return (
    <CollapseProvider sessionId={activeSessionId}>
      <div data-testid="chat-panel" className="flex flex-col h-full w-full relative">
        {/* Glassmorphism background — radial gradients are on <body> via CSS
             (background-attachment:fixed, zero compositor cost). Three div blobs
             with filter:blur(120-140px) removed — each was a ~500px GPU-rasterised
             layer kept permanently in VRAM. */}

        {/* Main body: sidebar + chat area */}
        <div className="flex flex-1 relative z-10 min-h-0">
          <SessionSidebar />

          {/* Chat area */}
          <div
            className="flex flex-col flex-1 min-w-0 relative overflow-hidden"
            onDragEnter={handleChatDragEnter}
            onDragLeave={handleChatDragLeave}
            onDragOver={handleChatDragOver}
            onDrop={handleChatDrop}
          >

            {/* Drop zone overlay */}
            {isDraggingOver && (
              <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/80 border-2 border-dashed border-primary/50 rounded-xl pointer-events-none">
                <p className="text-sm text-primary font-medium">Solte arquivos ou pastas aqui</p>
              </div>
            )}

            {/* Plan overlay */}
            {activePlan && <PlanOverlay plan={activePlan} onClose={closePlan} />}

            <SidebarTabContent sidebarTab={sidebarTab}>
            {/* Channel header — contextual toolbar (replaces ContextBar) */}
            <ChannelHeader
              agent={activeAgent}
              avatarUrl={activeAgentAvatar}
              sessionTitle={activeSessionForAgent?.title}
              onOpenExport={() => setExportOpen(true)}
            />

            {/* Update banner */}
            <UpdateBanner />

            {/* Plugin update banner */}
            <PluginUpdateBanner />

            {/* Drive scope re-auth banner */}
            <DriveAuthBanner />

            {/* Sub-agent breadcrumb */}
            {viewingChildSessionId && (
              <SubAgentBreadcrumb
                parentTitle={parentSessionTitle}
                childInfo={viewingChildInfo}
                onBack={navigateBack}
              />
            )}

            {/* Search bar */}
            <SearchBar open={searchOpen} onClose={() => setSearchOpen(false)} />

            {/* Streaming aurora */}
            <StreamingAurora active={showStreamingAurora && (isProcessing || isStreaming)} />

            {/* Messages area */}
            <div
              className={cn(
                "flex-1 overflow-hidden relative",
                "transition-opacity duration-300 ease-out",
                hasPendingQuestion && "opacity-60 pointer-events-none",
              )}
            >
              <SystemNotification
                notifications={systemNotifications}
                onDismiss={dismissNotification}
              />

              {/* Child session view (sub-agent) */}
              {viewingChildSessionId ? (
                <ChildSessionView
                  viewingChildSessionId={viewingChildSessionId}
                  childViewMessages={childViewMessages}
                  childViewLoading={childViewLoading}
                  activeAgentAvatar={activeAgentAvatar}
                  onDeleteMessage={deleteMessage}
                />
              ) : (
                <>
                  {/* Empty states — loading or no messages */}
                  <ChatEmptyStates
                    viewingAgentId={viewingAgentId}
                    creatingAgent={creatingAgent}
                    hasMessages={hasMessages}
                    isLoading={isLoading}
                    isProcessing={isProcessing}
                    activeSessionIsAgent={activeSessionIsAgent}
                    sidebarTab={sidebarTab}
                  />

                  {/* Native scroll message list */}
                  {!creatingAgent && displayItems.length > 0 && (
                    <NativeScrollChat
                      handleReply={handleReply}
                      handleBookmark={handleBookmark}
                      handleRegenerate={handleRegenerate}
                      handleFork={handleFork}
                      handleDeleteMessage={handleDeleteMessage}
                      handleAuthRetry={handleAuthRetry}
                      compactionDividerIndex={compactionDividerIndex}
                      showTimestamps={showTimestamps}
                      activeAgentAvatar={activeAgentAvatar}
                      activeAgentInfo={activeAgentInfo}
                      isInitialLoadDone={isInitialLoadDone}
                      agentDisplayName={agentDisplayName}
                      userName={userName}
                      userAvatarUrl={userAvatarUrl}
                    />
                  )}

                  {/* Session summary card — shows at end of SDK sessions */}
                  <SessionSummaryCard />

                </>
              )}
            </div>

            {/* Processing pill — floats above the input area */}
            {!viewingChildSessionId && hasStreamedRef.current && (
              <ProcessingPillOverlay isStreaming={isStreaming} retryInfo={retryInfo} />
            )}

            {/* Chat input — visible when not in sub-agent view, plan overlay, or agent creation */}
            {showChatInput && (
              <ChatInput
                showStopButton={showStopButton}
                pendingCount={pendingCount}
                isProcessing={isProcessing}
                replyingTo={replyingTo}
                onClearReply={handleClearReply}
                onSendMessage={handleSendMessage}
                onAbort={abortCurrentSession}
                userMessageHistory={userMessageHistory}
                queueCount={activeQueue.length}
                addFilesRef={addFilesRef}
                inputActionsRef={inputActionsRef}
                elevated={false}
                pendingQuestion={activePendingQuestion}
                pendingQueueSize={pendingQueueSize}
                onAnswerQuestion={answerQuestion}
                onRejectQuestion={rejectQuestion}
                pendingDelegate={activePendingDelegate}
                onAcceptDelegate={acceptDelegate}
                onInlineDelegate={inlineDelegate}
                onDiscardDelegate={discardDelegate}
              />
            )}

            </SidebarTabContent>
          </div>{/* end chat area */}

          <PluginSidebar />

        </div>{/* end main body */}

        {/* Dialogs & overlays */}
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenExport={() => setExportOpen(true)}
          inputActionsRef={inputActionsRef}
          hasMessages={hasMessages}
          sessionTitle={activeSessionTitle}
        />
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
        <SettingsDialog open={settingsOpen} onClose={() => { setSettingsOpen(false); setSettingsInitialTab(undefined); }} initialTab={settingsInitialTab} />
        {showDebugPanel && <DebugPanel />}

        {/* Session switcher overlay */}
        {sessionSwitcherOpen && !sidebarOpen && (
          <SessionSwitcherOverlay
            sessions={sessions}
            activeSessionId={activeSessionId}
            busySessionIds={busySessionIds}
            unreadSessionIds={unreadSessionIds}
          />
        )}
      </div>
    </CollapseProvider>
  );
}
