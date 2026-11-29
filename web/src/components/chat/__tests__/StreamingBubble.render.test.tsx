/**
 * Testes de renderização do StreamingBubble — bolha de mensagem em streaming.
 *
 * StreamingBubble é a unified bubble durante streaming:
 *   1. [Thinking] → ThinkingBlock
 *   2. [Tools] → ToolPills/CollapsedToolSummary + ToolExpandedPanel
 *   3. [Response] → StreamingText
 *
 * Mocks pesados: settingsStore, lucide-react, sub-componentes.
 * Paths dos vi.mock() são relativos ao arquivo de teste (__tests__/).
 *
 * Cenários cobertos:
 * - Bolha não aparece sem conteúdo visual
 * - ProcessingStrings mostra quando não tem nenhum indicador visual
 * - Avatar Bot padrão vs agentAvatar customizado
 * - ThinkingBlock renderiza quando thinkingContent presente
 * - ToolPills/CollapsedToolSummary renderiza quando toolSteps presente
 * - StreamingText renderiza quando content presente
 * - Dividers entre seções
 * - Plugin/skill suggestions renderizam abaixo da bolha
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// ── Mocks de dependências pesadas ──
// Paths relativos ao teste (__tests__/) — ../X aponta pra chat/X

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ showReasoning: true }),
}));

vi.mock('../StreamingText', () => ({
  StreamingText: ({ content }: { content: string }) => (
    <div data-testid="streaming-text">{content}</div>
  ),
}));

vi.mock('../ProcessingPill', () => ({
  ProcessingStrings: ({ className }: { className?: string }) => (
    <div data-testid="processing-strings" className={className} />
  ),
}));

vi.mock('../ThinkingBlock', () => ({
  ThinkingBlock: ({ content, isStreaming }: { content: string; isStreaming: boolean }) => (
    <div data-testid="thinking-block" data-streaming={isStreaming}>{content}</div>
  ),
}));

vi.mock('../ToolDetails', () => ({
  ToolPills: ({ steps }: { steps: unknown[] }) => (
    <div data-testid="tool-pills">{steps.length} tools</div>
  ),
  ToolExpandedPanel: () => <div data-testid="tool-expanded" />,
  CollapsedToolSummary: ({ toolSteps }: { toolSteps: unknown[] }) => (
    <div data-testid="collapsed-tool-summary">{toolSteps.length} tools</div>
  ),
  InlineTodoSummary: () => <div data-testid="inline-todo" />,
  InlinePlanSummary: () => <div data-testid="inline-plan-summary" />,
  hasPlanStep: () => false,
}));

vi.mock('../CollapseContext', () => ({
  useCollapse: () => [false, vi.fn(), vi.fn()],
}));

vi.mock('../PluginSuggestionCard', () => ({
  PluginSuggestionCard: ({ data }: { data: { pluginId: string } }) => (
    <div data-testid="plugin-card">{data.pluginId}</div>
  ),
}));

vi.mock('../SkillSuggestionCard', () => ({
  SkillSuggestionCard: ({ data }: { data: { skillId: string } }) => (
    <div data-testid="skill-card">{data.skillId}</div>
  ),
}));

vi.mock('../ChatErrorBoundary', () => ({
  ChatErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../MessageBubble', () => ({
  AvatarLightbox: ({ alt }: { alt: string }) => <img data-testid="avatar-lightbox" alt={alt} />,
}));

// Feature-flag store — default OFF
const mockIsInvokeEnabled = false;
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean }) => unknown) =>
    selector({ isEnabled: () => mockIsInvokeEnabled }),
}));

// Mock useSuggestions — retorno padrão vazio, sobreescrito por teste
const mockUseSuggestions = vi.fn().mockReturnValue({
  pluginSuggestions: [],
  skillSuggestions: [],
});
vi.mock('../useSuggestions', () => ({
  useSuggestions: (...args: unknown[]) => mockUseSuggestions(...args),
}));

import { StreamingBubble } from '../StreamingBubble';
import type { ToolStep } from '@shadow/shared';

function makeToolStep(toolName: string): ToolStep {
  return {
    id: `step-${toolName}`,
    toolName,
    status: 'completed',
    args: {},
    startedAt: new Date().toISOString(),
  } as ToolStep;
}

describe('StreamingBubble — renderização', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockUseSuggestions.mockReturnValue({ pluginSuggestions: [], skillSuggestions: [] });
  });

  // ── Sem conteúdo visual ──

  it('deve mostrar ProcessingStrings quando não tem conteúdo nenhum', () => {
    render(<StreamingBubble content="" />);
    expect(screen.getByTestId('processing-strings')).toBeInTheDocument();
  });

  it('NÃO deve renderizar a bolha (liquid-glass) quando não tem conteúdo', () => {
    const { container } = render(<StreamingBubble content="" />);
    expect(container.querySelector('.bubble')).toBeFalsy();
  });

  // ── Avatar ──

  it('deve renderizar ícone Bot quando agentAvatar não fornecido', () => {
    render(<StreamingBubble content="" />);
    expect(screen.getByTestId('icon-bot')).toBeInTheDocument();
  });

  it('deve renderizar avatar img quando agentAvatar fornecido', () => {
    render(<StreamingBubble content="" agentAvatar="/avatar.png" />);
    const img = screen.getByAltText('Agent');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', '/avatar.png');
    expect(screen.queryByTestId('icon-bot')).not.toBeInTheDocument();
  });

  // ── Thinking block ──

  it('deve renderizar ThinkingBlock quando thinkingContent presente', () => {
    render(<StreamingBubble content="" thinkingContent="pensando..." />);
    expect(screen.getByTestId('thinking-block')).toBeInTheDocument();
    expect(screen.getByTestId('thinking-block')).toHaveTextContent('pensando...');
  });

  it('ThinkingBlock deve ter isStreaming=true quando sem content', () => {
    render(<StreamingBubble content="" thinkingContent="pensando..." />);
    expect(screen.getByTestId('thinking-block')).toHaveAttribute('data-streaming', 'true');
  });

  it('ThinkingBlock deve ter isStreaming=false quando content presente', () => {
    render(<StreamingBubble content="resposta" thinkingContent="pensando..." />);
    expect(screen.getByTestId('thinking-block')).toHaveAttribute('data-streaming', 'false');
  });

  // ── Tool steps ──

  it('deve renderizar ToolPills quando toolSteps presente e showReasoning=true', () => {
    const steps = [makeToolStep('bash'), makeToolStep('read')];
    render(<StreamingBubble content="" toolSteps={steps} />);
    expect(screen.getByTestId('tool-pills')).toBeInTheDocument();
    expect(screen.getByTestId('tool-pills')).toHaveTextContent('2 tools');
  });

  it('deve renderizar InlineTodoSummary quando toolSteps presente', () => {
    const steps = [makeToolStep('bash')];
    render(<StreamingBubble content="" toolSteps={steps} />);
    expect(screen.getByTestId('inline-todo')).toBeInTheDocument();
  });

  // ── Response (StreamingText) ──

  it('deve renderizar StreamingText quando content presente', () => {
    render(<StreamingBubble content="Hello world" />);
    expect(screen.getByTestId('streaming-text')).toHaveTextContent('Hello world');
  });

  it('NÃO deve renderizar StreamingText quando content vazio', () => {
    render(<StreamingBubble content="" thinkingContent="pensando..." />);
    expect(screen.queryByTestId('streaming-text')).not.toBeInTheDocument();
  });

  // ── ProcessingStrings (indicador "pensando" inline) ──
  // ProcessingStrings is unmounted when not needed (saves compositor layers).

  it('NÃO deve mostrar ProcessingStrings quando tem thinking', () => {
    render(<StreamingBubble content="" thinkingContent="pensando..." />);
    expect(screen.queryByTestId('processing-strings')).not.toBeInTheDocument();
  });

  it('NÃO deve mostrar ProcessingStrings quando tem tools', () => {
    render(<StreamingBubble content="" toolSteps={[makeToolStep('bash')]} />);
    expect(screen.queryByTestId('processing-strings')).not.toBeInTheDocument();
  });

  it('NÃO deve mostrar ProcessingStrings quando tem content', () => {
    render(<StreamingBubble content="resposta" />);
    expect(screen.queryByTestId('processing-strings')).not.toBeInTheDocument();
  });

  // ── Dividers ──

  it('deve renderizar divider entre thinking e tools', () => {
    const { container } = render(
      <StreamingBubble content="" thinkingContent="pensando..." toolSteps={[makeToolStep('bash')]} />,
    );
    const dividers = container.querySelectorAll('[class*="bg-border"], [class*="border-t"]');
    expect(dividers.length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar divider entre tools e response', () => {
    const { container } = render(
      <StreamingBubble content="resposta" toolSteps={[makeToolStep('bash')]} />,
    );
    const dividers = container.querySelectorAll('[class*="bg-border"], [class*="border-t"]');
    expect(dividers.length).toBeGreaterThanOrEqual(1);
  });

  // ── Plugin/Skill suggestion cards ──

  it('deve renderizar plugin suggestion cards quando presentes', () => {
    mockUseSuggestions.mockReturnValue({
      pluginSuggestions: [{ pluginId: 'test-plugin', downloadUrl: 'https://x.com/p.zip' }],
      skillSuggestions: [],
    });
    render(<StreamingBubble content="ok" />);
    expect(screen.getByTestId('plugin-card')).toHaveTextContent('test-plugin');
  });

  it('deve renderizar skill suggestion cards quando presentes', () => {
    mockUseSuggestions.mockReturnValue({
      pluginSuggestions: [],
      skillSuggestions: [{ skillId: 'test-skill', downloadUrl: 'https://x.com/s.zip' }],
    });
    render(<StreamingBubble content="ok" />);
    expect(screen.getByTestId('skill-card')).toHaveTextContent('test-skill');
  });

  it('NÃO deve renderizar cards quando não tem sugestões', () => {
    render(<StreamingBubble content="ok" />);
    expect(screen.queryByTestId('plugin-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('skill-card')).not.toBeInTheDocument();
  });

  // ── Bolha visível ──

  it('deve renderizar a bolha quando tem qualquer conteúdo visual', () => {
    const { container } = render(<StreamingBubble content="algo" />);
    expect(container.querySelector('.bubble')).toBeTruthy();
  });

  // ── Ping animation no avatar ──

  it('deve renderizar ChatAvatar no streaming (sem ring animation)', () => {
    const { container } = render(<StreamingBubble content="" />);
    // ChatAvatar renders a rounded-full div with Bot icon
    const avatar = container.querySelector('.rounded-full');
    expect(avatar).toBeTruthy();
  });

  // ── Sender name (tooltip) ──

  it('deve renderizar senderName como tooltip no avatar quando fornecido', async () => {
    render(<StreamingBubble content="" senderName="Staff Engineer" />);
    // Tooltip wraps avatar in a div.relative.inline-flex
    const tooltipWrapper = screen.getByTestId('streaming-bubble').querySelector('.relative.inline-flex');
    expect(tooltipWrapper).toBeTruthy();
    // Hovering triggers tooltip
    fireEvent.mouseEnter(tooltipWrapper!);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Staff Engineer');
    }, { timeout: 1000 });
  });

  it('NÃO deve renderizar tooltip quando senderName não fornecido', () => {
    render(<StreamingBubble content="" />);
    const tooltipWrapper = screen.getByTestId('streaming-bubble').querySelector('.relative.inline-flex');
    expect(tooltipWrapper).toBeFalsy();
  });
});
