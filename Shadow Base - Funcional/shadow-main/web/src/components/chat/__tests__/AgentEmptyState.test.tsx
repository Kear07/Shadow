/**
 * @vitest-environment happy-dom
 *
 * Testes do AgentEmptyState — tela de criação de agentes (Step 1).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mocks ──
const mockChatStore = vi.hoisted(() => ({
  setCreatingAgent: vi.fn(),
}));

const mockAgentStore = vi.hoisted(() => ({
  setPendingAgentDescription: vi.fn(),
  setPendingPreset: vi.fn(),
  setPendingGeneration: vi.fn(),
}));

const mockSettingsStore = vi.hoisted(() => ({
  selectedModel: 'claude-sonnet',
}));

const mockPresets = vi.hoisted(() => ({
  fetchAgentPresets: vi.fn(),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: typeof mockChatStore) => unknown) => selector(mockChatStore),
}));

vi.mock('@/store/agentStore', () => ({
  useAgentStore: (selector: (s: typeof mockAgentStore) => unknown) => selector(mockAgentStore),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: typeof mockSettingsStore) => unknown) => selector(mockSettingsStore),
}));

vi.mock('@/lib/agentPresets', () => mockPresets);

vi.mock('@/lib/agentAvatars', () => ({
  getAgentAvatar: (role: string) => `/avatars/${role}.png`,
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', () => ({
  IconButton: (props: Record<string, unknown>) => (
    <button data-testid={props['data-testid'] as string} onClick={props.onClick as () => void} disabled={props.disabled as boolean}>{props.children as React.ReactNode}</button>
  ),
  Button: (props: Record<string, unknown>) => (
    <button data-testid={props['data-testid'] as string} onClick={props.onClick as () => void} title={props.title as string}>{props.children as React.ReactNode}</button>
  ),
  Skeleton: (props: Record<string, unknown>) => <div data-testid="skeleton" className={props.className as string} />,
  SectionHeader: (props: Record<string, unknown>) => <div>{props.children as React.ReactNode}</div>,
  TextDivider: (props: Record<string, unknown>) => <div>{props.children as React.ReactNode}</div>,
}));

import { AgentEmptyState } from '../AgentEmptyState';

beforeEach(() => {
  vi.clearAllMocks();
  mockSettingsStore.selectedModel = 'claude-sonnet';
  mockPresets.fetchAgentPresets.mockResolvedValue([
    { role: 'Arquiteto de Software', name: 'Arch', summary: 'Arquiteto', behavior: '', avatar: 'arch.png' },
    { role: 'Product Manager', name: 'PM', summary: 'PM desc', behavior: '' },
  ]);
});

afterEach(cleanup);

describe('AgentEmptyState', () => {
  it('deve renderizar o título e textarea', async () => {
    await act(async () => { render(<AgentEmptyState />); });
    expect(screen.getByTestId('agent-empty-state')).toBeDefined();
    expect(screen.getByTestId('agent-ai-description')).toBeDefined();
  });

  it('deve renderizar presets após carregamento', async () => {
    await act(async () => { render(<AgentEmptyState />); });
    // Flush fetchAgentPresets promise
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    expect(screen.getByTestId('preset-Arquiteto de Software')).toBeDefined();
    expect(screen.getByTestId('preset-Product Manager')).toBeDefined();
  });

  it('deve mostrar skeletons enquanto presets carregam', async () => {
    mockPresets.fetchAgentPresets.mockReturnValue(new Promise(() => {})); // never resolves
    await act(async () => { render(<AgentEmptyState />); });

    expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);
  });

  it('deve submeter descrição e acionar stores ao clicar no submit', async () => {
    await act(async () => { render(<AgentEmptyState />); });

    const textarea = screen.getByTestId('agent-ai-description') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(textarea, { target: { value: 'agente Go expert' } });
    });

    const submitBtn = screen.getByTestId('agent-ai-submit');
    await act(async () => { fireEvent.click(submitBtn); });

    expect(mockAgentStore.setPendingPreset).toHaveBeenCalledWith(null);
    expect(mockAgentStore.setPendingAgentDescription).toHaveBeenCalledWith('agente Go expert');
    expect(mockAgentStore.setPendingGeneration).toHaveBeenCalledWith(true);
    expect(mockChatStore.setCreatingAgent).toHaveBeenCalledWith(true);
  });

  it('não deve submeter descrição vazia', async () => {
    await act(async () => { render(<AgentEmptyState />); });

    const submitBtn = screen.getByTestId('agent-ai-submit');
    await act(async () => { fireEvent.click(submitBtn); });

    expect(mockChatStore.setCreatingAgent).not.toHaveBeenCalled();
  });

  it('deve acionar preset ao clicar no card', async () => {
    await act(async () => { render(<AgentEmptyState />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    const presetBtn = screen.getByTestId('preset-Product Manager');
    await act(async () => { fireEvent.click(presetBtn); });

    expect(mockAgentStore.setPendingPreset).toHaveBeenCalledWith('Product Manager');
    expect(mockAgentStore.setPendingGeneration).toHaveBeenCalledWith(false);
    expect(mockChatStore.setCreatingAgent).toHaveBeenCalledWith(true);
  });

  it('deve submeter com Enter (sem Shift)', async () => {
    await act(async () => { render(<AgentEmptyState />); });

    const textarea = screen.getByTestId('agent-ai-description') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(textarea, { target: { value: 'test agent' } });
    });
    await act(async () => {
      fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
    });

    expect(mockChatStore.setCreatingAgent).toHaveBeenCalledWith(true);
  });

  it('deve desabilitar textarea quando não há modelo selecionado', async () => {
    mockSettingsStore.selectedModel = '';
    await act(async () => { render(<AgentEmptyState />); });

    const textarea = screen.getByTestId('agent-ai-description') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(true);
  });
});
