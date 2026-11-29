import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// --- Mocks ---

const mockState: Record<string, any> = {
  workingDirectory: undefined,
  gitBranch: undefined,
  contextUsage: undefined,
  lastSentModel: undefined,
};

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: any) => selector(mockState),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/lib/constants', () => ({
  getAvailableModels: () => [{ id: 'copilot/gpt-4o', label: 'GPT-4o' }],
}));

vi.mock('../../ModelSelector', () => ({
  getProviderMeta: () => ({
    icon: (props: any) => <span data-testid="provider-icon" {...props} />,
    label: 'Copilot',
    color: 'blue',
  }),
}));

vi.mock('../../ContextIndicator', () => ({
  ContextIndicator: () => <div data-testid="context-indicator" />,
}));

import { ContextBar } from '../ContextBar';

afterEach(cleanup);

describe('ContextBar', () => {
  beforeEach(() => {
    mockState.workingDirectory = undefined;
    mockState.gitBranch = undefined;
    mockState.contextUsage = undefined;
    mockState.lastSentModel = undefined;
  });

  it('deve retornar null quando não há dados (tudo undefined/0)', () => {
    const { container } = render(<ContextBar toolCallCount={0} />);
    expect(container.innerHTML).toBe('');
  });

  it('deve mostrar working directory (último segmento do path)', () => {
    mockState.workingDirectory = '/Users/lucas/Projects/my-app';
    render(<ContextBar toolCallCount={0} />);
    expect(screen.getByText('my-app')).toBeInTheDocument();
    expect(screen.getByTestId('icon-folder-open')).toBeInTheDocument();
  });

  it('deve mostrar git branch', () => {
    mockState.gitBranch = 'feat/new-feature';
    render(<ContextBar toolCallCount={0} />);
    expect(screen.getByText('feat/new-feature')).toBeInTheDocument();
    expect(screen.getByTestId('icon-git-branch')).toBeInTheDocument();
  });

  it('deve mostrar contagem de tools no singular ("1 tool")', () => {
    render(<ContextBar toolCallCount={1} />);
    expect(screen.getByText('1 tool')).toBeInTheDocument();
  });

  it('deve mostrar contagem de tools no plural ("3 tools")', () => {
    render(<ContextBar toolCallCount={3} />);
    expect(screen.getByText('3 tools')).toBeInTheDocument();
  });

  it('deve mostrar modelo da última mensagem', () => {
    mockState.lastSentModel = { providerID: 'copilot', modelID: 'gpt-4o', variant: 'off' };
    render(<ContextBar toolCallCount={0} />);
    expect(screen.getByText('GPT-4o')).toBeInTheDocument();
    expect(screen.getByText('Última mensagem:')).toBeInTheDocument();
    expect(screen.getByTestId('provider-icon')).toBeInTheDocument();
  });

  it('deve mostrar variant do modelo quando não é "off"', () => {
    mockState.lastSentModel = { providerID: 'copilot', modelID: 'gpt-4o', variant: 'high' };
    render(<ContextBar toolCallCount={0} />);
    expect(screen.getByText('• high')).toBeInTheDocument();
  });

  it('deve NÃO mostrar variant quando é "off"', () => {
    mockState.lastSentModel = { providerID: 'copilot', modelID: 'gpt-4o', variant: 'off' };
    render(<ContextBar toolCallCount={0} />);
    expect(screen.queryByText('• off')).not.toBeInTheDocument();
  });

  it('deve mostrar context usage percentage', () => {
    mockState.lastSentModel = { providerID: 'copilot', modelID: 'gpt-4o', variant: 'off' };
    mockState.contextUsage = { usage: 0.42, maxTokens: 128000 };
    render(<ContextBar toolCallCount={0} />);
    expect(screen.getByText('• 42%')).toBeInTheDocument();
  });
});
