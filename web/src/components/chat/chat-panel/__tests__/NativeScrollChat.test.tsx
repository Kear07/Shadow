/**
 * Testes do NativeScrollChat — lista de mensagens com scroll nativo.
 *
 * Foco na lógica de branching (tipos de item, scroll hooks, streaming transitions)
 * sem integração pesada. Todos os child components e hooks são stubados.
 *
 * Nota: NativeScrollChat é memo(). Para testar efeitos que dependem de valores
 * do store (isLoadingOlder, isStreaming), precisamos forçar re-render mudando
 * uma prop que o memo() compara, ou usando key diferente.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { DisplayItem } from '../constants';

// ── Mock state ──

const mockStoreState: Record<string, any> = {
  childSessions: [],
  answerQuestion: vi.fn(),
  rejectQuestion: vi.fn(),
  navigateToChild: vi.fn(),
  sendMessage: vi.fn(),
  isStreaming: false,
  isLoadingOlder: false,
};

vi.mock('@/store/chatStore', () => {
  const store = Object.assign(
    (selector: any) => selector(mockStoreState),
    {
      getState: () => mockStoreState,
      subscribe: () => () => {},
    },
  );
  return { useChatStore: store };
});

vi.mock('@/store/agentStore', () => ({
  useAgentStore: (selector: any) => selector({ agents: [], activeAgentId: null }),
}));

// ── Mock hooks ──

let mockDisplayItems: DisplayItem[] = [];

vi.mock('../useDisplayItems', () => ({
  useDisplayItems: () => ({ displayItems: mockDisplayItems }),
}));

const mockScrollHook = {
  syncContainerRef: vi.fn(),
  sentinelRef: { current: null },
  isInitialLoad: { current: true },
  isAtBottomRef: { current: true },
  showScrollToBottom: false,
  scrollToBottom: vi.fn(),
  scrollOnNewContent: vi.fn(),
  handleScrollToBottom: vi.fn(),
  saveScrollPosition: vi.fn(),
  restoreScrollPosition: vi.fn(),
};

vi.mock('../useNativeScroll', () => ({
  useNativeScroll: () => mockScrollHook,
}));

// ── Mock child components ──

vi.mock('../../MessageBubble', () => ({
  MessageBubble: (props: any) => (
    <div
      data-testid={`msg-${props.messageId}`}
      data-role={props.role}
      data-content={props.content}
      data-hide-avatar={String(!!props.hideAvatar)}
      data-has-tool-steps={String(!!props.toolSteps?.length)}
      data-has-thinking={String(!!props.thinkingContent)}
      data-error-category={props.errorCategory ?? ''}
      data-error-detail={props.errorDetail ?? ''}
      data-has-on-retry={String(typeof props.onRetry === 'function')}
    >
      {props.content}
      {props.onRetry && (
        <button data-testid={`retry-${props.messageId}`} onClick={props.onRetry}>
          retry
        </button>
      )}
    </div>
  ),
}));

vi.mock('../StreamingListItem', () => ({
  StreamingListItem: () => <div data-testid="streaming-item">streaming...</div>,
}));

vi.mock('../NativeScrollHeader', () => ({
  NativeScrollHeader: () => <div data-testid="scroll-header">header</div>,
}));

vi.mock('../NativeScrollFooter', () => ({
  NativeScrollFooter: () => <div data-testid="scroll-footer">footer</div>,
}));

vi.mock('../CompactionDivider', () => ({
  CompactionDivider: () => <div data-testid="compaction-divider">compacted</div>,
}));

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' '),
}));

// ── Import após mocks ──

import { NativeScrollChat } from '../NativeScrollChat';

// ── Helpers ──

function makeMsgItem(overrides: Record<string, any> = {}): DisplayItem {
  return {
    type: 'message',
    msg: {
      id: overrides.id ?? 'msg-1',
      role: overrides.role ?? 'assistant',
      content: overrides.content ?? 'hello world',
      timestamp: overrides.timestamp ?? '2024-01-01T00:00:00Z',
      toolSteps: overrides.toolSteps,
      thinkingContent: overrides.thinkingContent,
      compacted: overrides.compacted ?? false,
      ...overrides.msgExtra,
    },
    mergedToolSteps: overrides.mergedToolSteps,
    mergedThinking: overrides.mergedThinking,
  } as DisplayItem;
}

function makeToolGroupItem(msgs: Record<string, any>[]): DisplayItem {
  return {
    type: 'tool-group',
    msgs: msgs.map((m, i) => ({
      id: m.id ?? `tg-${i}`,
      role: 'assistant',
      content: '',
      toolSteps: m.toolSteps ?? [{ name: 'test_tool', status: 'completed' }],
      thinkingContent: m.thinkingContent,
      compacted: m.compacted ?? false,
    })),
  } as DisplayItem;
}

function makeStreamingItem(): DisplayItem {
  return { type: 'streaming' };
}

const defaultProps = {
  handleReply: vi.fn(),
  handleBookmark: vi.fn(),
  handleRegenerate: vi.fn(),
  handleFork: vi.fn(),
  handleDeleteMessage: vi.fn(),
  handleAuthRetry: vi.fn(),
  compactionDividerIndex: -1,
  showTimestamps: false,
  activeAgentAvatar: undefined,
  isInitialLoadDone: true,
};

// Stub requestAnimationFrame for effects
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });

/**
 * Helper: renderiza com key para forçar remount completo.
 * Necessário porque NativeScrollChat é memo() e useEffect deps
 * vêm do store mock (sem subscription real do Zustand).
 */
let renderKey = 0;
function renderFresh(props = defaultProps) {
  renderKey++;
  return render(<NativeScrollChat key={renderKey} {...props} />);
}

beforeEach(() => {
  mockDisplayItems = [];
  mockStoreState.isStreaming = false;
  mockStoreState.isLoadingOlder = false;
  mockScrollHook.showScrollToBottom = false;
  mockScrollHook.scrollToBottom.mockClear();
  mockScrollHook.scrollOnNewContent.mockClear();
  mockScrollHook.saveScrollPosition.mockClear();
  mockScrollHook.restoreScrollPosition.mockClear();
  mockScrollHook.isInitialLoad.current = true;
});

afterEach(() => {
  cleanup();
});

// ── Testes ──

describe('NativeScrollChat', () => {
  it('renderiza vazio quando displayItems = []', () => {
    mockDisplayItems = [];
    renderFresh();
    // Header e footer sempre presentes
    expect(screen.getByTestId('scroll-header')).toBeTruthy();
    expect(screen.getByTestId('scroll-footer')).toBeTruthy();
    // Nenhuma mensagem
    expect(screen.queryByTestId(/^msg-/)).toBeNull();
    expect(screen.queryByTestId('streaming-item')).toBeNull();
  });

  it('renderiza MessageBubble para item type "message"', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'abc', role: 'user', content: 'hi there' }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-abc');
    expect(bubble).toBeTruthy();
    expect(bubble).toHaveAttribute('data-role', 'user');
    expect(bubble).toHaveAttribute('data-content', 'hi there');
  });

  it('renderiza StreamingListItem para item type "streaming"', () => {
    mockDisplayItems = [makeStreamingItem()];
    renderFresh();
    expect(screen.getByTestId('streaming-item')).toBeTruthy();
  });

  it('renderiza MessageBubble com merged data para item type "tool-group"', () => {
    mockDisplayItems = [
      makeToolGroupItem([
        { id: 'tg-0', toolSteps: [{ name: 'read_file', status: 'completed' }], thinkingContent: 'thinking part 1' },
        { id: 'tg-1', toolSteps: [{ name: 'write_file', status: 'completed' }], thinkingContent: 'thinking part 2' },
      ]),
    ];
    renderFresh();
    // Tool group renders with first msg id
    const bubble = screen.getByTestId('msg-tg-0');
    expect(bubble).toBeTruthy();
    expect(bubble).toHaveAttribute('data-role', 'assistant');
    expect(bubble).toHaveAttribute('data-has-tool-steps', 'true');
    expect(bubble).toHaveAttribute('data-has-thinking', 'true');
  });

  it('scrollToBottom chamado quando isInitialLoadDone', () => {
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];
    renderFresh();
    expect(mockScrollHook.scrollToBottom).toHaveBeenCalled();
  });

  it('scrollOnNewContent chamado quando displayItems.length cresce', () => {
    // Render with 1 item, then remount with 2 items — but useEffect
    // compares current length vs ref (initialized to current length).
    // Trick: start with items, then key-remount with more items won't work.
    // Instead: render once with 0 items (ref = 0), then rerender with 1 item.
    mockDisplayItems = [];
    // Use a wrapper that re-renders properly
    const { rerender } = render(
      <NativeScrollChat key="scroll-test" {...defaultProps} isInitialLoadDone={false} />
    );

    mockScrollHook.scrollOnNewContent.mockClear();
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];
    // Change isInitialLoadDone to force memo re-render
    rerender(
      <NativeScrollChat key="scroll-test" {...defaultProps} isInitialLoadDone={true} />
    );

    expect(mockScrollHook.scrollOnNewContent).toHaveBeenCalled();
  });

  it('saveScrollPosition chamado quando isLoadingOlder fica true no mount', () => {
    // Mount fresh with isLoadingOlder=true — the useEffect runs on mount.
    // prevIsLoadingOlderRef.current starts as false, isLoadingOlder=true → save.
    mockStoreState.isLoadingOlder = true;
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];
    renderFresh();
    expect(mockScrollHook.saveScrollPosition).toHaveBeenCalled();
  });

  it('restoreScrollPosition chamado quando isLoadingOlder é false após mount com true', () => {
    // First mount with isLoadingOlder=true to set prevRef to true
    mockStoreState.isLoadingOlder = true;
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];
    const { rerender } = render(
      <NativeScrollChat key="restore-test" {...defaultProps} showTimestamps={false} />
    );
    mockScrollHook.restoreScrollPosition.mockClear();

    // Now set isLoadingOlder to false and force re-render by changing a prop
    mockStoreState.isLoadingOlder = false;
    rerender(
      <NativeScrollChat key="restore-test" {...defaultProps} showTimestamps={true} />
    );

    expect(mockScrollHook.restoreScrollPosition).toHaveBeenCalled();
  });

  it('botão scroll-to-bottom visível quando condições atendidas', () => {
    mockScrollHook.showScrollToBottom = true;
    mockStoreState.isStreaming = false;
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];

    renderFresh();
    const btn = screen.getByRole('button', { name: 'Ir para o final' });
    expect(btn).toBeTruthy();
  });

  it('botão scroll-to-bottom visível durante streaming quando user scrollou pra cima', () => {
    mockScrollHook.showScrollToBottom = true;
    mockStoreState.isStreaming = true;
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];

    renderFresh();
    expect(screen.getByRole('button', { name: 'Ir para o final' })).toBeInTheDocument();
  });

  it('botão scroll-to-bottom escondido quando não tem items', () => {
    mockScrollHook.showScrollToBottom = true;
    mockStoreState.isStreaming = false;
    mockDisplayItems = [];

    renderFresh();
    expect(screen.queryByRole('button', { name: 'Ir para o final' })).toBeNull();
  });

  it('compaction divider renderizado no índice correto', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'm1', compacted: true }),
      makeMsgItem({ id: 'm2', content: 'current context' }),
    ];
    // Divider should show at index 1 (first non-compacted after compacted)
    renderFresh({ ...defaultProps, compactionDividerIndex: 1 });
    expect(screen.getByTestId('compaction-divider')).toBeTruthy();
  });

  it('compaction divider NÃO renderizado quando index é -1', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'm1' }),
      makeMsgItem({ id: 'm2' }),
    ];
    renderFresh({ ...defaultProps, compactionDividerIndex: -1 });
    expect(screen.queryByTestId('compaction-divider')).toBeNull();
  });

  it('múltiplos tipos de items renderizados na ordem correta', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'u1', role: 'user', content: 'question' }),
      makeMsgItem({ id: 'a1', role: 'assistant', content: 'answer' }),
      makeStreamingItem(),
    ];
    mockStoreState.isStreaming = true;

    renderFresh();
    expect(screen.getByTestId('msg-u1')).toBeTruthy();
    expect(screen.getByTestId('msg-a1')).toBeTruthy();
    expect(screen.getByTestId('streaming-item')).toBeTruthy();
  });

  it('avatar aparece apenas na última mensagem do grupo consecutivo (isLastInGroup)', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'a1', role: 'assistant', content: 'first' }),
      makeMsgItem({ id: 'a2', role: 'assistant', content: 'second' }),
    ];
    renderFresh();
    const first = screen.getByTestId('msg-a1');
    const second = screen.getByTestId('msg-a2');
    // First message: next has same role → NOT last in group → hideAvatar=true
    expect(first).toHaveAttribute('data-hide-avatar', 'true');
    // Second message: no next item → last in group → hideAvatar=false
    expect(second).toHaveAttribute('data-hide-avatar', 'false');
  });

  it('wasStreamingRef: transição streaming→committed renderiza sem crash', () => {
    // Mount com streaming ativo
    mockStoreState.isStreaming = true;
    mockDisplayItems = [makeStreamingItem()];
    const { rerender } = render(
      <NativeScrollChat key="was-streaming" {...defaultProps} isInitialLoadDone={true} showTimestamps={false} />
    );

    // Streaming termina → committed message aparece
    mockStoreState.isStreaming = false;
    mockDisplayItems = [
      makeMsgItem({ id: 'committed-1', role: 'assistant', content: 'done' }),
    ];
    // Force re-render via prop change (memo needs at least one changed prop)
    rerender(
      <NativeScrollChat key="was-streaming" {...defaultProps} isInitialLoadDone={true} showTimestamps={true} />
    );

    expect(screen.getByTestId('msg-committed-1')).toBeTruthy();
    expect(screen.getByTestId('msg-committed-1')).toHaveAttribute('data-content', 'done');
  });

  it('header e footer sempre presentes', () => {
    mockDisplayItems = [makeMsgItem({ id: 'm1' })];
    renderFresh();
    expect(screen.getByTestId('scroll-header')).toBeTruthy();
    expect(screen.getByTestId('scroll-footer')).toBeTruthy();
  });

  // ─── onRetry callbacks (getRetryAuthHandler + handleRetryContinue) ──────

  it('mensagem com errorCategory="auth_resolved" recebe onRetry (getRetryAuthHandler)', () => {
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-auth',
        role: 'assistant',
        content: 'auth error',
        msgExtra: { errorCategory: 'auth_resolved' },
      }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-err-auth');
    expect(bubble).toHaveAttribute('data-error-category', 'auth_resolved');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'true');
    // Retry button rendered by mock
    const retryBtn = screen.getByTestId('retry-err-auth');
    expect(retryBtn).toBeTruthy();
  });

  it('clicar retry em auth_resolved chama handleAuthRetry com msg.id', () => {
    const handleAuthRetry = vi.fn();
    mockDisplayItems = [
      makeMsgItem({
        id: 'auth-msg-42',
        role: 'assistant',
        content: 'token expired',
        msgExtra: { errorCategory: 'auth_resolved' },
      }),
    ];
    renderFresh({ ...defaultProps, handleAuthRetry });
    fireEvent.click(screen.getByTestId('retry-auth-msg-42'));
    expect(handleAuthRetry).toHaveBeenCalledWith('auth-msg-42');
  });

  it('getRetryAuthHandler retorna handler cacheado (mesma referência para mesmo id)', () => {
    // Renderizar 2x a mesma mensagem auth_resolved — o mock captura onRetry como botão.
    // Se o cache funciona, getRetryAuthHandler(id) retorna o mesmo handler object.
    // Podemos verificar indiretamente: 2 renders com mesmo id produzem handler funcional.
    const handleAuthRetry = vi.fn();
    mockDisplayItems = [
      makeMsgItem({
        id: 'cached-id',
        role: 'assistant',
        content: 'retry me',
        msgExtra: { errorCategory: 'auth_resolved' },
      }),
    ];
    const { rerender } = render(
      <NativeScrollChat key="cache-test" {...defaultProps} handleAuthRetry={handleAuthRetry} showTimestamps={false} />
    );
    // Click retry
    fireEvent.click(screen.getByTestId('retry-cached-id'));
    expect(handleAuthRetry).toHaveBeenCalledTimes(1);

    // Re-render (simula re-render do React) — handler deve ser reutilizado do cache
    handleAuthRetry.mockClear();
    rerender(
      <NativeScrollChat key="cache-test" {...defaultProps} handleAuthRetry={handleAuthRetry} showTimestamps={true} />
    );
    fireEvent.click(screen.getByTestId('retry-cached-id'));
    expect(handleAuthRetry).toHaveBeenCalledTimes(1);
    expect(handleAuthRetry).toHaveBeenCalledWith('cached-id');
  });

  it('mensagem com errorDetail recebe onRetry = handleRetryContinue', () => {
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-detail',
        role: 'assistant',
        content: 'something failed',
        msgExtra: { errorDetail: 'rate limit exceeded' },
      }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-err-detail');
    expect(bubble).toHaveAttribute('data-error-detail', 'rate limit exceeded');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'true');
  });

  it('clicar retry em mensagem com errorDetail chama sendMessage("continua de onde parou")', () => {
    mockStoreState.sendMessage.mockClear();
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-continue',
        role: 'assistant',
        content: 'incomplete response',
        msgExtra: { errorDetail: 'timeout' },
      }),
    ];
    renderFresh();
    fireEvent.click(screen.getByTestId('retry-err-continue'));
    expect(mockStoreState.sendMessage).toHaveBeenCalledWith(
      'continua de onde parou',
      undefined,
      { silent: true },
    );
  });

  it('mensagem com errorCategory genérico (não auth/not_configured) recebe handleRetryContinue', () => {
    mockStoreState.sendMessage.mockClear();
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-generic',
        role: 'assistant',
        content: 'generic error',
        msgExtra: { errorCategory: 'rate_limit', errorDetail: '' },
      }),
    ];
    renderFresh();
    // errorCategory is set but not auth/not_configured → should get handleRetryContinue
    // The condition: msg.errorDetail || (msg.errorCategory && !== "auth" && !== "not_configured")
    const bubble = screen.getByTestId('msg-err-generic');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'true');
  });

  it('mensagem com errorCategory="auth" NÃO recebe onRetry', () => {
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-auth-pending',
        role: 'assistant',
        content: 'needs auth',
        msgExtra: { errorCategory: 'auth' },
      }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-err-auth-pending');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'false');
    expect(screen.queryByTestId('retry-err-auth-pending')).toBeNull();
  });

  it('mensagem com errorCategory="not_configured" NÃO recebe onRetry', () => {
    mockDisplayItems = [
      makeMsgItem({
        id: 'err-not-cfg',
        role: 'assistant',
        content: 'not configured',
        msgExtra: { errorCategory: 'not_configured' },
      }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-err-not-cfg');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'false');
  });

  it('mensagem sem erro NÃO recebe onRetry', () => {
    mockDisplayItems = [
      makeMsgItem({ id: 'no-err', role: 'assistant', content: 'normal msg' }),
    ];
    renderFresh();
    const bubble = screen.getByTestId('msg-no-err');
    expect(bubble).toHaveAttribute('data-has-on-retry', 'false');
    expect(screen.queryByTestId('retry-no-err')).toBeNull();
  });
});
