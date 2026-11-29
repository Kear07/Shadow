/**
 * Testes do MessageBubble — foco no NOVO código:
 *
 * - useSuggestions hook: pluginSuggestions / skillSuggestions rendering
 * - FloatingActions component: passthrough de props (replace dos botões inline)
 * - WidgetReveal wrapping QuestionWizard (REMOVED — moved to ChatInput)
 * - streaming-section divs com data-visible
 * - Imports novos cobertos pela execução
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// ── Mocks ──

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      showTimestamps: false,
      showReasoning: true,
    }),
}));

vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

vi.mock('../QuickActionButtons', () => ({
  QuickActionButtons: () => null,
}));

vi.mock('../ThinkingBlock', () => ({
  ThinkingBlock: ({ content }: { content: string }) => <div data-testid="thinking-block">{content}</div>,
}));

vi.mock('../ToolDetails', () => ({
  ToolPills: () => <div data-testid="tool-pills" />,
  ToolExpandedPanel: () => <div data-testid="tool-expanded" />,
  CollapsedToolSummary: () => <div data-testid="collapsed-summary" />,
  InlineTodoSummary: () => <div data-testid="inline-todo" />,
  InlinePlanSummary: () => <div data-testid="inline-plan-summary" />,
  hasPlanStep: () => false,
}));

vi.mock('../CollapseContext', () => ({
  useCollapse: () => [false, vi.fn(), vi.fn()],
}));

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

// NOTE: QuestionWizard + WidgetReveal mocks removed — questions moved to ChatInput composer area.

// FloatingActions — stub que expõe props via data attributes
vi.mock('../FloatingActions', () => ({
  FloatingActions: ({
    confirmingDelete,
    copied,
    onReply,
    onRegenerate,
    onDelete,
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
    />
  ),
}));

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: () => {},
}));

// Feature-flag store — default OFF
const mockIsInvokeEnabled = false;
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean }) => unknown) =>
    selector({ isEnabled: () => mockIsInvokeEnabled }),
}));

import { MessageBubble } from '../MessageBubble';
import type { ToolStep } from '@shadow/shared';

afterEach(() => {
  cleanup();
});

// ── Helpers ──

function makeSuggestPluginStep(pluginId: string): ToolStep {
  return {
    id: `step-plugin-${pluginId}`,
    toolName: 'suggest_plugin',
    status: 'completed',
    result: JSON.stringify({
      pluginId,
      name: `Plugin ${pluginId}`,
      description: 'Desc',
      version: '1.0.0',
      downloadUrl: 'https://example.com/plugin.tar.gz',
      reason: 'Porque sim',
    }),
    args: {},
    startedAt: new Date().toISOString(),
  } as ToolStep;
}

function makeSuggestSkillStep(skillId: string): ToolStep {
  return {
    id: `step-skill-${skillId}`,
    toolName: 'suggest_skill',
    status: 'completed',
    result: JSON.stringify({
      skillId,
      name: `Skill ${skillId}`,
      description: 'Desc',
      version: '1.0.0',
      downloadUrl: 'https://example.com/skill.tar.gz',
      reason: 'Porque sim',
    }),
    args: {},
    startedAt: new Date().toISOString(),
  } as ToolStep;
}

function makeBashStep(): ToolStep {
  return {
    id: 'step-bash',
    toolName: 'bash',
    status: 'completed',
    result: 'ok',
    args: { command: 'ls -la' },
    startedAt: new Date().toISOString(),
  } as ToolStep;
}

// ══════════════════════════════════════════════════════════════════════
// useSuggestions — pluginSuggestions / skillSuggestions
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — useSuggestions (plugin/skill cards)', () => {
  it('deve renderizar PluginSuggestionCard quando toolSteps contém suggest_plugin completado', () => {
    render(
      <MessageBubble
        role="assistant"
        content="Achei um plugin pra você"
        toolSteps={[makeSuggestPluginStep('my-plugin')]}
      />,
    );
    expect(screen.getByTestId('plugin-card-my-plugin')).toBeInTheDocument();
  });

  it('deve renderizar múltiplos PluginSuggestionCards', () => {
    render(
      <MessageBubble
        role="assistant"
        content="Plugins sugeridos"
        toolSteps={[
          makeSuggestPluginStep('plugin-a'),
          makeSuggestPluginStep('plugin-b'),
        ]}
      />,
    );
    expect(screen.getByTestId('plugin-card-plugin-a')).toBeInTheDocument();
    expect(screen.getByTestId('plugin-card-plugin-b')).toBeInTheDocument();
  });

  it('deve renderizar SkillSuggestionCard quando toolSteps contém suggest_skill completado', () => {
    render(
      <MessageBubble
        role="assistant"
        content="Achei uma skill pra você"
        toolSteps={[makeSuggestSkillStep('my-skill')]}
      />,
    );
    expect(screen.getByTestId('skill-card-my-skill')).toBeInTheDocument();
  });

  it('deve renderizar múltiplos SkillSuggestionCards', () => {
    render(
      <MessageBubble
        role="assistant"
        content="Skills sugeridas"
        toolSteps={[
          makeSuggestSkillStep('skill-a'),
          makeSuggestSkillStep('skill-b'),
        ]}
      />,
    );
    expect(screen.getByTestId('skill-card-skill-a')).toBeInTheDocument();
    expect(screen.getByTestId('skill-card-skill-b')).toBeInTheDocument();
  });

  it('NÃO deve renderizar cards quando suggest_plugin está running (incompleto)', () => {
    const step = {
      id: 'step-pending',
      toolName: 'suggest_plugin',
      status: 'running',
      result: JSON.stringify({
        pluginId: 'pending-plugin',
        name: 'P',
        description: 'D',
        version: '1.0',
        downloadUrl: 'https://x.com/p.tar.gz',
        reason: 'R',
      }),
      args: {},
      startedAt: new Date().toISOString(),
    } as ToolStep;
    render(
      <MessageBubble role="assistant" content="pendente" toolSteps={[step]} />,
    );
    expect(screen.queryByTestId('plugin-card-pending-plugin')).not.toBeInTheDocument();
  });

  it('NÃO deve renderizar cards quando result é JSON inválido', () => {
    const step: ToolStep = {
      toolName: 'suggest_plugin',
      status: 'completed',
      result: 'not-json',
      args: {},
    } as ToolStep;
    render(
      <MessageBubble role="assistant" content="inválido" toolSteps={[step]} />,
    );
    // Nenhum card renderizado
    const cards = screen.queryAllByTestId(/^plugin-card-/);
    expect(cards).toHaveLength(0);
  });

  it('NÃO deve renderizar cards sem toolSteps', () => {
    render(<MessageBubble role="assistant" content="sem steps" />);
    const pluginCards = screen.queryAllByTestId(/^plugin-card-/);
    const skillCards = screen.queryAllByTestId(/^skill-card-/);
    expect(pluginCards).toHaveLength(0);
    expect(skillCards).toHaveLength(0);
  });
});

// ══════════════════════════════════════════════════════════════════════
// FloatingActions — passthrough de props
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — FloatingActions', () => {
  it('deve renderizar FloatingActions na bolha assistant', () => {
    render(<MessageBubble role="assistant" content="hello" />);
    const actions = screen.getAllByTestId('floating-actions');
    expect(actions.length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar FloatingActions na bolha user', () => {
    render(<MessageBubble role="user" content="hello" />);
    const actions = screen.getAllByTestId('floating-actions');
    expect(actions.length).toBeGreaterThanOrEqual(1);
  });

  it('deve passar onReply para FloatingActions quando prop onReply fornecida', () => {
    const onReply = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="teste"
        messageId="msg-1"
        onReply={onReply}
      />,
    );
    const actions = screen.getAllByTestId('floating-actions');
    // Pelo menos um FloatingActions deve ter data-has-reply=true
    const withReply = actions.filter((el) => el.getAttribute('data-has-reply') === 'true');
    expect(withReply.length).toBeGreaterThanOrEqual(1);
  });

  it('deve passar onRegenerate para FloatingActions quando prop fornecida com messageId', () => {
    const onRegenerate = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="teste"
        messageId="msg-1"
        onRegenerate={onRegenerate}
      />,
    );
    const actions = screen.getAllByTestId('floating-actions');
    const withRegen = actions.filter((el) => el.getAttribute('data-has-regenerate') === 'true');
    expect(withRegen.length).toBeGreaterThanOrEqual(1);
  });

  it('NÃO deve ter onRegenerate sem messageId', () => {
    const onRegenerate = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="teste"
        onRegenerate={onRegenerate}
      />,
    );
    const actions = screen.getAllByTestId('floating-actions');
    const withRegen = actions.filter((el) => el.getAttribute('data-has-regenerate') === 'true');
    expect(withRegen).toHaveLength(0);
  });

  it('deve passar onDelete para FloatingActions quando prop fornecida com messageId', () => {
    const onDelete = vi.fn();
    render(
      <MessageBubble
        role="assistant"
        content="teste"
        messageId="msg-1"
        onDelete={onDelete}
      />,
    );
    const actions = screen.getAllByTestId('floating-actions');
    const withDelete = actions.filter((el) => el.getAttribute('data-has-delete') === 'true');
    expect(withDelete.length).toBeGreaterThanOrEqual(1);
  });
});

// NOTE: WidgetReveal + QuestionWizard tests removed — questions moved to ChatInput composer area.
// MessageBubble no longer receives pendingQuestion/onAnswerQuestion/onRejectQuestion props.

// ══════════════════════════════════════════════════════════════════════
// streaming-section divs com data-visible
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — streaming-section data-visible', () => {
  it('deve ter streaming-section[data-visible=true] para thinking quando thinkingContent presente', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="resposta" thinkingContent="pensando..." />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Primeira section é thinking
    expect(sections[0]?.getAttribute('data-visible')).toBe('true');
  });

  it('deve ter streaming-section[data-visible=false] para thinking quando thinkingContent ausente', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="sem thinking" />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Primeira section é thinking — deve ser false
    expect(sections[0]?.getAttribute('data-visible')).toBe('false');
  });

  it('deve ter streaming-section[data-visible=true] para tools quando toolSteps presente', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="com tools" toolSteps={[makeBashStep()]} />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Third section é tools (index 2)
    expect(sections[2]?.getAttribute('data-visible')).toBe('true');
  });

  it('deve ter streaming-section[data-visible=true] para response quando hasTextContent', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="hello world" />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Last content section is response (index 3 with dividers or last)
    const lastSection = sections[sections.length - 1];
    expect(lastSection?.getAttribute('data-visible')).toBe('true');
  });

  it('deve ter divider streaming-section[data-visible=true] entre thinking e tools quando ambos presentes', () => {
    const { container } = render(
      <MessageBubble
        role="assistant"
        content="full"
        thinkingContent="thinking..."
        toolSteps={[makeBashStep()]}
      />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Section[0] = thinking (true)
    // Section[1] = divider thinking→tools (true when both present)
    // Section[2] = tools (true)
    expect(sections[0]?.getAttribute('data-visible')).toBe('true');
    expect(sections[1]?.getAttribute('data-visible')).toBe('true');
    expect(sections[2]?.getAttribute('data-visible')).toBe('true');
  });

  it('deve ter divider streaming-section[data-visible=false] quando thinking presente mas tools ausente', () => {
    const { container } = render(
      <MessageBubble role="assistant" content="only thinking" thinkingContent="..." />,
    );
    const sections = container.querySelectorAll('.streaming-section');
    // Section[1] = divider thinking→tools — false because no tools
    expect(sections[1]?.getAttribute('data-visible')).toBe('false');
  });
});

// ══════════════════════════════════════════════════════════════════════
// Tool steps com showReasoning=true (ToolPills) vs false (CollapsedToolSummary)
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — ToolPills vs CollapsedToolSummary (showReasoning)', () => {
  // O mock do settingsStore acima retorna showReasoning=true
  it('deve renderizar ToolPills quando showReasoning=true e tem tools', () => {
    render(
      <MessageBubble role="assistant" content="com tools" toolSteps={[makeBashStep()]} />,
    );
    expect(screen.getByTestId('tool-pills')).toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// MCP-prefixed tool names para suggest_plugin/skill
// ══════════════════════════════════════════════════════════════════════

describe('MessageBubble — normalizeToolName para suggestions', () => {
  it('deve reconhecer "mcp.suggest_plugin" com prefixo de servidor MCP', () => {
    const step: ToolStep = {
      toolName: 'plans.suggest_plugin',
      status: 'completed',
      result: JSON.stringify({
        pluginId: 'mcp-plugin',
        name: 'MCP Plugin',
        description: 'D',
        version: '1.0',
        downloadUrl: 'https://x.com/p.tar.gz',
        reason: 'R',
      }),
      args: {},
    } as ToolStep;
    render(
      <MessageBubble role="assistant" content="mcp prefixed" toolSteps={[step]} />,
    );
    expect(screen.getByTestId('plugin-card-mcp-plugin')).toBeInTheDocument();
  });

  it('deve reconhecer "server.suggest_skill" com prefixo de servidor MCP', () => {
    const step: ToolStep = {
      toolName: 'wolf.suggest_skill',
      status: 'completed',
      result: JSON.stringify({
        skillId: 'mcp-skill',
        name: 'MCP Skill',
        description: 'D',
        version: '1.0',
        downloadUrl: 'https://x.com/s.tar.gz',
        reason: 'R',
      }),
      args: {},
    } as ToolStep;
    render(
      <MessageBubble role="assistant" content="mcp skill" toolSteps={[step]} />,
    );
    expect(screen.getByTestId('skill-card-mcp-skill')).toBeInTheDocument();
  });
});
