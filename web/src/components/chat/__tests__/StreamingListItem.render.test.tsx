/**
 * Testes de renderização do StreamingListItem — item de streaming no chat.
 *
 * StreamingListItem renderiza StreamingBubble com conteúdo throttled (rAF).
 * Usa useThrottledStreamingContent, chatStore, agentStore.
 *
 * Mocks pesados: chatStore, agentStore, useThrottledStreamingContent,
 * StreamingBubble, constants (refs).
 *
 * Cenários cobertos:
 * - Renderiza placeholder 1px quando streaming inativo
 * - Renderiza StreamingBubble quando streaming ativo
 * - Passa content, thinkingContent, toolSteps, agentAvatar pro StreamingBubble
 * - NÃO passa toolSteps vazio (undefined)
 * - onAbort repassa abortCurrentSession do store
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// ── Mocks hoisted ──

const mockStreamingState = vi.hoisted(() => ({
  isActive: false,
  content: '',
  thinkingContent: '',
  toolSteps: [] as Array<{ id: string; toolName: string; status: string }>,
}));

const mockStreamingStickyRef = vi.hoisted(() => ({ current: true }));

const mockAbortCurrentSession = vi.hoisted(() => vi.fn());
const mockActiveAgentConfig = vi.hoisted(() => ({ current: undefined as string | undefined }));

vi.mock('@/hooks/useThrottledStreamingContent', () => ({
  useThrottledStreamingContent: () => mockStreamingState,
}));

vi.mock('../chat-panel/constants', () => ({
  scrollContainerRef: { current: null },
  streamingStickyRef: mockStreamingStickyRef,
  sharedIsAtBottomRef: { current: true },
}));

const mockChatState = vi.hoisted(() => ({
  abortCurrentSession: mockAbortCurrentSession,
  activeSessionId: 'session-1',
  sessionsMap: new Map([
    ['session-1', { agentConfig: undefined as string | undefined }],
  ]),
  childSessions: {} as Record<string, unknown>,
  navigateToChild: undefined as ((id: string) => void) | undefined,
}));

vi.mock('@/store/chatStore', () => {
  const selectorFn = (selector: (s: Record<string, unknown>) => unknown) => {
    // Update agentConfig from hoisted ref before each call
    mockChatState.sessionsMap = new Map([
      ['session-1', { agentConfig: mockActiveAgentConfig.current }],
    ]);
    return selector(mockChatState as unknown as Record<string, unknown>);
  };
  selectorFn.getState = () => mockChatState;
  selectorFn.subscribe = () => () => {};
  return { useChatStore: selectorFn };
});

const mockGetAgentForSession = vi.hoisted(() => ({ current: () => null as Record<string, unknown> | null }));

vi.mock('@/store/agentStore', () => ({
  useAgentStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      agents: [],
      getAgentForSession: mockGetAgentForSession.current,
    }),
}));

vi.mock('@/lib/agentAvatars', () => ({
  getAgentAvatarFromAgent: () => '/avatar.png',
}));

vi.mock('../StreamingBubble', () => ({
  StreamingBubble: (props: Record<string, unknown>) => (
    <div
      data-testid="streaming-bubble"
      data-content={props.content}
      data-thinking={props.thinkingContent}
      data-has-tools={props.toolSteps ? 'true' : 'false'}
      data-avatar={props.agentAvatar ?? ''}
      data-sender={props.senderName ?? ''}
    >
      <button data-testid="abort-btn" onClick={props.onAbort as () => void}>abort</button>
    </div>
  ),
}));

import { StreamingListItem } from '../chat-panel/StreamingListItem';

describe('StreamingListItem — renderização', () => {
  beforeEach(() => {
    mockStreamingState.isActive = false;
    mockStreamingState.content = '';
    mockStreamingState.thinkingContent = '';
    mockStreamingState.toolSteps = [];
    mockStreamingStickyRef.current = true;
    mockActiveAgentConfig.current = undefined;
    mockGetAgentForSession.current = () => null;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Inativo ──

  it('deve retornar null quando streaming inativo', () => {
    mockStreamingState.isActive = false;
    const { container } = render(<StreamingListItem />);
    expect(container.firstElementChild).toBeNull();
  });

  it('NÃO deve renderizar StreamingBubble quando inativo', () => {
    mockStreamingState.isActive = false;
    render(<StreamingListItem />);
    expect(screen.queryByTestId('streaming-bubble')).not.toBeInTheDocument();
  });

  // ── Ativo ──

  it('deve renderizar StreamingBubble quando streaming ativo', () => {
    mockStreamingState.isActive = true;
    mockStreamingState.content = 'Olá mundo';
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toBeInTheDocument();
  });

  it('deve passar content pro StreamingBubble', () => {
    mockStreamingState.isActive = true;
    mockStreamingState.content = 'resposta parcial';
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-content', 'resposta parcial');
  });

  it('deve passar thinkingContent pro StreamingBubble', () => {
    mockStreamingState.isActive = true;
    mockStreamingState.thinkingContent = 'pensando...';
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-thinking', 'pensando...');
  });

  it('deve passar toolSteps quando não vazio', () => {
    mockStreamingState.isActive = true;
    mockStreamingState.toolSteps = [{ id: 's1', toolName: 'bash', status: 'running' }];
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-has-tools', 'true');
  });

  it('NÃO deve passar toolSteps quando vazio (undefined)', () => {
    mockStreamingState.isActive = true;
    mockStreamingState.toolSteps = [];
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-has-tools', 'false');
  });

  it('onAbort deve chamar abortCurrentSession do store', () => {
    mockStreamingState.isActive = true;
    render(<StreamingListItem />);
    screen.getByTestId('abort-btn').click();
    expect(mockAbortCurrentSession).toHaveBeenCalled();
  });

  // ── Agent avatar resolution (lines 32-41) ──

  it('deve resolver agentAvatar via JSON.parse quando getAgentForSession retorna null', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"avatar":"🤖"}';
    render(<StreamingListItem />);
    const bubble = screen.getByTestId('streaming-bubble');
    // The JSON.parse path: config.avatar = "🤖", so it should return "🤖"
    expect(bubble).toHaveAttribute('data-avatar', '🤖');
  });

  it('deve retornar undefined quando JSON.parse falha (config inválido)', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = 'not-valid-json{{{';
    render(<StreamingListItem />);
    const bubble = screen.getByTestId('streaming-bubble');
    expect(bubble).toHaveAttribute('data-avatar', '');
  });

  it('deve retornar undefined quando JSON.parse ok mas sem avatar', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"agentId":"test"}';
    render(<StreamingListItem />);
    const bubble = screen.getByTestId('streaming-bubble');
    expect(bubble).toHaveAttribute('data-avatar', '');
  });

  it('deve retornar undefined quando activeAgentConfig é undefined', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = undefined;
    render(<StreamingListItem />);
    const bubble = screen.getByTestId('streaming-bubble');
    expect(bubble).toHaveAttribute('data-avatar', '');
  });

  // ── displayName (senderName) — cobertura do memo unificado ──

  it('deve passar displayName "Shadow" quando sem agentConfig', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = undefined;
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-sender', 'Shadow');
  });

  it('deve passar displayName do agente quando getAgentForSession retorna agente', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"agentId":"a1"}';
    mockGetAgentForSession.current = () => ({ name: 'Artesão do Nitro', avatar: '🔀' });
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-sender', 'Artesão do Nitro');
  });

  it('deve extrair displayName do JSON quando agente excluído (fallback)', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"name":"Agente Removido","avatar":"🗑️"}';
    mockGetAgentForSession.current = () => null;
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-sender', 'Agente Removido');
  });

  it('deve fallback pra "Shadow" quando JSON inválido', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = 'not-json{{{';
    mockGetAgentForSession.current = () => null;
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-sender', 'Shadow');
  });

  it('deve fallback pra "Shadow" quando JSON ok mas sem name', () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"agentId":"test"}';
    mockGetAgentForSession.current = () => null;
    render(<StreamingListItem />);
    expect(screen.getByTestId('streaming-bubble')).toHaveAttribute('data-sender', 'Shadow');
  });
});
