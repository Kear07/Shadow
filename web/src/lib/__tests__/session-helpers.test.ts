import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getLastActiveSessionId,
  setLastActiveSessionId,
  getDraft,
  saveDraft,
  clearDraft,
  getSessionDirectory,
  setSessionDirectory,
  removeSessionDirectory,
  getSessionInputMode,
  setSessionInputMode,
  removeSessionInputMode,
  getSessionThinkingBudget,
  setSessionThinkingBudget,
  removeSessionThinkingBudget,
  getSessionDisabledMcpServers,
  setSessionDisabledMcpServers,
  toggleSessionMcpServer,
  removeSessionDisabledMcpServers,
  getSessionDisabledSkills,
  setSessionDisabledSkills,
  toggleSessionSkill,
  removeSessionDisabledSkills,
  getSessionContextUsage,
  setSessionContextUsage,
  removeSessionContextUsage,
  cleanupSessionData,
  PENDING_SESSION_KEY,
} from '@/lib/session-helpers';

// ─── localStorage mock ───────────────────────────────────────────────────────

let storage: Record<string, string>;

beforeEach(() => {
  storage = {};
  const localStorageMock = {
    getItem: vi.fn((key: string) => storage[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      storage[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete storage[key];
    }),
    clear: vi.fn(() => {
      storage = {};
    }),
    get length() { return Object.keys(storage).length; },
    key: vi.fn((i: number) => Object.keys(storage)[i] ?? null),
  };
  vi.stubGlobal('localStorage', localStorageMock);
});

// ─── Last Active Session ─────────────────────────────────────────────────────

describe('getLastActiveSessionId / setLastActiveSessionId', () => {
  it('returns null when nothing is stored', () => {
    expect(getLastActiveSessionId()).toBeNull();
  });

  it('stores and retrieves session id', () => {
    setLastActiveSessionId('session-123');
    expect(getLastActiveSessionId()).toBe('session-123');
  });

  it('removes session id when set to null', () => {
    setLastActiveSessionId('session-123');
    setLastActiveSessionId(null);
    expect(getLastActiveSessionId()).toBeNull();
  });

  it('handles localStorage errors gracefully', () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(getLastActiveSessionId()).toBeNull();
  });
});

// ─── Drafts ──────────────────────────────────────────────────────────────────

describe('getDraft / saveDraft / clearDraft', () => {
  it('returns empty string when no draft exists', () => {
    expect(getDraft('session-1')).toBe('');
  });

  it('saves and retrieves a draft', () => {
    saveDraft('session-1', 'Hello draft');
    expect(getDraft('session-1')).toBe('Hello draft');
  });

  it('clears a specific draft', () => {
    saveDraft('session-1', 'Draft 1');
    saveDraft('session-2', 'Draft 2');
    clearDraft('session-1');
    expect(getDraft('session-1')).toBe('');
    expect(getDraft('session-2')).toBe('Draft 2');
  });

  it('removes key from storage when saving empty/whitespace draft', () => {
    saveDraft('session-1', 'content');
    saveDraft('session-1', '   ');
    expect(getDraft('session-1')).toBe('');
  });

  it('removes localStorage key entirely when all drafts are empty', () => {
    saveDraft('s1', 'x');
    clearDraft('s1');
    // The drafts key should be removed from localStorage
    expect(localStorage.removeItem).toHaveBeenCalledWith('shadow-drafts');
  });

  it('multiple drafts for different sessions', () => {
    saveDraft('s1', 'draft one');
    saveDraft('s2', 'draft two');
    expect(getDraft('s1')).toBe('draft one');
    expect(getDraft('s2')).toBe('draft two');
  });
});

// ─── Directories ─────────────────────────────────────────────────────────────

describe('getSessionDirectory / setSessionDirectory / removeSessionDirectory', () => {
  it('returns undefined when no directory set', () => {
    expect(getSessionDirectory('session-1')).toBeUndefined();
  });

  it('stores and retrieves directory info', () => {
    setSessionDirectory('session-1', '/Users/dev/project', 'main');
    const dir = getSessionDirectory('session-1');
    expect(dir).toEqual({
      workingDirectory: '/Users/dev/project',
      gitBranch: 'main',
    });
  });

  it('stores directory with null gitBranch (becomes undefined)', () => {
    setSessionDirectory('session-1', '/path', null);
    const dir = getSessionDirectory('session-1');
    expect(dir?.workingDirectory).toBe('/path');
    expect(dir?.gitBranch).toBeUndefined();
  });

  it('removes directory when workingDirectory is empty', () => {
    setSessionDirectory('session-1', '/path', 'main');
    setSessionDirectory('session-1', '', null);
    expect(getSessionDirectory('session-1')).toBeUndefined();
  });

  it('removeSessionDirectory removes a session', () => {
    setSessionDirectory('session-1', '/path', 'main');
    removeSessionDirectory('session-1');
    expect(getSessionDirectory('session-1')).toBeUndefined();
  });

  it('stores and retrieves isWorktree flag (true)', () => {
    setSessionDirectory('session-1', '/Users/dev/worktree', 'feat/test', true);
    const dir = getSessionDirectory('session-1');
    expect(dir).toEqual({
      workingDirectory: '/Users/dev/worktree',
      gitBranch: 'feat/test',
      isWorktree: true,
    });
  });

  it('stores isWorktree as false when explicitly false', () => {
    setSessionDirectory('session-1', '/Users/dev/project', 'main', false);
    const dir = getSessionDirectory('session-1');
    expect(dir?.workingDirectory).toBe('/Users/dev/project');
    expect(dir?.isWorktree).toBe(false);
  });

  it('stores isWorktree as undefined when omitted', () => {
    setSessionDirectory('session-1', '/Users/dev/project', 'main');
    const dir = getSessionDirectory('session-1');
    expect(dir?.isWorktree).toBeUndefined();
  });

  it('clears isWorktree when directory is removed', () => {
    setSessionDirectory('session-1', '/path', 'main', true);
    setSessionDirectory('session-1', '', null, false);
    expect(getSessionDirectory('session-1')).toBeUndefined();
  });
});

// ─── Input Modes ─────────────────────────────────────────────────────────────

describe('getSessionInputMode / setSessionInputMode / removeSessionInputMode', () => {
  it('returns undefined when no mode set', () => {
    expect(getSessionInputMode('session-1')).toBeUndefined();
  });

  it('stores and retrieves input mode', () => {
    setSessionInputMode('session-1', 'build');
    expect(getSessionInputMode('session-1')).toBe('build');
  });

  it('stores plan mode', () => {
    setSessionInputMode('session-1', 'plan');
    expect(getSessionInputMode('session-1')).toBe('plan');
  });

  it('removes input mode', () => {
    setSessionInputMode('session-1', 'build');
    removeSessionInputMode('session-1');
    expect(getSessionInputMode('session-1')).toBeUndefined();
  });

  it('returns undefined for corrupted/invalid values', () => {
    // Manually set an invalid value
    storage['shadow-session-input-modes'] = JSON.stringify({ 's1': 'invalid' });
    expect(getSessionInputMode('s1')).toBeUndefined();
  });
});

// ─── Thinking Budgets ────────────────────────────────────────────────────────

describe('getSessionThinkingBudget / setSessionThinkingBudget / removeSessionThinkingBudget', () => {
  it('retorna undefined quando nenhum budget está definido', () => {
    expect(getSessionThinkingBudget('session-1')).toBeUndefined();
  });

  it('armazena e recupera thinking budget off', () => {
    setSessionThinkingBudget('session-1', 'off');
    expect(getSessionThinkingBudget('session-1')).toBe('off');
  });

  it('armazena e recupera thinking budget low', () => {
    setSessionThinkingBudget('session-1', 'low');
    expect(getSessionThinkingBudget('session-1')).toBe('low');
  });

  it('armazena e recupera thinking budget medium', () => {
    setSessionThinkingBudget('session-1', 'medium');
    expect(getSessionThinkingBudget('session-1')).toBe('medium');
  });

  it('armazena e recupera thinking budget high', () => {
    setSessionThinkingBudget('session-1', 'high');
    expect(getSessionThinkingBudget('session-1')).toBe('high');
  });

  it('remove thinking budget de uma sessão', () => {
    setSessionThinkingBudget('session-1', 'high');
    removeSessionThinkingBudget('session-1');
    expect(getSessionThinkingBudget('session-1')).toBeUndefined();
  });

  it('retorna undefined para valores corrompidos/inválidos', () => {
    storage['shadow-session-thinking-budgets'] = JSON.stringify({ 's1': 'invalid-value' });
    expect(getSessionThinkingBudget('s1')).toBeUndefined();
  });

  it('suporta múltiplos budgets para sessões diferentes', () => {
    setSessionThinkingBudget('s1', 'low');
    setSessionThinkingBudget('s2', 'high');
    setSessionThinkingBudget('s3', 'off');
    expect(getSessionThinkingBudget('s1')).toBe('low');
    expect(getSessionThinkingBudget('s2')).toBe('high');
    expect(getSessionThinkingBudget('s3')).toBe('off');
  });

  it('remove chave do localStorage quando todos os budgets são removidos', () => {
    setSessionThinkingBudget('s1', 'low');
    removeSessionThinkingBudget('s1');
    expect(localStorage.removeItem).toHaveBeenCalledWith('shadow-session-thinking-budgets');
  });

  it('lida com erros do localStorage graciosamente', () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(getSessionThinkingBudget('s1')).toBeUndefined();
  });
});

// ─── MCP Disabled Per-Session ────────────────────────────────────────────────

describe('MCP disabled per-session (blocklist)', () => {
  it('retorna array vazio quando nada está armazenado', () => {
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
  });

  it('armazena e recupera lista de servidores desabilitados', () => {
    setSessionDisabledMcpServers('s1', ['mcp-a', 'mcp-b']);
    expect(getSessionDisabledMcpServers('s1')).toEqual(['mcp-a', 'mcp-b']);
  });

  it('mantém sessões independentes', () => {
    setSessionDisabledMcpServers('s1', ['mcp-a']);
    setSessionDisabledMcpServers('s2', ['mcp-b', 'mcp-c']);
    expect(getSessionDisabledMcpServers('s1')).toEqual(['mcp-a']);
    expect(getSessionDisabledMcpServers('s2')).toEqual(['mcp-b', 'mcp-c']);
  });

  it('remove entrada quando lista fica vazia', () => {
    setSessionDisabledMcpServers('s1', ['mcp-a']);
    setSessionDisabledMcpServers('s1', []);
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
    // localStorage key should be removed when no sessions have disabled servers
    expect(localStorage.removeItem).toHaveBeenCalledWith('shadow-session-mcp-disabled');
  });

  it('toggleSessionMcpServer adiciona servidor não presente', () => {
    toggleSessionMcpServer('s1', 'mcp-a');
    expect(getSessionDisabledMcpServers('s1')).toEqual(['mcp-a']);
  });

  it('toggleSessionMcpServer remove servidor já presente', () => {
    setSessionDisabledMcpServers('s1', ['mcp-a', 'mcp-b']);
    toggleSessionMcpServer('s1', 'mcp-a');
    expect(getSessionDisabledMcpServers('s1')).toEqual(['mcp-b']);
  });

  it('toggleSessionMcpServer é idempotente ao alternar duas vezes', () => {
    toggleSessionMcpServer('s1', 'mcp-x');
    toggleSessionMcpServer('s1', 'mcp-x');
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
  });

  it('removeSessionDisabledMcpServers limpa dados da sessão', () => {
    setSessionDisabledMcpServers('s1', ['mcp-a']);
    setSessionDisabledMcpServers('s2', ['mcp-b']);
    removeSessionDisabledMcpServers('s1');
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
    expect(getSessionDisabledMcpServers('s2')).toEqual(['mcp-b']);
  });

  it('lida com dados corrompidos no localStorage graciosamente', () => {
    storage['shadow-session-mcp-disabled'] = 'invalid-json';
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
  });

  it('retorna array vazio quando valor no map não é array', () => {
    storage['shadow-session-mcp-disabled'] = JSON.stringify({ s1: 'not-an-array' });
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
  });

  it('lida com erros do localStorage graciosamente', () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(getSessionDisabledMcpServers('s1')).toEqual([]);
  });
});

// ─── Skills Disabled Per-Session ─────────────────────────────────────────────

describe('Skills disabled per-session (blocklist)', () => {
  it('retorna array vazio quando nada está armazenado', () => {
    expect(getSessionDisabledSkills('s1')).toEqual([]);
  });

  it('armazena e recupera lista de skills desabilitadas', () => {
    setSessionDisabledSkills('s1', ['agent:code-review', 'project:testing']);
    expect(getSessionDisabledSkills('s1')).toEqual(['agent:code-review', 'project:testing']);
  });

  it('mantém sessões independentes', () => {
    setSessionDisabledSkills('s1', ['agent:code-review']);
    setSessionDisabledSkills('s2', ['agent:debugging', 'project:testing']);
    expect(getSessionDisabledSkills('s1')).toEqual(['agent:code-review']);
    expect(getSessionDisabledSkills('s2')).toEqual(['agent:debugging', 'project:testing']);
  });

  it('remove entrada quando lista fica vazia', () => {
    setSessionDisabledSkills('s1', ['agent:code-review']);
    setSessionDisabledSkills('s1', []);
    expect(getSessionDisabledSkills('s1')).toEqual([]);
    expect(localStorage.removeItem).toHaveBeenCalledWith('shadow-session-skills-disabled');
  });

  it('toggleSessionSkill adiciona skill não presente', () => {
    toggleSessionSkill('s1', 'agent:code-review');
    expect(getSessionDisabledSkills('s1')).toEqual(['agent:code-review']);
  });

  it('toggleSessionSkill remove skill já presente', () => {
    setSessionDisabledSkills('s1', ['agent:code-review', 'agent:debugging']);
    toggleSessionSkill('s1', 'agent:code-review');
    expect(getSessionDisabledSkills('s1')).toEqual(['agent:debugging']);
  });

  it('toggleSessionSkill é idempotente ao alternar duas vezes', () => {
    toggleSessionSkill('s1', 'agent:testing');
    toggleSessionSkill('s1', 'agent:testing');
    expect(getSessionDisabledSkills('s1')).toEqual([]);
  });

  it('removeSessionDisabledSkills limpa dados da sessão', () => {
    setSessionDisabledSkills('s1', ['agent:code-review']);
    setSessionDisabledSkills('s2', ['agent:debugging']);
    removeSessionDisabledSkills('s1');
    expect(getSessionDisabledSkills('s1')).toEqual([]);
    expect(getSessionDisabledSkills('s2')).toEqual(['agent:debugging']);
  });

  it('lida com dados corrompidos no localStorage graciosamente', () => {
    storage['shadow-session-skills-disabled'] = 'invalid-json';
    expect(getSessionDisabledSkills('s1')).toEqual([]);
  });

  it('retorna array vazio quando valor no map não é array', () => {
    storage['shadow-session-skills-disabled'] = JSON.stringify({ s1: 'not-an-array' });
    expect(getSessionDisabledSkills('s1')).toEqual([]);
  });

  it('lida com erros do localStorage graciosamente', () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(getSessionDisabledSkills('s1')).toEqual([]);
  });
});

// ─── Context Usage ─────────────────────────────────────────────────────────

describe('getSessionContextUsage / setSessionContextUsage / removeSessionContextUsage', () => {
  const sampleUsage = {
    estimatedTokens: 5000,
    contextLimit: 128000,
    usage: 0.039,
    messageCount: 12,
  };

  it('retorna null quando nada está armazenado', () => {
    expect(getSessionContextUsage('session-1')).toBeNull();
  });

  it('armazena e recupera context usage', () => {
    setSessionContextUsage('session-1', sampleUsage);
    expect(getSessionContextUsage('session-1')).toEqual(sampleUsage);
  });

  it('mantém sessões independentes', () => {
    const usageA = { ...sampleUsage, estimatedTokens: 1000 };
    const usageB = { ...sampleUsage, estimatedTokens: 9000 };
    setSessionContextUsage('s1', usageA);
    setSessionContextUsage('s2', usageB);
    expect(getSessionContextUsage('s1')).toEqual(usageA);
    expect(getSessionContextUsage('s2')).toEqual(usageB);
  });

  it('sobrescreve valor existente ao atualizar', () => {
    setSessionContextUsage('s1', sampleUsage);
    const updated = { ...sampleUsage, estimatedTokens: 80000, usage: 0.625 };
    setSessionContextUsage('s1', updated);
    expect(getSessionContextUsage('s1')).toEqual(updated);
  });

  it('remove context usage de uma sessão específica', () => {
    setSessionContextUsage('s1', sampleUsage);
    setSessionContextUsage('s2', { ...sampleUsage, estimatedTokens: 2000 });
    removeSessionContextUsage('s1');
    expect(getSessionContextUsage('s1')).toBeNull();
    expect(getSessionContextUsage('s2')).not.toBeNull();
  });

  it('remove chave do localStorage quando todos os usages são removidos', () => {
    setSessionContextUsage('s1', sampleUsage);
    removeSessionContextUsage('s1');
    expect(localStorage.removeItem).toHaveBeenCalledWith('shadow-session-context-usage');
  });

  it('lida com dados corrompidos no localStorage graciosamente', () => {
    storage['shadow-session-context-usage'] = 'invalid-json';
    expect(getSessionContextUsage('s1')).toBeNull();
  });

  it('lida com erros do localStorage graciosamente', () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(getSessionContextUsage('s1')).toBeNull();
  });

  it('retorna null para dados com campos inválidos (string em vez de number)', () => {
    storage['shadow-session-context-usage'] = JSON.stringify({
      s1: { estimatedTokens: 'abc', contextLimit: 128000, usage: 0.1, messageCount: 5 },
    });
    expect(getSessionContextUsage('s1')).toBeNull();
  });

  it('retorna null para dados com NaN', () => {
    storage['shadow-session-context-usage'] = JSON.stringify({
      s1: { estimatedTokens: 1000, contextLimit: Number.NaN, usage: 0.1, messageCount: 5 },
    });
    // NaN não sobrevive JSON.stringify — vira null, que falha na validação
    expect(getSessionContextUsage('s1')).toBeNull();
  });

  it('clamp usage para [0, 1]', () => {
    const overflowUsage = { estimatedTokens: 200000, contextLimit: 128000, usage: 1.5, messageCount: 50 };
    setSessionContextUsage('s1', overflowUsage);
    const result = getSessionContextUsage('s1');
    expect(result?.usage).toBe(1);
  });

  it('preserva campos opcionais breakdown e model', () => {
    const withBreakdown = {
      estimatedTokens: 5000,
      contextLimit: 128000,
      usage: 0.039,
      messageCount: 12,
      breakdown: { conversation: 3000, system: 1500, toolDefs: 500 },
      model: 'claude-sonnet-4-20250514',
    };
    setSessionContextUsage('s1', withBreakdown);
    expect(getSessionContextUsage('s1')).toEqual(withBreakdown);
  });
});

// ─── cleanupSessionData ──────────────────────────────────────────────────────

describe('cleanupSessionData', () => {
  it('limpa todos os dados de uma sessão incluindo thinking budget, MCP disabled, skills disabled e context usage', () => {
    saveDraft('session-1', 'my draft');
    setSessionDirectory('session-1', '/path', 'main');
    setSessionInputMode('session-1', 'build');
    setSessionThinkingBudget('session-1', 'high');
    setSessionDisabledMcpServers('session-1', ['mcp-a']);
    setSessionDisabledSkills('session-1', ['agent:code-review']);
    setSessionContextUsage('session-1', { estimatedTokens: 5000, contextLimit: 128000, usage: 0.039, messageCount: 12 });

    cleanupSessionData('session-1');

    expect(getDraft('session-1')).toBe('');
    expect(getSessionDirectory('session-1')).toBeUndefined();
    expect(getSessionInputMode('session-1')).toBeUndefined();
    expect(getSessionThinkingBudget('session-1')).toBeUndefined();
    expect(getSessionDisabledMcpServers('session-1')).toEqual([]);
    expect(getSessionDisabledSkills('session-1')).toEqual([]);
    expect(getSessionContextUsage('session-1')).toBeNull();
  });

  it('não afeta outras sessões', () => {
    saveDraft('s1', 'draft1');
    saveDraft('s2', 'draft2');
    setSessionDirectory('s1', '/path1', null);
    setSessionDirectory('s2', '/path2', null);
    setSessionThinkingBudget('s1', 'low');
    setSessionThinkingBudget('s2', 'high');
    setSessionDisabledMcpServers('s1', ['mcp-x']);
    setSessionDisabledMcpServers('s2', ['mcp-y']);
    setSessionDisabledSkills('s1', ['agent:testing']);
    setSessionDisabledSkills('s2', ['agent:debugging']);
    setSessionContextUsage('s1', { estimatedTokens: 1000, contextLimit: 128000, usage: 0.008, messageCount: 3 });
    setSessionContextUsage('s2', { estimatedTokens: 9000, contextLimit: 128000, usage: 0.07, messageCount: 20 });

    cleanupSessionData('s1');

    expect(getDraft('s2')).toBe('draft2');
    expect(getSessionDirectory('s2')?.workingDirectory).toBe('/path2');
    expect(getSessionThinkingBudget('s2')).toBe('high');
    expect(getSessionDisabledMcpServers('s2')).toEqual(['mcp-y']);
    expect(getSessionDisabledSkills('s2')).toEqual(['agent:debugging']);
    expect(getSessionContextUsage('s2')).toEqual({ estimatedTokens: 9000, contextLimit: 128000, usage: 0.07, messageCount: 20 });
  });
});

// ─── PENDING_SESSION_KEY ─────────────────────────────────────────────────────

describe('PENDING_SESSION_KEY', () => {
  it('exporta constante com valor __pending__', () => {
    expect(PENDING_SESSION_KEY).toBe('__pending__');
  });

  it('funciona como sessionId para MCP blocklist pendente', () => {
    setSessionDisabledMcpServers(PENDING_SESSION_KEY, ['mcp-a', 'mcp-b']);
    expect(getSessionDisabledMcpServers(PENDING_SESSION_KEY)).toEqual(['mcp-a', 'mcp-b']);

    // Migrar para sessão real
    const pending = getSessionDisabledMcpServers(PENDING_SESSION_KEY);
    setSessionDisabledMcpServers('real-session-123', pending);
    removeSessionDisabledMcpServers(PENDING_SESSION_KEY);

    expect(getSessionDisabledMcpServers('real-session-123')).toEqual(['mcp-a', 'mcp-b']);
    expect(getSessionDisabledMcpServers(PENDING_SESSION_KEY)).toEqual([]);
  });

  it('funciona como sessionId para skills blocklist pendente', () => {
    setSessionDisabledSkills(PENDING_SESSION_KEY, ['agent:testing']);
    expect(getSessionDisabledSkills(PENDING_SESSION_KEY)).toEqual(['agent:testing']);

    // Migrar para sessão real
    const pending = getSessionDisabledSkills(PENDING_SESSION_KEY);
    setSessionDisabledSkills('real-session-456', pending);
    removeSessionDisabledSkills(PENDING_SESSION_KEY);

    expect(getSessionDisabledSkills('real-session-456')).toEqual(['agent:testing']);
    expect(getSessionDisabledSkills(PENDING_SESSION_KEY)).toEqual([]);
  });

  it('toggleSessionMcpServer funciona com PENDING_SESSION_KEY', () => {
    toggleSessionMcpServer(PENDING_SESSION_KEY, 'mcp-x');
    expect(getSessionDisabledMcpServers(PENDING_SESSION_KEY)).toEqual(['mcp-x']);

    toggleSessionMcpServer(PENDING_SESSION_KEY, 'mcp-x');
    expect(getSessionDisabledMcpServers(PENDING_SESSION_KEY)).toEqual([]);
  });

  it('toggleSessionSkill funciona com PENDING_SESSION_KEY', () => {
    toggleSessionSkill(PENDING_SESSION_KEY, 'agent:docs');
    expect(getSessionDisabledSkills(PENDING_SESSION_KEY)).toEqual(['agent:docs']);

    toggleSessionSkill(PENDING_SESSION_KEY, 'agent:docs');
    expect(getSessionDisabledSkills(PENDING_SESSION_KEY)).toEqual([]);
  });

  it('cleanupSessionData não afeta PENDING_SESSION_KEY', () => {
    setSessionDisabledMcpServers(PENDING_SESSION_KEY, ['mcp-a']);
    setSessionDisabledSkills(PENDING_SESSION_KEY, ['agent:testing']);

    // Cleanup de uma sessão real não deve afetar pending
    cleanupSessionData('some-real-session');

    expect(getSessionDisabledMcpServers(PENDING_SESSION_KEY)).toEqual(['mcp-a']);
    expect(getSessionDisabledSkills(PENDING_SESSION_KEY)).toEqual(['agent:testing']);
  });
});
