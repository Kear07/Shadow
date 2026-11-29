/**
 * Testes de cobertura do MessageBubble — foco nas linhas NÃO cobertas:
 *
 * - AvatarLightbox: open/close, portal rendering, click fora, botão X
 * - AttachmentImage: previewUrl, data URL, file path sem Electron, loading state
 * - MessageBubble corpo: displayContent, hasTextContent, hasTools, hasThinking, hasError
 * - showAssistantBubble logic
 * - handleCopy, triggerReply, handleDoubleClick, handleTouchEnd
 * - handleDeleteClick, handleConfirmDelete, handleCancelDelete
 * - replyTo rendering
 * - attachments rendering (image + non-image)
 * - collapsible-wrapper data-open para showReasoning on/off
 * - InlineTodoSummary renderização
 * - answeredQuestions rendering
 * - pendingQuestion com onAnswerQuestion/onRejectQuestion
 * - timestamp rendering
 * - QuickActionButtons passthrough
 * - User bubble rendering
 * - showReasoning=false → CollapsedToolSummary
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

// ── Mocks de dependências pesadas ──

// Controle dinâmico do settingsStore
let mockShowTimestamps = true;
let mockShowReasoning = true;

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      showTimestamps: mockShowTimestamps,
      showReasoning: mockShowReasoning,
    }),
}));

vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

vi.mock('../QuickActionButtons', () => ({
  QuickActionButtons: ({ quickActions }: { quickActions: unknown[] }) => (
    <div data-testid="quick-action-buttons" data-count={quickActions.length} />
  ),
}));

vi.mock('../ThinkingBlock', () => ({
  ThinkingBlock: ({ content, isDone }: { content: string; isDone: boolean }) => (
    <div data-testid="thinking-block" data-done={isDone}>{content}</div>
  ),
}));

vi.mock('../ToolDetails', () => ({
  ToolPills: ({ steps, isExpanded, onToggle }: { steps: unknown[]; isExpanded: boolean; onToggle: () => void }) => (
    <div data-testid="tool-pills" role="button" tabIndex={0} data-expanded={isExpanded} onClick={onToggle} onKeyDown={() => {}} data-count={steps.length} />
  ),
  ToolExpandedPanel: ({ steps }: { steps: unknown[] }) => (
    <div data-testid="tool-expanded" data-count={steps.length} />
  ),
  CollapsedToolSummary: ({ toolSteps, hasThinking, isExpanded, onToggle }: {
    toolSteps: unknown[];
    hasThinking: boolean;
    isExpanded: boolean;
    onToggle: () => void;
  }) => (
    <div
      data-testid="collapsed-summary"
      role="button" tabIndex={0}
      data-has-thinking={hasThinking}
      data-expanded={isExpanded}
      onClick={onToggle}
      onKeyDown={() => {}}
      data-count={toolSteps.length}
    />
  ),
  InlineTodoSummary: ({ toolSteps, isLastTodoMessage }: { toolSteps: unknown[]; isLastTodoMessage: boolean }) => (
    <div data-testid="inline-todo" data-last={isLastTodoMessage} />
  ),
  InlinePlanSummary: () => <div data-testid="inline-plan-summary" />,
  hasPlanStep: () => false,
}));

vi.mock('../CollapseContext', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    useCollapse: (_key: string | undefined, defaultValue = false) => {
      const [val, setVal] = React.useState(defaultValue);
      return [val, () => setVal((v: boolean) => !v), setVal];
    },
  };
});

vi.mock('../PluginSuggestionCard', () => ({
  PluginSuggestionCard: ({ data }: { data: { pluginId: string } }) => (
    <div data-testid={`plugin-card-${data.pluginId}`} />
  ),
}));

vi.mock('../SkillSuggestionCard', () => ({
  SkillSuggestionCard: ({ data }: { data: { skillId: string } }) => (
    <div data-testid={`skill-card-${data.skillId}`} />
  ),
}));

vi.mock('../MessageMetadata', () => ({
  MessageMetadata: ({ messageId }: { messageId: string }) => (
    <div data-testid="message-metadata" data-message-id={messageId} />
  ),
}));

vi.mock('../ChatErrorBoundary', () => ({
  ChatErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../AuthErrorBanner', () => ({
  AuthErrorBanner: ({ variant, onRetry }: { variant: string; onRetry?: () => void }) => (
    <div data-testid="auth-error-banner" role="button" tabIndex={0} data-variant={variant} onClick={onRetry} onKeyDown={() => {}} />
  ),
}));

vi.mock('../QuestionChoice', () => ({
  QuestionChoice: ({ question, answered, selectedAnswers, onSubmit }: {
    question: string;
    answered: boolean;
    selectedAnswers: string[];
    onSubmit: () => void;
  }) => (
    <div data-testid="question-choice" role="button" tabIndex={0} data-question={question} data-answered={answered} onClick={onSubmit} onKeyDown={() => {}}>
      {selectedAnswers.join(',')}
    </div>
  ),
}));

// NOTE: QuestionWizard + WidgetReveal mocks removed — questions moved to ChatInput composer area.

vi.mock('../FloatingActions', () => ({
  FloatingActions: ({
    confirmingDelete,
    copied,
    onCopy,
    onReply,
    onRegenerate,
    onDelete,
    onConfirmDelete,
    onCancelDelete,
  }: {
    confirmingDelete: boolean;
    copied: boolean;
    onCopy: () => void;
    onReply?: () => void;
    onRegenerate?: () => void;
    onDelete?: () => void;
    onConfirmDelete: () => void;
    onCancelDelete: () => void;
  }) => (
    <div
      data-testid="floating-actions"
      data-confirming={confirmingDelete}
      data-copied={copied}
      data-has-reply={!!onReply}
      data-has-regenerate={!!onRegenerate}
      data-has-delete={!!onDelete}
    >
      <button data-testid="fa-copy" onClick={onCopy} />
      {onReply && <button data-testid="fa-reply" onClick={onReply} />}
      {onRegenerate && <button data-testid="fa-regenerate" onClick={onRegenerate} />}
      {onDelete && <button data-testid="fa-delete" onClick={onDelete} />}
      <button data-testid="fa-confirm-delete" onClick={onConfirmDelete} />
      <button data-testid="fa-cancel-delete" onClick={onCancelDelete} />
    </div>
  ),
}));

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: vi.fn(),
}));

// Feature-flag store — default OFF
const mockIsInvokeEnabled = false;
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean }) => unknown) =>
    selector({ isEnabled: () => mockIsInvokeEnabled }),
}));

import { MessageBubble, AvatarLightbox } from '../MessageBubble';
import type { ToolStep, FileAttachment, ReplyReference } from '@shadow/shared';

// ── Helpers ──

beforeEach(() => {
  mockShowTimestamps = true;
  mockShowReasoning = true;
});

afterEach(() => {
  cleanup();
});

function makeBashStep(overrides?: Partial<ToolStep>): ToolStep {
  return {
    id: 'step-bash-1',
    toolName: 'bash',
    status: 'completed',
    result: 'ok',
    args: { command: 'ls -la' },
    startedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeRunningStep(): ToolStep {
  return {
    id: 'step-running-1',
    toolName: 'read',
    status: 'running',
    args: { filePath: '/tmp/test.txt' },
    startedAt: new Date().toISOString(),
  };
}

function makeErrorStep(): ToolStep {
  return {
    id: 'step-error-1',
    toolName: 'bash',
    status: 'error',
    error: 'command not found',
    args: { command: 'foobar' },
    startedAt: new Date().toISOString(),
  };
}

// ══════════════════════════════════════════════════════════════════════
// AvatarLightbox
// ══════════════════════════════════════════════════════════════════════

describe('AvatarLightbox — open/close lightbox', () => {
  it('deve renderizar imagem com src e alt', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Wolf" />);
    const img = screen.getByAltText('Wolf');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', '/avatar.png');
  });

  it('deve abrir lightbox ao clicar na imagem', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Wolf" />);
    const img = screen.getByAltText('Wolf');
    fireEvent.click(img);
    // Deve ter um dialog
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Deve ter a imagem grande (2 imgs com mesmo alt)
    const imgs = screen.getAllByAltText('Wolf');
    expect(imgs.length).toBe(2);
  });

  it('deve fechar lightbox ao clicar no botão X (Fechar)', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Agent" />);
    fireEvent.click(screen.getByAltText('Agent'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Clicar no botão Fechar
    const closeBtn = screen.getByLabelText('Fechar');
    fireEvent.click(closeBtn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deve fechar lightbox ao clicar no backdrop (fora da imagem)', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Agent" />);
    fireEvent.click(screen.getByAltText('Agent'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();

    // Clicar no backdrop (fora da imagem)
    const backdrop = screen.getByRole('presentation');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('NÃO deve fechar lightbox ao clicar na imagem grande (dentro do dialog)', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Agent" />);
    fireEvent.click(screen.getByAltText('Agent'));
    const dialog = screen.getByRole('dialog');

    // Clicar na imagem grande dentro do dialog
    const imgs = screen.getAllByAltText('Agent');
    const bigImg = imgs[1]; // segunda imagem é a do portal
    fireEvent.click(bigImg);
    // Dialog deve continuar aberto
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('deve respeitar prop size customizada', () => {
    render(<AvatarLightbox src="/avatar.png" alt="Wolf" size="h-10 w-10" />);
    const img = screen.getByAltText('Wolf');
    expect(img.className).toContain('h-10');
    expect(img.className).toContain('w-10');
  });
});

// ══════════════════════════════════════════════════════════════════════
// MessageBubble — corpo principal: branches de renderização
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — renderização básica', () => {
  it('deve renderizar ícone User para role=user', () => {
    render(<MessageBubble role="user" content="oi" />);
    expect(screen.getByTestId('icon-user')).toBeInTheDocument();
  });

  it('deve renderizar ícone Bot para role=assistant sem agentAvatar', () => {
    render(<MessageBubble role="assistant" content="oi" />);
    expect(screen.getByTestId('icon-bot')).toBeInTheDocument();
  });

  it('deve renderizar AvatarLightbox quando agentAvatar fornecido', () => {
    render(<MessageBubble role="assistant" content="oi" agentAvatar="/agent.png" />);
    // O AvatarLightbox renderiza uma imagem com alt="Agent"
    expect(screen.getByAltText('Agent')).toBeInTheDocument();
  });

  it('deve ocultar avatar quando hideAvatar=true', () => {
    render(<MessageBubble role="user" content="oi" hideAvatar />);
    expect(screen.queryByTestId('icon-user')).not.toBeInTheDocument();
  });

  it('deve renderizar conteúdo de texto na bolha assistant', () => {
    render(<MessageBubble role="assistant" content="Resposta completa" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent('Resposta completa');
  });

  it('deve renderizar conteúdo de texto na bolha user', () => {
    render(<MessageBubble role="user" content="Minha pergunta" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent('Minha pergunta');
  });

  it('NÃO deve renderizar bolha assistant quando content vazio e sem tools/thinking/error', () => {
    const { container } = render(<MessageBubble role="assistant" content="" />);
    // Não deve ter a div bubble (bolha)
    expect(container.querySelector('.bubble')).toBeFalsy();
  });

  it('NÃO deve renderizar bolha user quando content vazio', () => {
    const { container } = render(<MessageBubble role="user" content="" />);
    expect(container.querySelector('.bubble-user')).toBeFalsy();
  });

  it('deve renderizar bolha assistant quando content vazio mas tem errorDetail', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="" errorDetail="connection refused" />,
    );
    expect(container.querySelector('.bubble')).toBeTruthy();
  });

  it('deve renderizar bolha assistant quando content vazio mas tem errorCategory não-auth_resolved', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="" errorCategory="model_error" errorDetail="fail" />,
    );
    expect(container.querySelector('.bubble')).toBeTruthy();
  });

  it('NÃO deve considerar auth_resolved como hasError (precisa de conteúdo ou thinking/tools)', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="" errorCategory="auth_resolved" />,
    );
    // auth_resolved sozinho não gera hasError, então sem conteúdo/tools/thinking a bolha não renderiza
    expect(container.querySelector('.bubble')).toBeFalsy();
  });
});

// ══════════════════════════════════════════════════════════════════════
// Timestamp rendering
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — timestamp', () => {
  it('deve exibir timestamp quando showTimestamps=true e timestamp fornecido', () => {
    mockShowTimestamps = true;
    const { container } = render(
      <MessageBubble role="assistant" content="oi" timestamp="2025-01-15T10:30:00Z" />,
    );
    // Timestamp now uses .bubble-time class (absolute inside bubble)
    const timestampEl = container.querySelector('.bubble-time');
    expect(timestampEl).toBeTruthy();
  });

  it('NÃO deve exibir timestamp quando showTimestamps=false', () => {
    mockShowTimestamps = false;
    const { container } = render(
      <MessageBubble role="assistant" content="oi" timestamp="2025-01-15T10:30:00Z" />,
    );
    const timestampEl = container.querySelector('.bubble-time');
    expect(timestampEl).toBeFalsy();
  });

  it('NÃO deve exibir timestamp quando timestamp ausente', () => {
    mockShowTimestamps = true;
    const { container } = render(<MessageBubble role="assistant" content="oi" />);
    const timestampEl = container.querySelector('.bubble-time');
    expect(timestampEl).toBeFalsy();
  });

  it('deve exibir MessageMetadata quando metadata fornecido (always rendered, visibility via showMetadata)', () => {
    mockShowTimestamps = true;
    render(
      <MessageBubble
        role="assistant"
        content="oi"
        messageId="msg-1"
        metadata={{ modelId: 'gpt-4o' }}
      />,
    );
    // MessageMetadata is always rendered below bubble when metadata exists;
    // its internal visibility is controlled by showMetadata setting
    expect(screen.getByTestId('message-metadata')).toBeTruthy();
  });

  it('deve renderizar MessageMetadata independente de showTimestamps (controlado por showMetadata)', () => {
    mockShowTimestamps = false;
    render(
      <MessageBubble
        role="assistant"
        content="oi"
        messageId="msg-1"
        metadata={{ modelId: 'gpt-4o' }}
      />,
    );
    // Metadata is rendered (but might be empty if showMetadata=false internally)
    expect(screen.getByTestId('message-metadata')).toBeTruthy();
  });

  it('NÃO deve exibir MessageMetadata (i) para role=user mesmo com metadata', () => {
    mockShowTimestamps = true;
    render(
      <MessageBubble
        role="user"
        content="oi"
        messageId="msg-2"
        metadata={{ modelId: 'gpt-4o' }}
      />,
    );
    expect(screen.queryByTestId('message-metadata')).toBeFalsy();
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleCopy — clipboard
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — handleCopy', () => {
  it('deve copiar conteúdo para clipboard ao clicar no botão copy do FloatingActions', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: writeTextMock },
    });

    render(<MessageBubble role="assistant" content="Texto copiável" />);
    const copyBtn = screen.getAllByTestId('fa-copy')[0];
    await act(async () => { fireEvent.click(copyBtn); });

    expect(writeTextMock).toHaveBeenCalledWith('Texto copiável');
    vi.unstubAllGlobals();
  });

  it('deve tratar silenciosamente erro de clipboard', async () => {
    const writeTextMock = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: writeTextMock },
    });

    render(<MessageBubble role="assistant" content="Texto" />);
    const copyBtn = screen.getAllByTestId('fa-copy')[0];

    // Não deve lançar erro
    await act(async () => { fireEvent.click(copyBtn); });
    expect(writeTextMock).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

// ══════════════════════════════════════════════════════════════════════
// triggerReply / handleDoubleClick / handleTouchEnd
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — reply/doubleClick/touchEnd', () => {
  it('deve chamar onReply via FloatingActions com ReplyReference correto', () => {
    const onReply = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="Texto de resposta longo que será truncado em 200 chars"
        messageId="msg-123"
        onReply={onReply}
      />,
    );
    const replyBtn = screen.getAllByTestId('fa-reply')[0];
    fireEvent.click(replyBtn);

    expect(onReply).toHaveBeenCalledWith({
      messageId: 'msg-123',
      content: expect.any(String),
      role: 'assistant',
    });
  });

  it('deve chamar onReply com messageId vazio se messageId não fornecido', () => {
    const onReply = vi.fn();
    render(
      <MessageBubble role="assistant" content="Texto" onReply={onReply} />,
    );
    const replyBtn = screen.getAllByTestId('fa-reply')[0];
    fireEvent.click(replyBtn);
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ messageId: '' }));
  });

  it('deve chamar triggerReply no doubleClick da bolha assistant', () => {
    const onReply = vi.fn();
    const { container } = render(
      <MessageBubble role="assistant" content="dblclick" messageId="m1" onReply={onReply} />,
    );
    const bubble = container.querySelector('.bubble');
    expect(bubble).toBeTruthy();
    fireEvent.doubleClick(bubble!);
    expect(onReply).toHaveBeenCalledTimes(1);
  });

  it('deve chamar triggerReply no doubleClick da bolha user', () => {
    const onReply = vi.fn();
    const { container } = render(
      <MessageBubble role="user" content="dblclick user" messageId="m2" onReply={onReply} />,
    );
    const bubble = container.querySelector('.bubble-user');
    expect(bubble).toBeTruthy();
    fireEvent.doubleClick(bubble!);
    expect(onReply).toHaveBeenCalledTimes(1);
  });

  it('deve chamar triggerReply no double-tap (touchEnd rápido)', () => {
    const onReply = vi.fn();
    const { container } = render(
      <MessageBubble role="assistant" content="touch" messageId="m3" onReply={onReply} />,
    );
    const bubble = container.querySelector('.bubble')!;

    // Simular double-tap com intervalo < 350ms
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValueOnce(now).mockReturnValueOnce(now + 100);
    fireEvent.touchEnd(bubble);
    fireEvent.touchEnd(bubble);
    expect(onReply).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('NÃO deve chamar triggerReply no single tap (touchEnd isolado)', () => {
    const onReply = vi.fn();
    const { container } = render(
      <MessageBubble role="assistant" content="touch" messageId="m3" onReply={onReply} />,
    );
    const bubble = container.querySelector('.bubble')!;
    fireEvent.touchEnd(bubble);
    expect(onReply).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════
// handleDeleteClick / handleConfirmDelete / handleCancelDelete
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — delete workflow', () => {
  it('deve acionar confirmingDelete ao clicar no botão delete', () => {
    const onDelete = vi.fn();
    render(
      <MessageBubble role="assistant" content="deletável" messageId="m1" onDelete={onDelete} />,
    );
    // Inicialmente confirmingDelete=false
    const fa = screen.getAllByTestId('floating-actions')[0];
    expect(fa.getAttribute('data-confirming')).toBe('false');

    // Clicar no botão delete
    const deleteBtn = screen.getAllByTestId('fa-delete')[0];
    fireEvent.click(deleteBtn);

    // Agora confirmingDelete deve ser true
    expect(screen.getAllByTestId('floating-actions')[0].getAttribute('data-confirming')).toBe('true');
  });

  it('deve chamar onDelete e fechar confirmação ao confirmar', () => {
    const onDelete = vi.fn();
    render(
      <MessageBubble role="assistant" content="deletável" messageId="m1" onDelete={onDelete} />,
    );
    // Acionar delete
    fireEvent.click(screen.getAllByTestId('fa-delete')[0]);
    // Confirmar
    fireEvent.click(screen.getAllByTestId('fa-confirm-delete')[0]);

    expect(onDelete).toHaveBeenCalledWith('m1');
    expect(screen.getAllByTestId('floating-actions')[0].getAttribute('data-confirming')).toBe('false');
  });

  it('deve cancelar confirmação sem chamar onDelete', () => {
    const onDelete = vi.fn();
    render(
      <MessageBubble role="assistant" content="deletável" messageId="m1" onDelete={onDelete} />,
    );
    fireEvent.click(screen.getAllByTestId('fa-delete')[0]);
    fireEvent.click(screen.getAllByTestId('fa-cancel-delete')[0]);

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('floating-actions')[0].getAttribute('data-confirming')).toBe('false');
  });

  it('NÃO deve chamar onDelete se messageId ausente', () => {
    const onDelete = vi.fn();
    render(
      <MessageBubble role="assistant" content="sem id" onDelete={onDelete} />,
    );
    // Sem messageId, o botão delete não é passado ao FloatingActions
    expect(screen.queryByTestId('fa-delete')).not.toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// replyTo rendering
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — replyTo reference', () => {
  it('deve renderizar referência de reply com role user como "Você"', () => {
    const replyTo: ReplyReference = {
      messageId: 'ref-1',
      content: 'Mensagem original do usuário',
      role: 'user',
    };
    render(<MessageBubble role="assistant" content="resposta" replyTo={replyTo} />);
    expect(screen.getByText('Você:')).toBeInTheDocument();
    expect(screen.getByText(/Mensagem original/)).toBeInTheDocument();
  });

  it('deve renderizar referência de reply com role assistant como "Shadow"', () => {
    const replyTo: ReplyReference = {
      messageId: 'ref-2',
      content: 'Mensagem original do assistente que é mais longa do que 80 chars e deve ser truncada na exibição da referência',
      role: 'assistant',
    };
    render(<MessageBubble role="user" content="reply" replyTo={replyTo} />);
    expect(screen.getByText('Shadow:')).toBeInTheDocument();
  });

  it('deve truncar conteúdo da referência em 80 chars', () => {
    const longContent = 'A'.repeat(150);
    const replyTo: ReplyReference = {
      messageId: 'ref-3',
      content: longContent,
      role: 'user',
    };
    render(<MessageBubble role="assistant" content="r" replyTo={replyTo} />);
    const truncated = screen.getByText(longContent.slice(0, 80));
    expect(truncated).toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// Attachments rendering
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — attachments', () => {
  it('deve renderizar chip de nome para anexos não-imagem', () => {
    const attachments: FileAttachment[] = [
      { id: 'att-1', name: 'documento.pdf', size: 1024, type: 'application/pdf' },
    ];
    render(<MessageBubble role="user" content="veja" attachments={attachments} />);
    expect(screen.getByText('documento.pdf')).toBeInTheDocument();
  });

  it('deve renderizar preview para anexos de imagem com previewUrl', () => {
    const attachments: FileAttachment[] = [
      { id: 'att-2', name: 'foto.png', size: 2048, type: 'image/png', previewUrl: 'blob:http://localhost/abc' },
    ];
    render(<MessageBubble role="user" content="foto" attachments={attachments} />);
    const img = screen.getByAltText('foto.png');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'blob:http://localhost/abc');
  });

  it('deve renderizar preview para imagem com content data URL', () => {
    const attachments: FileAttachment[] = [
      { id: 'att-3', name: 'data.png', size: 100, type: 'image/png', content: 'data:image/png;base64,abc123' },
    ];
    render(<MessageBubble role="user" content="data url" attachments={attachments} />);
    const img = screen.getByAltText('data.png');
    expect(img).toHaveAttribute('src', 'data:image/png;base64,abc123');
  });

  it('deve renderizar placeholder loading para imagem com file path (sem Electron)', () => {
    const attachments: FileAttachment[] = [
      { id: 'att-4', name: 'local.png', size: 100, type: 'image/png', content: '/Users/me/local.png' },
    ];
    const { container } = render(
      <MessageBubble role="user" content="local" attachments={attachments} />,
    );
    // Sem Electron API, setSrc(null) e setLoading(false) — nenhuma imagem renderizada
    // (não renderiza nada — AttachmentImage retorna null quando !src)
    expect(screen.queryByAltText('local.png')).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar seção de attachments quando lista vazia', () => {
    const { container } = render(
      <MessageBubble role="user" content="sem anexos" attachments={[]} />,
    );
    // Sem a div flex-wrap de attachments
    expect(container.querySelectorAll('.flex.flex-wrap.gap-2.mb-2').length).toBe(0);
  });

  it('deve renderizar múltiplos attachments (misto imagem e non-imagem)', () => {
    const attachments: FileAttachment[] = [
      { id: 'a1', name: 'screenshot.png', size: 500, type: 'image/png', previewUrl: 'blob:x' },
      { id: 'a2', name: 'report.csv', size: 300, type: 'text/csv' },
    ];
    render(<MessageBubble role="user" content="misto" attachments={attachments} />);
    expect(screen.getByAltText('screenshot.png')).toBeInTheDocument();
    expect(screen.getByText('report.csv')).toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// Tool steps: ToolPills vs CollapsedToolSummary (showReasoning toggle)
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — showReasoning toggle: ToolPills vs CollapsedToolSummary', () => {
  it('deve renderizar ToolPills quando showReasoning=true', () => {
    mockShowReasoning = true;
    render(
      <MessageBubble role="assistant" content="tools" toolSteps={[makeBashStep()]} />,
    );
    expect(screen.getByTestId('tool-pills')).toBeInTheDocument();
    expect(screen.queryByTestId('collapsed-summary')).not.toBeInTheDocument();
  });

  it('deve renderizar CollapsedToolSummary quando showReasoning=false', () => {
    mockShowReasoning = false;
    render(
      <MessageBubble role="assistant" content="tools" toolSteps={[makeBashStep()]} />,
    );
    expect(screen.getByTestId('collapsed-summary')).toBeInTheDocument();
    expect(screen.queryByTestId('tool-pills')).not.toBeInTheDocument();
  });

  it('deve passar hasThinking=true para CollapsedToolSummary quando thinkingContent presente', () => {
    mockShowReasoning = false;
    render(
      <MessageBubble
        role="assistant"
        content="tools+thinking"
        toolSteps={[makeBashStep()]}
        thinkingContent="pensando..."
      />,
    );
    const summary = screen.getByTestId('collapsed-summary');
    expect(summary.getAttribute('data-has-thinking')).toBe('true');
  });

  it('collapsible-wrapper data-open deve refletir toolsExpanded quando showReasoning=true', () => {
    mockShowReasoning = true;
    const { container } = render(
      <MessageBubble role="assistant" content="exp" toolSteps={[makeBashStep()]} />,
    );
    const wrapper = container.querySelector('.collapsible-wrapper');
    expect(wrapper?.getAttribute('data-open')).toBe('false');

    // Toggle via ToolPills mock onClick
    fireEvent.click(screen.getByTestId('tool-pills'));
    const wrapperAfter = container.querySelector('.collapsible-wrapper');
    expect(wrapperAfter?.getAttribute('data-open')).toBe('true');
  });

  it('collapsible-wrapper data-open deve refletir summaryExpanded quando showReasoning=false', () => {
    mockShowReasoning = false;
    const { container } = render(
      <MessageBubble role="assistant" content="exp" toolSteps={[makeBashStep()]} />,
    );
    const wrapper = container.querySelector('.collapsible-wrapper');
    expect(wrapper?.getAttribute('data-open')).toBe('false');

    // Toggle via CollapsedToolSummary mock onClick
    fireEvent.click(screen.getByTestId('collapsed-summary'));
    const wrapperAfter = container.querySelector('.collapsible-wrapper');
    expect(wrapperAfter?.getAttribute('data-open')).toBe('true');
  });
});

// ══════════════════════════════════════════════════════════════════════
// ThinkingBlock rendering
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — ThinkingBlock', () => {
  it('deve renderizar ThinkingBlock quando thinkingContent presente', () => {
    render(
      <MessageBubble role="assistant" content="resposta" thinkingContent="Estou pensando..." />,
    );
    expect(screen.getByTestId('thinking-block')).toBeInTheDocument();
    expect(screen.getByTestId('thinking-block')).toHaveTextContent('Estou pensando...');
  });

  it('deve passar isDone=true para ThinkingBlock', () => {
    render(
      <MessageBubble role="assistant" content="r" thinkingContent="done thinking" />,
    );
    expect(screen.getByTestId('thinking-block').getAttribute('data-done')).toBe('true');
  });

  it('NÃO deve renderizar ThinkingBlock quando thinkingContent ausente', () => {
    render(<MessageBubble role="assistant" content="sem thinking" />);
    expect(screen.queryByTestId('thinking-block')).not.toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// QuickActionButtons
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — QuickActionButtons', () => {
  it('deve renderizar QuickActionButtons quando fornecidos para assistant', () => {
    const quickActions = [
      { type: 'action', label: 'Ação 1' },
      { type: 'action', label: 'Ação 2' },
    ];
    render(
      <MessageBubble role="assistant" content="com ações" quickActions={quickActions} />,
    );
    const qab = screen.getByTestId('quick-action-buttons');
    expect(qab).toBeInTheDocument();
    expect(qab.getAttribute('data-count')).toBe('2');
  });

  it('NÃO deve renderizar QuickActionButtons para role=user', () => {
    const quickActions = [{ type: 'action', label: 'Ação' }];
    render(
      <MessageBubble role="user" content="user" quickActions={quickActions} />,
    );
    expect(screen.queryByTestId('quick-action-buttons')).not.toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// InlineTodoSummary
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — InlineTodoSummary', () => {
  it('deve renderizar InlineTodoSummary com isLastTodoMessage=true', () => {
    render(
      <MessageBubble
        role="assistant"
        content="todos"
        toolSteps={[makeBashStep()]}
        isLastTodoMessage={true}
      />,
    );
    const todo = screen.getByTestId('inline-todo');
    expect(todo).toBeInTheDocument();
    expect(todo.getAttribute('data-last')).toBe('true');
  });

  it('deve renderizar InlineTodoSummary com isLastTodoMessage=false por padrão', () => {
    render(
      <MessageBubble role="assistant" content="todos" toolSteps={[makeBashStep()]} />,
    );
    const todo = screen.getByTestId('inline-todo');
    expect(todo.getAttribute('data-last')).toBe('false');
  });
});

// ══════════════════════════════════════════════════════════════════════
// Answered Questions (derivadas de toolSteps)
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — answeredQuestions derivadas de toolSteps', () => {
  it('deve renderizar QuestionChoice para cada pergunta respondida via toolSteps', () => {
    const toolSteps: ToolStep[] = [
      {
        id: 'step-q1',
        toolName: 'question',
        status: 'completed',
        args: {
          question: 'Qual linguagem?',
          header: 'Lang',
          options: [{ label: 'TypeScript' }, { label: 'Go' }],
        },
        result: 'User answered: [["TypeScript"]]',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      },
      {
        id: 'step-q2',
        toolName: 'question',
        status: 'completed',
        args: {
          question: 'Qual framework?',
          header: 'FW',
          options: [{ label: 'React' }, { label: 'Next.js' }, { label: 'Vue' }],
          multiple: true,
        },
        result: 'User answered: [["React","Next.js"]]',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      },
    ];
    render(
      <MessageBubble
        role="assistant"
        content="perguntas respondidas"
        toolSteps={toolSteps}
      />,
    );
    const choices = screen.getAllByTestId('question-choice');
    expect(choices.length).toBe(2);
    expect(choices[0].getAttribute('data-question')).toBe('Qual linguagem?');
    expect(choices[0].getAttribute('data-answered')).toBe('true');
    expect(choices[0]).toHaveTextContent('TypeScript');
    expect(choices[1]).toHaveTextContent('React');
    expect(choices[1]).toHaveTextContent('Next.js');
  });

  it('NÃO deve renderizar answered questions para role=user', () => {
    const toolSteps: ToolStep[] = [
      {
        id: 'step-q3',
        toolName: 'question',
        status: 'completed',
        args: { question: 'Q?', header: 'H', options: [{ label: 'A' }] },
        result: 'User answered: [["A"]]',
        startedAt: new Date().toISOString(),
      },
    ];
    render(
      <MessageBubble role="user" content="eu" toolSteps={toolSteps} />,
    );
    expect(screen.queryByTestId('question-choice')).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar para questions rejeitadas', () => {
    const toolSteps: ToolStep[] = [
      {
        id: 'step-q4',
        toolName: 'question',
        status: 'completed',
        args: { question: 'Confirma?', header: 'Confirma' },
        result: '[Question rejected by user]',
        startedAt: new Date().toISOString(),
      },
    ];
    render(
      <MessageBubble role="assistant" content="test" toolSteps={toolSteps} />,
    );
    expect(screen.queryByTestId('question-choice')).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar para tool steps que não são question', () => {
    const toolSteps: ToolStep[] = [
      {
        id: 'step-bash',
        toolName: 'bash',
        status: 'completed',
        args: { command: 'ls' },
        result: 'file1.ts\nfile2.ts',
        startedAt: new Date().toISOString(),
      },
    ];
    render(
      <MessageBubble role="assistant" content="test" toolSteps={toolSteps} />,
    );
    expect(screen.queryByTestId('question-choice')).not.toBeInTheDocument();
  });
});

// NOTE: pendingQuestion callback tests removed — questions moved to ChatInput composer area.
// MessageBubble no longer receives pendingQuestion/onAnswerQuestion/onRejectQuestion props.

// ══════════════════════════════════════════════════════════════════════
// AuthErrorBanner variantes
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — AuthErrorBanner variantes', () => {
  it('deve renderizar AuthErrorBanner com variant="expired" para errorCategory="auth"', () => {
    render(<MessageBubble role="assistant" content="" errorCategory="auth" />);
    const banner = screen.getByTestId('auth-error-banner');
    expect(banner.getAttribute('data-variant')).toBe('expired');
  });

  it('deve renderizar AuthErrorBanner com variant="not_configured"', () => {
    render(<MessageBubble role="assistant" content="" errorCategory="not_configured" />);
    const banner = screen.getByTestId('auth-error-banner');
    expect(banner.getAttribute('data-variant')).toBe('not_configured');
  });

  it('deve renderizar AuthErrorBanner com variant="resolved" e onRetry para auth_resolved', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="parcial"
        errorCategory="auth_resolved"
        onRetry={onRetry}
      />,
    );
    const banner = screen.getByTestId('auth-error-banner');
    expect(banner.getAttribute('data-variant')).toBe('resolved');
    fireEvent.click(banner);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

// ══════════════════════════════════════════════════════════════════════
// ToolExpandedPanel rendering
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — ToolExpandedPanel', () => {
  it('deve renderizar ToolExpandedPanel dentro de collapsible-wrapper', () => {
    mockShowReasoning = true;
    render(
      <MessageBubble role="assistant" content="tools" toolSteps={[makeBashStep()]} />,
    );
    expect(screen.getByTestId('tool-expanded')).toBeInTheDocument();
  });

  it('deve passar steps para ToolExpandedPanel', () => {
    mockShowReasoning = true;
    const steps = [makeBashStep(), makeRunningStep()];
    render(
      <MessageBubble role="assistant" content="tools" toolSteps={steps} />,
    );
    expect(screen.getByTestId('tool-expanded').getAttribute('data-count')).toBe('2');
  });
});

// ══════════════════════════════════════════════════════════════════════
// displayContent — sanitizeStreamContent para assistant
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — displayContent (sanitizeStreamContent)', () => {
  it('deve usar conteúdo original para role=user (sem sanitize)', () => {
    render(<MessageBubble role="user" content="```actions\ndo stuff\n```" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent('```actions');
  });

  it('deve sanitizar conteúdo para role=assistant', () => {
    // O sanitizeStreamContent remove blocos de ação parciais
    // Conteúdo normal deve passar intacto
    render(<MessageBubble role="assistant" content="Resposta limpa sem blocos" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent('Resposta limpa sem blocos');
  });
});

// ══════════════════════════════════════════════════════════════════════
// streaming-section dividers (todos os cenários)
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — streaming-section dividers completo', () => {
  it('divider tools→response deve ser visible quando tools e textContent presentes', () => {
    const { container } = render(
      <MessageBubble
        role="assistant"
        content="resposta"
        toolSteps={[makeBashStep()]}
      />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Sections: [0]=thinking, [1]=divider think→tools, [2]=tools, [3]=divider tools→response, [4]=response
    // thinking=false, tools=true, content=true
    expect(sections[3]?.getAttribute('data-visible')).toBe('true');
  });

  it('divider tools→response deve ser false quando sem textContent', () => {
    const { container } = render(
      <MessageBubble
        role="assistant"
        content=""
        toolSteps={[makeBashStep()]}
        errorDetail="err"
      />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // tools→response divider: (hasThinking || hasTools) && hasTextContent
    // hasThinking=false, hasTools=true, hasTextContent=false → false
    expect(sections[3]?.getAttribute('data-visible')).toBe('false');
  });

  it('todos os dividers devem ser false quando só tem textContent', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="só texto" />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // [0]=thinking false, [1]=divider false, [2]=tools false, [3]=divider false, [4]=response true
    expect(sections[0]?.getAttribute('data-visible')).toBe('false');
    expect(sections[1]?.getAttribute('data-visible')).toBe('false');
    expect(sections[2]?.getAttribute('data-visible')).toBe('false');
    expect(sections[3]?.getAttribute('data-visible')).toBe('false');
    expect(sections[4]?.getAttribute('data-visible')).toBe('true');
  });

  it('thinking + tools + textContent: todos streaming-sections visible', () => {
    const { container } = render(
      <MessageBubble
        role="assistant"
        content="full message"
        thinkingContent="hmm..."
        toolSteps={[makeBashStep()]}
      />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // All 5 sections should be true
    expect(sections[0]?.getAttribute('data-visible')).toBe('true');  // thinking
    expect(sections[1]?.getAttribute('data-visible')).toBe('true');  // divider think→tools
    expect(sections[2]?.getAttribute('data-visible')).toBe('true');  // tools
    expect(sections[3]?.getAttribute('data-visible')).toBe('true');  // divider tools→response
    expect(sections[4]?.getAttribute('data-visible')).toBe('true');  // response
  });
});

// ══════════════════════════════════════════════════════════════════════
// Bookmarked (passthrough) — não tem UI direta, mas afeta memo
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — toolSteps com diversos status', () => {
  it('deve renderizar ToolPills para steps com status running', () => {
    mockShowReasoning = true;
    render(
      <MessageBubble role="assistant" content="running" toolSteps={[makeRunningStep()]} />,
    );
    expect(screen.getByTestId('tool-pills')).toBeInTheDocument();
  });

  it('deve renderizar ToolPills para steps com status error', () => {
    mockShowReasoning = true;
    render(
      <MessageBubble role="assistant" content="errored" toolSteps={[makeErrorStep()]} />,
    );
    expect(screen.getByTestId('tool-pills')).toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// AttachmentImage — cenário com content nulo (nenhum src válido)
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — AttachmentImage fallbacks', () => {
  it('NÃO deve renderizar imagem quando attachment não tem previewUrl nem content', () => {
    const attachments: FileAttachment[] = [
      { id: 'att-empty', name: 'ghost.png', size: 0, type: 'image/png' },
    ];
    render(<MessageBubble role="user" content="ghost" attachments={attachments} />);
    expect(screen.queryByAltText('ghost.png')).not.toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// Error banner generic (errorCategory genérica) — detalhes colapsáveis
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — error banner genérico completo', () => {
  it('deve ter texto "Clique para tentar continuar" quando onRetry fornecido', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="fail"
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByText(/Clique para tentar continuar/)).toBeInTheDocument();
  });

  it('deve ter texto simples "." quando onRetry ausente', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="fail"
      />,
    );
    const text = screen.getByText(/O Shadow encontrou um problema/);
    expect(text.textContent).not.toContain('Clique para tentar continuar');
  });
});

// ══════════════════════════════════════════════════════════════════════
// onRegenerate callback — execução do lambda
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — onRegenerate callback', () => {
  it('deve chamar onRegenerate com messageId ao clicar no botão regenerate do FloatingActions', () => {
    const onRegenerate = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="regenerar"
        messageId="regen-1"
        onRegenerate={onRegenerate}
      />,
    );
    const regenBtn = screen.getAllByTestId('fa-regenerate')[0];
    fireEvent.click(regenBtn);
    expect(onRegenerate).toHaveBeenCalledWith('regen-1');
  });
});

// ══════════════════════════════════════════════════════════════════════
// User bubble com FloatingActions
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — user bubble com FloatingActions', () => {
  it('deve renderizar FloatingActions dentro da bolha user com onReply', () => {
    render(
      <MessageBubble
        role="user"
        content="user msg"
        messageId="u1"
        onReply={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const fa = screen.getAllByTestId('floating-actions');
    expect(fa.length).toBeGreaterThanOrEqual(1);
    const userFA = fa.find(el => el.getAttribute('data-has-reply') === 'true');
    expect(userFA).toBeTruthy();
  });

  it('NÃO deve renderizar onRegenerate na bolha user (não é passado)', () => {
    render(
      <MessageBubble
        role="user"
        content="user msg"
        messageId="u1"
        onRegenerate={vi.fn()}
      />,
    );
    // User bubble existe mas onRegenerate não é passado (só aparece na assistant bubble)
    // O user bubble não tem a condição: isUser && hasTextContent renderiza FloatingActions sem onRegenerate
    const fa = screen.getAllByTestId('floating-actions');
    // A bolha user não tem onRegenerate na spec
    const withRegen = fa.filter(el => el.getAttribute('data-has-regenerate') === 'true');
    // Na bolha user, onRegenerate não é passado ao FloatingActions (a user bubble não inclui essa prop)
    expect(withRegen.length).toBe(0);
  });
});
