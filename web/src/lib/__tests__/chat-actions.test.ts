import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { silenceConsole } from "@/__tests__/suppress-console";

// Mock the store modules BEFORE importing anything that uses them
vi.mock('@/store/mcpStore', () => ({
  useMCPStore: { getState: vi.fn() },
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: { getState: vi.fn() },
}));
vi.mock('@/store/soulStore', () => ({
  useSoulStore: { getState: vi.fn() },
}));
vi.mock('@/store/chatStore', () => ({
  useChatStore: { getState: vi.fn() },
}));
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: { getState: vi.fn(() => ({ isEnabled: () => true })) },
}));
vi.mock('@/lib/flag-keys', () => ({
  FLAGS: { PER_SESSION_CONFIG: { key: 'shadow_is_enable_per_session_config' } },
}));
vi.mock('@/lib/session-helpers', () => ({
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  getSessionContextUsage: vi.fn(() => null),
}));

// Now import — the module will use our mocks
import { processAndStripActions, hasEmbeddedActions } from '@/lib/chat-actions';

// ─── extractActions (tested via processAndStripActions) ──────────────────────

describe('hasEmbeddedActions', () => {
  it('returns true when text contains an action comment', () => {
    const text = 'Hello <!--shadow-action:{"type":"set_model","model":"x"}--> world';
    expect(hasEmbeddedActions(text)).toBe(true);
  });

  it('returns false for plain text', () => {
    expect(hasEmbeddedActions('Hello world')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(hasEmbeddedActions('')).toBe(false);
  });

  it('returns false for partial/malformed action tag', () => {
    expect(hasEmbeddedActions('<!--shadow-action:')).toBe(false);
    expect(hasEmbeddedActions('<!--shadow-action:{"type":"x"}')).toBe(false);
  });

  it('returns true with multiple actions', () => {
    const text = '<!--shadow-action:{"type":"a"}-->text<!--shadow-action:{"type":"b"}-->';
    expect(hasEmbeddedActions(text)).toBe(true);
  });
});

describe('processAndStripActions (extractActions + executeAction)', () => {
  beforeEach(() => {
    // Silencia logs de execução de actions
    silenceConsole('log');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns clean text unchanged when no actions', async () => {
    const result = await processAndStripActions('Hello world, no actions here.');
    expect(result).toBe('Hello world, no actions here.');
  });

  it('strips single action and returns clean text', async () => {
    // We mock set_model execution
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setSelectedModel: vi.fn(),
    });

    const input = 'Before <!--shadow-action:{"type":"set_model","model":"gpt-4"}--> After';
    const result = await processAndStripActions(input);
    expect(result).toBe('Before  After');
  });

  it('strips multiple actions', async () => {
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setSelectedModel: vi.fn(),
      setTheme: vi.fn(),
    });

    const input = [
      '<!--shadow-action:{"type":"set_model","model":"gpt-4"}-->',
      'Middle text',
      '<!--shadow-action:{"type":"set_theme","theme":"dark"}-->',
    ].join('\n');

    const result = await processAndStripActions(input);
    expect(result).toContain('Middle text');
    expect(result).not.toContain('shadow-action');
  });

  it('handles malformed JSON gracefully (logs warning, strips tag)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const input = 'Text <!--shadow-action:NOT VALID JSON--> more';
    const result = await processAndStripActions(input);
    expect(result).toBe('Text  more');
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('handles action with missing type field', async () => {
    // JSON is valid but no .type — should not be pushed to actions
    const input = 'A <!--shadow-action:{"key":"val"}--> B';
    const result = await processAndStripActions(input);
    expect(result).toBe('A  B');
  });

  it('collapses excessive newlines after stripping', async () => {
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setSelectedModel: vi.fn(),
    });

    const input = 'Before\n\n\n<!--shadow-action:{"type":"set_model","model":"x"}-->\n\n\nAfter';
    const result = await processAndStripActions(input);
    // Triple+ newlines should collapse to double
    expect(result).not.toMatch(/\n{3,}/);
  });

  it('returns empty string when text is only actions', async () => {
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setSelectedModel: vi.fn(),
    });

    const input = '<!--shadow-action:{"type":"set_model","model":"x"}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('trims the result', async () => {
    const input = '  Hello world  ';
    const result = await processAndStripActions(input);
    expect(result).toBe('Hello world');
  });
});

// ─── Ações MCP ──────────────────────────────────────────────────────

describe('mcp_add action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adiciona servidor MCP remoto com sucesso', async () => {
    const addServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      addServer,
      syncError: null,
    });

    const input = '<!--shadow-action:{"type":"mcp_add","key":"srv","url":"http://localhost:3000"}-->';
    await processAndStripActions(input);
    expect(addServer).toHaveBeenCalledWith('srv', 'http://localhost:3000', undefined);
  });

  it('retorna erro quando parâmetros inválidos', async () => {
    const input = '<!--shadow-action:{"type":"mcp_add","key":"","url":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('reporta erro de sync do store', async () => {
    const addServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      addServer,
      syncError: 'connection refused',
    });

    const input = '<!--shadow-action:{"type":"mcp_add","key":"s","url":"http://x"}-->';
    await processAndStripActions(input);
    expect(addServer).toHaveBeenCalled();
  });
});

describe('mcp_add_stdio action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adiciona servidor MCP stdio com sucesso', async () => {
    const addStdioServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      addStdioServer,
      syncError: null,
    });

    const input = '<!--shadow-action:{"type":"mcp_add_stdio","key":"local","command":"node","args":["server.js"]}-->';
    await processAndStripActions(input);
    expect(addStdioServer).toHaveBeenCalledWith('local', 'node', ['server.js'], undefined);
  });

  it('retorna erro quando parâmetros inválidos', async () => {
    const input = '<!--shadow-action:{"type":"mcp_add_stdio","key":"","command":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('reporta erro de sync do store', async () => {
    const addStdioServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      addStdioServer,
      syncError: 'spawn failed',
    });

    const input = '<!--shadow-action:{"type":"mcp_add_stdio","key":"x","command":"y"}-->';
    await processAndStripActions(input);
    expect(addStdioServer).toHaveBeenCalled();
  });
});

describe('mcp_remove action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('remove servidor MCP com sucesso', async () => {
    const removeServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      removeServer,
    });

    const input = '<!--shadow-action:{"type":"mcp_remove","key":"old-server"}-->';
    await processAndStripActions(input);
    expect(removeServer).toHaveBeenCalledWith('old-server');
  });

  it('retorna erro quando key não informada', async () => {
    const input = '<!--shadow-action:{"type":"mcp_remove","key":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

describe('mcp_toggle action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('ativa servidor MCP desativado', async () => {
    const toggleServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      servers: [{ key: 'srv', enabled: false }],
      toggleServer,
    });

    const input = '<!--shadow-action:{"type":"mcp_toggle","key":"srv","enabled":true}-->';
    await processAndStripActions(input);
    expect(toggleServer).toHaveBeenCalled();
  });

  it('não toglea se já está no estado desejado', async () => {
    const toggleServer = vi.fn();
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      servers: [{ key: 'srv', enabled: true }],
      toggleServer,
    });

    const input = '<!--shadow-action:{"type":"mcp_toggle","key":"srv","enabled":true}-->';
    await processAndStripActions(input);
    expect(toggleServer).not.toHaveBeenCalled();
  });

  it('retorna erro quando key não informada', async () => {
    const input = '<!--shadow-action:{"type":"mcp_toggle","key":"","enabled":true}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('retorna erro quando servidor não encontrado', async () => {
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      servers: [],
    });

    const input = '<!--shadow-action:{"type":"mcp_toggle","key":"inexistente","enabled":true}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

describe('mcp_session_toggle action', () => {
  beforeEach(() => {
    silenceConsole('log');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('desabilita servidor MCP na sessão (adiciona à blocklist)', async () => {
    const { useChatStore } = await import('@/store/chatStore');
    (useChatStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      activeSessionId: 'sess-1',
    });

    const { getSessionDisabledMcpServers, setSessionDisabledMcpServers } = await import('@/lib/session-helpers');
    (getSessionDisabledMcpServers as ReturnType<typeof vi.fn>).mockReturnValue([]);

    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"my-server","enabled":false}-->';
    await processAndStripActions(input);

    expect(setSessionDisabledMcpServers).toHaveBeenCalledWith('sess-1', ['my-server']);
  });

  it('habilita servidor MCP na sessão (remove da blocklist)', async () => {
    const { useChatStore } = await import('@/store/chatStore');
    (useChatStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      activeSessionId: 'sess-1',
    });

    const { getSessionDisabledMcpServers, setSessionDisabledMcpServers } = await import('@/lib/session-helpers');
    (getSessionDisabledMcpServers as ReturnType<typeof vi.fn>).mockReturnValue(['my-server', 'other']);

    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"my-server","enabled":true}-->';
    await processAndStripActions(input);

    expect(setSessionDisabledMcpServers).toHaveBeenCalledWith('sess-1', ['other']);
  });

  it('retorna erro quando não há sessão ativa', async () => {
    const { useChatStore } = await import('@/store/chatStore');
    (useChatStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      activeSessionId: null,
    });

    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"srv","enabled":false}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('retorna erro quando key não informada', async () => {
    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"","enabled":false}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('não altera blocklist se servidor já está no estado desejado (desabilitado)', async () => {
    const { useChatStore } = await import('@/store/chatStore');
    (useChatStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      activeSessionId: 'sess-1',
    });

    const { getSessionDisabledMcpServers, setSessionDisabledMcpServers } = await import('@/lib/session-helpers');
    (getSessionDisabledMcpServers as ReturnType<typeof vi.fn>).mockReturnValue(['my-server']);
    (setSessionDisabledMcpServers as ReturnType<typeof vi.fn>).mockClear();

    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"my-server","enabled":false}-->';
    await processAndStripActions(input);

    // Should not call set — already disabled
    expect(setSessionDisabledMcpServers).not.toHaveBeenCalled();
  });

  it('ignora ação quando feature flag per-session está OFF', async () => {
    const { useFlagsStore } = await import('@/store/flagsStore');
    (useFlagsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      isEnabled: () => false,
    });

    const { setSessionDisabledMcpServers } = await import('@/lib/session-helpers');
    (setSessionDisabledMcpServers as ReturnType<typeof vi.fn>).mockClear();

    const input = '<!--shadow-action:{"type":"mcp_session_toggle","key":"my-server","enabled":false}-->';
    await processAndStripActions(input);

    expect(setSessionDisabledMcpServers).not.toHaveBeenCalled();

    // Restore flag mock to ON for subsequent tests
    (useFlagsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      isEnabled: () => true,
    });
  });
});

// ─── Ações de configuração ──────────────────────────────────────────────────

describe('set_model action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('troca o modelo selecionado', async () => {
    const setSelectedModel = vi.fn();
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setSelectedModel,
    });

    const input = '<!--shadow-action:{"type":"set_model","model":"github-copilot/claude-opus-4.6"}-->';
    await processAndStripActions(input);
    expect(setSelectedModel).toHaveBeenCalledWith('github-copilot/claude-opus-4.6');
  });

  it('retorna erro quando modelo não informado', async () => {
    const input = '<!--shadow-action:{"type":"set_model","model":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

describe('set_theme action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('troca para tema dark', async () => {
    const setTheme = vi.fn();
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setTheme,
    });

    const input = '<!--shadow-action:{"type":"set_theme","theme":"dark"}-->';
    await processAndStripActions(input);
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('troca para tema light', async () => {
    const setTheme = vi.fn();
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      setTheme,
    });

    const input = '<!--shadow-action:{"type":"set_theme","theme":"light"}-->';
    await processAndStripActions(input);
    expect(setTheme).toHaveBeenCalledWith('light');
  });

  it('retorna erro com tema inválido', async () => {
    const input = '<!--shadow-action:{"type":"set_theme","theme":"invalid"}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('retorna erro quando tema não informado', async () => {
    const input = '<!--shadow-action:{"type":"set_theme","theme":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

describe('toggle_setting action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('ativa showReasoning quando desativado', async () => {
    const toggleShowReasoning = vi.fn();
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      showReasoning: false,
      toggleShowReasoning,
      toggleTimestamps: vi.fn(),
      toggleSound: vi.fn(),
      toggleDesktopNotifications: vi.fn(),
    });

    const input = '<!--shadow-action:{"type":"toggle_setting","setting":"showReasoning","enabled":true}-->';
    await processAndStripActions(input);
    expect(toggleShowReasoning).toHaveBeenCalled();
  });

  it('não toglea se já está no estado desejado', async () => {
    const toggleShowReasoning = vi.fn();
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      showReasoning: true,
      toggleShowReasoning,
      toggleTimestamps: vi.fn(),
      toggleSound: vi.fn(),
      toggleDesktopNotifications: vi.fn(),
    });

    const input = '<!--shadow-action:{"type":"toggle_setting","setting":"showReasoning","enabled":true}-->';
    await processAndStripActions(input);
    expect(toggleShowReasoning).not.toHaveBeenCalled();
  });

  it('retorna erro com setting não reconhecida', async () => {
    const { useSettingsStore } = await import('@/store/settingsStore');
    (useSettingsStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      toggleShowReasoning: vi.fn(),
      toggleTimestamps: vi.fn(),
      toggleSound: vi.fn(),
      toggleDesktopNotifications: vi.fn(),
    });

    const input = '<!--shadow-action:{"type":"toggle_setting","setting":"unknownSetting","enabled":true}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

// ─── Ações de auto-evolução (Alma) ──────────────────────────────────────────

describe('trait_add action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adiciona novo traço quando auto-evolve ativado', async () => {
    const addTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [],
      addTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_add","category":"personality","label":"Empático","value":"Demonstra empatia","confidence":80}-->';
    await processAndStripActions(input);
    expect(addTrait).toHaveBeenCalledWith({
      category: 'personality',
      label: 'Empático',
      value: 'Demonstra empatia',
      confidence: 80,
      source: 'auto',
    });
  });

  it('atualiza traço existente em vez de duplicar', async () => {
    const updateTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [{ id: 't1', label: 'empático', confidence: 50 }],
      updateTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_add","category":"personality","label":"Empático","value":"Muito empático","confidence":90}-->';
    await processAndStripActions(input);
    expect(updateTrait).toHaveBeenCalledWith('t1', {
      value: 'Muito empático',
      confidence: 90,
      source: 'auto',
    });
  });

  it('recusa quando auto-evolve desativado', async () => {
    const addTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: false,
      traits: [],
      addTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_add","category":"personality","label":"X","value":"Y"}-->';
    await processAndStripActions(input);
    expect(addTrait).not.toHaveBeenCalled();
  });

  it('retorna erro quando label ou value vazios', async () => {
    const input = '<!--shadow-action:{"type":"trait_add","category":"personality","label":"","value":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('usa defaults quando category e confidence não informados', async () => {
    const addTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [],
      addTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_add","label":"Direto","value":"Vai ao ponto"}-->';
    await processAndStripActions(input);
    expect(addTrait).toHaveBeenCalledWith(expect.objectContaining({
      category: 'context',
      confidence: 70,
    }));
  });
});

describe('trait_update action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('atualiza confiança de traço existente', async () => {
    const updateTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [{ id: 't1', label: 'Empático', confidence: 50, value: 'X' }],
      updateTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_update","label":"Empático","confidence":95}-->';
    await processAndStripActions(input);
    expect(updateTrait).toHaveBeenCalledWith('t1', expect.objectContaining({
      confidence: 95,
      source: 'auto',
    }));
  });

  it('atualiza valor de traço existente', async () => {
    const updateTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [{ id: 't1', label: 'Direto', confidence: 50, value: 'old' }],
      updateTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_update","label":"Direto","value":"Novo valor"}-->';
    await processAndStripActions(input);
    expect(updateTrait).toHaveBeenCalledWith('t1', expect.objectContaining({
      value: 'Novo valor',
      source: 'auto',
    }));
  });

  it('clamp confiança entre 0 e 100', async () => {
    const updateTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [{ id: 't1', label: 'X', confidence: 50 }],
      updateTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_update","label":"X","confidence":150}-->';
    await processAndStripActions(input);
    expect(updateTrait).toHaveBeenCalledWith('t1', expect.objectContaining({
      confidence: 100,
    }));
  });

  it('retorna erro quando traço não encontrado', async () => {
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      traits: [],
    });

    const input = '<!--shadow-action:{"type":"trait_update","label":"Inexistente","confidence":50}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('recusa quando auto-evolve desativado', async () => {
    const updateTrait = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: false,
      traits: [{ id: 't1', label: 'X' }],
      updateTrait,
    });

    const input = '<!--shadow-action:{"type":"trait_update","label":"X","confidence":80}-->';
    await processAndStripActions(input);
    expect(updateTrait).not.toHaveBeenCalled();
  });

  it('retorna erro quando label não informado', async () => {
    const input = '<!--shadow-action:{"type":"trait_update","label":"","confidence":50}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

describe('preference_add action', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adiciona nova preferência', async () => {
    const addPreference = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      preferences: [],
      addPreference,
    });

    const input = '<!--shadow-action:{"type":"preference_add","key":"lang","value":"typescript","category":"code_style"}-->';
    await processAndStripActions(input);
    expect(addPreference).toHaveBeenCalledWith({
      key: 'lang',
      value: 'typescript',
      category: 'code_style',
    });
  });

  it('atualiza preferência existente em vez de duplicar', async () => {
    const updatePreference = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      preferences: [{ id: 'p1', key: 'lang', value: 'javascript' }],
      updatePreference,
    });

    const input = '<!--shadow-action:{"type":"preference_add","key":"Lang","value":"typescript"}-->';
    await processAndStripActions(input);
    expect(updatePreference).toHaveBeenCalledWith('p1', { value: 'typescript' });
  });

  it('recusa quando auto-evolve desativado', async () => {
    const addPreference = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: false,
      preferences: [],
      addPreference,
    });

    const input = '<!--shadow-action:{"type":"preference_add","key":"x","value":"y"}-->';
    await processAndStripActions(input);
    expect(addPreference).not.toHaveBeenCalled();
  });

  it('retorna erro quando key ou value vazios', async () => {
    const input = '<!--shadow-action:{"type":"preference_add","key":"","value":""}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });

  it('usa category default behavior quando não informado', async () => {
    const addPreference = vi.fn();
    const { useSoulStore } = await import('@/store/soulStore');
    (useSoulStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      autoEvolve: true,
      preferences: [],
      addPreference,
    });

    const input = '<!--shadow-action:{"type":"preference_add","key":"editor","value":"vim"}-->';
    await processAndStripActions(input);
    expect(addPreference).toHaveBeenCalledWith(expect.objectContaining({
      category: 'behavior',
    }));
  });
});

// ─── Ação desconhecida ──────────────────────────────────────────────────────

describe('ação desconhecida', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('loga ação desconhecida sem erro', async () => {
    const input = '<!--shadow-action:{"type":"unknown_action","data":"x"}-->';
    const result = await processAndStripActions(input);
    expect(result).toBe('');
  });
});

// ─── Erros de execução ──────────────────────────────────────────────────────

describe('tratamento de erros na execução', () => {
  beforeEach(() => { silenceConsole('log'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('captura exceção na execução e continua', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const { useMCPStore } = await import('@/store/mcpStore');
    (useMCPStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      addServer: vi.fn().mockRejectedValue(new Error('boom')),
      syncError: null,
    });

    const input = 'text <!--shadow-action:{"type":"mcp_add","key":"s","url":"http://x"}--> more';
    const result = await processAndStripActions(input);
    expect(result).toBe('text  more');
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
