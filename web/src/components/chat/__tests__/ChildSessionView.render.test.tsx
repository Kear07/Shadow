/**
 * Testes de renderização do ChildSessionView — view de sessão filha (sub-agent).
 *
 * ChildSessionView exibe:
 * - Loading spinner quando childViewLoading=true
 * - Empty state quando childViewMessages=[]
 * - Lista de MessageBubble quando há mensagens (filtrando system e streaming)
 * - Avatar customizado vs ícone Bot padrão
 *
 * Mocks: MessageBubble, lucide-react.
 *
 * Cenários cobertos:
 * - Loading state (spinner + texto "Carregando execução...")
 * - Empty state (ícone Bot, título, descrição)
 * - Empty state com agentAvatar customizado
 * - Renderiza MessageBubble pra cada mensagem filtrada
 * - Filtra mensagens system
 * - Filtra mensagens isStreaming=true
 * - Passa props corretas pro MessageBubble
 * - onDelete repassa viewingChildSessionId + messageId
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('../MessageBubble', () => ({
  MessageBubble: (props: Record<string, unknown>) => (
    <div
      data-testid={`msg-bubble-${props.messageId}`}
      data-role={props.role}
      data-content={props.content}
      data-avatar={props.agentAvatar ?? ''}
    >
      <button data-testid={`delete-${props.messageId}`} onClick={() => (props.onDelete as (id: string) => void)(props.messageId as string)}>
        delete
      </button>
    </div>
  ),
  AvatarLightbox: ({ alt }: { alt: string }) => <img data-testid="avatar-lightbox" alt={alt} />,
}));

import type { ChatMessage } from '@shadow/shared';
import { ChildSessionView } from '../chat-panel/ChildSessionView';

const baseProps = {
  viewingChildSessionId: 'child-1',
  childViewMessages: [] as ChatMessage[],
  childViewLoading: false,
  onDeleteMessage: vi.fn(),
};

function makeMsg(
  id: string,
  role: ChatMessage['role'] = 'assistant',
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    role,
    content: `content-${id}`,
    timestamp: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('ChildSessionView — renderização', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Loading ──

  it('deve mostrar spinner e texto quando childViewLoading=true', () => {
    render(<ChildSessionView {...baseProps} childViewLoading={true} />);
    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
    expect(screen.getByText('Carregando execução...')).toBeInTheDocument();
  });

  it('NÃO deve mostrar mensagens quando loading', () => {
    render(
      <ChildSessionView
        {...baseProps}
        childViewLoading={true}
        childViewMessages={[makeMsg('m1')]}
      />,
    );
    expect(screen.queryByTestId('msg-bubble-m1')).not.toBeInTheDocument();
  });

  // ── Empty state ──

  it('deve mostrar empty state quando sem mensagens e não loading', () => {
    render(<ChildSessionView {...baseProps} />);
    expect(screen.getByText('Sub-agent')).toBeInTheDocument();
    expect(screen.getByText(/Nenhuma mensagem ainda/)).toBeInTheDocument();
  });

  it('deve mostrar ícone Bot no empty state quando sem agentAvatar', () => {
    render(<ChildSessionView {...baseProps} />);
    expect(screen.getByTestId('icon-bot')).toBeInTheDocument();
  });

  it('deve mostrar AvatarLightbox no empty state quando agentAvatar fornecido', () => {
    render(<ChildSessionView {...baseProps} activeAgentAvatar="/agent.png" />);
    expect(screen.getByTestId('avatar-lightbox')).toBeInTheDocument();
    expect(screen.queryByTestId('icon-bot')).not.toBeInTheDocument();
  });

  // ── Mensagens ──

  it('deve renderizar MessageBubble pra cada mensagem', () => {
    const msgs = [makeMsg('m1'), makeMsg('m2', 'user')];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} />);
    expect(screen.getByTestId('msg-bubble-m1')).toBeInTheDocument();
    expect(screen.getByTestId('msg-bubble-m2')).toBeInTheDocument();
  });

  it('deve filtrar mensagens system', () => {
    const msgs = [makeMsg('m1', 'system'), makeMsg('m2', 'assistant')];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} />);
    expect(screen.queryByTestId('msg-bubble-m1')).not.toBeInTheDocument();
    expect(screen.getByTestId('msg-bubble-m2')).toBeInTheDocument();
  });

  it('deve filtrar mensagens isStreaming=true', () => {
    const msgs = [makeMsg('m1', 'assistant', { isStreaming: true }), makeMsg('m2')];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} />);
    expect(screen.queryByTestId('msg-bubble-m1')).not.toBeInTheDocument();
    expect(screen.getByTestId('msg-bubble-m2')).toBeInTheDocument();
  });

  it('deve passar role e content corretos pro MessageBubble', () => {
    const msgs = [makeMsg('m1', 'user', { content: 'pergunta' })];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} />);
    const bubble = screen.getByTestId('msg-bubble-m1');
    expect(bubble).toHaveAttribute('data-role', 'user');
    expect(bubble).toHaveAttribute('data-content', 'pergunta');
  });

  it('deve passar agentAvatar pro MessageBubble', () => {
    const msgs = [makeMsg('m1')];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} activeAgentAvatar="/agent.png" />);
    expect(screen.getByTestId('msg-bubble-m1')).toHaveAttribute('data-avatar', '/agent.png');
  });

  it('onDelete deve chamar onDeleteMessage com childSessionId e messageId', () => {
    const onDelete = vi.fn();
    const msgs = [makeMsg('m1')];
    render(<ChildSessionView {...baseProps} childViewMessages={msgs} onDeleteMessage={onDelete} />);
    screen.getByTestId('delete-m1').click();
    expect(onDelete).toHaveBeenCalledWith('child-1', 'm1');
  });
});
