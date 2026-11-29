/**
 * Testes de renderização do MessageBubble — foco no error banner com retry.
 *
 * O MessageBubble tem MUITAS dependências (MarkdownLazy, Zustand stores,
 * lucide-react, sub-components). Mockamos tudo que não é essencial pra testar
 * o error banner: errorDetail, errorCategory, onRetry, collapsible detail.
 *
 * Cenários cobertos:
 * - Error banner com errorDetail (texto + <pre>)
 * - Error banner com botão "Tentar novamente" (onRetry)
 * - Details colapsável "Detalhes do erro"
 * - NÃO renderiza error banner pra errorCategory "auth" / "auth_resolved"
 * - NÃO renderiza error banner pra mensagens de usuário
 * - formatErrorDetail formata JSON dentro do errorDetail
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// ── Mocks de dependências pesadas ──

// Zustand settingsStore — retorna defaults simples
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      showTimestamps: false,
      showReasoning: false,
    }),
}));

// MarkdownLazy — renderiza texto puro pra simplificar
vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

// Sub-componentes — stubs que não interferem nos testes
vi.mock('../QuickActionButtons', () => ({
  QuickActionButtons: () => null,
}));

vi.mock('../ThinkingBlock', () => ({
  ThinkingBlock: () => <div data-testid="thinking-block" />,
}));

vi.mock('../ToolDetails', () => ({
  ToolPills: () => null,
  ToolExpandedPanel: () => null,
  CollapsedToolSummary: () => null,
  InlineTodoSummary: () => null,
  InlinePlanSummary: () => null,
  hasPlanStep: () => false,
}));

vi.mock('../CollapseContext', () => ({
  useCollapse: () => [false, vi.fn(), vi.fn()],
}));

vi.mock('../MessageMetadata', () => ({
  MessageMetadata: () => null,
}));

vi.mock('../PluginSuggestionCard', () => ({
  PluginSuggestionCard: () => null,
}));

vi.mock('../SkillSuggestionCard', () => ({
  SkillSuggestionCard: () => null,
}));

vi.mock('../ChatErrorBoundary', () => ({
  ChatErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../AuthErrorBanner', () => ({
  AuthErrorBanner: ({ variant }: { variant: string }) => (
    <div data-testid="auth-error-banner">{variant}</div>
  ),
}));

vi.mock('../QuestionChoice', () => ({
  QuestionChoice: () => null,
}));

vi.mock('../QuestionWizard', () => ({
  QuestionWizard: () => null,
}));

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: () => {},
}));

// lucide-react — real icons + SVG stubs for specific data-testid assertions
// Feature-flag store — default OFF
const mockIsInvokeEnabled = false;
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean }) => unknown) =>
    selector({ isEnabled: () => mockIsInvokeEnabled }),
}));

// Importar DEPOIS dos mocks (vitest hoisting cuida disso, mas é boa prática)
import { MessageBubble } from '../MessageBubble';

describe('MessageBubble — error banner renderização', () => {
  // Limpar DOM entre cada teste (happy-dom não faz auto-cleanup confiável)
  afterEach(() => {
    cleanup();
  });

  // ── Renderiza o error banner genérico ──

  it('deve renderizar error banner quando errorDetail presente', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="llm error: connection refused"
      />,
    );
    expect(screen.getByText(/O Shadow encontrou um problema/)).toBeInTheDocument();
  });

  it('deve renderizar ícone AlertTriangle no error banner', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="timeout"
      />,
    );
    expect(screen.getByTestId('icon-alert-triangle')).toBeInTheDocument();
  });

  // ── Botão "Tentar novamente" ──

  it('deve renderizar botão "Tentar novamente" quando onRetry fornecido', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="algo deu errado"
        onRetry={onRetry}
      />,
    );
    const btn = screen.getByText('Tentar novamente');
    expect(btn).toBeInTheDocument();
  });

  it('deve chamar onRetry ao clicar no botão "Tentar novamente"', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="model overloaded"
        onRetry={onRetry}
      />,
    );
    const btn = screen.getByText('Tentar novamente');
    fireEvent.click(btn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('NÃO deve renderizar botão "Tentar novamente" sem onRetry', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="erro qualquer"
      />,
    );
    expect(screen.queryByText('Tentar novamente')).not.toBeInTheDocument();
  });

  // ── Details colapsável ──

  it('deve ter <details> com summary "Detalhes do erro"', () => {
    const { container } = render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail={'payload: {"error":{"message":"rate limit"}}'}
      />,
    );
    const summary = container.querySelector('summary');
    expect(summary).toBeTruthy();
    expect(summary?.textContent).toContain('Detalhes do erro');
  });

  it('deve exibir errorDetail dentro de <pre> formatado', () => {
    const detail = 'llm error: {"error":{"message":"rate limit exceeded","type":"rate_limit","code":"429"}}';
    const { container } = render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail={detail}
      />,
    );
    const pre = container.querySelector('pre');
    expect(pre).toBeTruthy();
    // formatErrorDetail extrai o JSON — deve conter a mensagem legível
    expect(pre?.textContent).toContain('rate limit exceeded');
  });

  it('NÃO deve renderizar <details> quando errorDetail está ausente', () => {
    const onRetry = vi.fn();
    const { container } = render(
      <MessageBubble
        role="assistant"
        content=""
        onRetry={onRetry}
      />,
    );
    expect(container.querySelector('details')).toBeFalsy();
  });

  // ── Guards: NÃO mostra error banner genérico pra auth ──

  it('NÃO deve renderizar error banner genérico para errorCategory "auth"', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorCategory="auth"
        errorDetail="token expired"
      />,
    );
    // Deve renderizar AuthErrorBanner em vez do genérico
    expect(screen.getByTestId('auth-error-banner')).toBeInTheDocument();
    expect(screen.queryByText(/O Shadow encontrou um problema/)).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar error banner genérico para errorCategory "auth_resolved"', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="resposta parcial antes do erro"
        errorCategory="auth_resolved"
        onRetry={onRetry}
      />,
    );
    // auth_resolved renderiza AuthErrorBanner (dentro da bolha, que precisa de conteúdo)
    expect(screen.getByTestId('auth-error-banner')).toBeInTheDocument();
    expect(screen.queryByText(/O Shadow encontrou um problema/)).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar error banner genérico para errorCategory "not_configured"', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorCategory="not_configured"
        errorDetail="no token"
      />,
    );
    expect(screen.getByTestId('auth-error-banner')).toBeInTheDocument();
    expect(screen.queryByText(/O Shadow encontrou um problema/)).not.toBeInTheDocument();
  });

  // ── Guard: mensagens de usuário NÃO mostram error banner ──

  it('NÃO deve renderizar error banner pra mensagens de role "user"', () => {
    render(
      <MessageBubble
        role="user"
        content="oi"
        errorDetail="erro impossível"
        onRetry={vi.fn()}
      />,
    );
    expect(screen.queryByText(/O Shadow encontrou um problema/)).not.toBeInTheDocument();
  });

  // ── Error banner sem errorDetail (só onRetry) ──

  it('deve renderizar error banner com onRetry mesmo sem errorDetail', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorCategory="model_error"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText(/O Shadow encontrou um problema/)).toBeInTheDocument();
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });

  // ── Texto da mensagem + error banner coexistem ──

  it('deve renderizar conteúdo de texto E error banner quando ambos presentes', () => {
    render(
      <MessageBubble
        role="assistant"
        content="Parte da resposta antes do erro"
        errorDetail="connection reset"
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByTestId('markdown')).toHaveTextContent('Parte da resposta antes do erro');
    expect(screen.getByText(/O Shadow encontrou um problema/)).toBeInTheDocument();
  });

  // ── errorCategory genérica (não-auth) mostra banner ──

  it('deve renderizar error banner pra errorCategory genérica não-auth', () => {
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorCategory="model_error"
        errorDetail="overloaded"
      />,
    );
    expect(screen.getByText(/O Shadow encontrou um problema/)).toBeInTheDocument();
  });

  // ── Ícone RefreshCw no botão de retry ──

  it('botão "Tentar novamente" deve conter ícone RefreshCw', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content=""
        errorDetail="err"
        onRetry={onRetry}
      />,
    );
    const btn = screen.getByText('Tentar novamente').closest('button');
    expect(btn).toBeTruthy();
    expect(btn?.querySelector('[data-testid="icon-refresh-cw"]')).toBeTruthy();
  });
});
