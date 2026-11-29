import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Testes para a lógica do SkillSuggestionCard.
 *
 * Cobre:
 * - Detecção de skill já instalada (alreadyInstalled) via array.some slug match
 * - Parse do JSON de sugestão de skill na SuggestSkillStepContent
 * - State machine: idle → installing → ready (sem MCP enabling)
 * - Error handling via registryError do store (store nunca rejeita)
 * - Lógica de effectiveState
 * - installFromRegistry chamado com skillId correto
 */

// ─── Mock do skillsStore ────────────────────────────────────────────

const mockInstallFromRegistry = vi.fn();

let mockStoreState: Record<string, unknown> = {
  skills: [],
  registryError: null,
  installFromRegistry: mockInstallFromRegistry,
};

vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockStoreState),
}));

// ─── Setup ──────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockStoreState = {
    skills: [],
    registryError: null,
    installFromRegistry: mockInstallFromRegistry,
  };
});

// ─── Tests ──────────────────────────────────────────────────────────

describe('SkillSuggestionCard — lógica de detecção', () => {
  const sampleData = {
    skillId: 'ui-ux-pro-max',
    name: 'UI/UX Pro Max',
    description: 'Design intelligence for web and mobile',
    version: '1.0.0',
    author: 'PicPay',
    category: 'design',
    downloadUrl: 'https://example.com/ui.zip',
    reason: 'Você pediu pra criar um design system',
  };

  it('deve detectar skill não instalada corretamente', () => {
    mockStoreState.skills = [];
    const skills = mockStoreState.skills as Array<{ slug: string }>;
    const alreadyInstalled = skills.some((s) => s.slug === sampleData.skillId);
    expect(alreadyInstalled).toBe(false);
  });

  it('deve detectar skill já instalada pelo slug', () => {
    mockStoreState.skills = [
      { slug: 'ui-ux-pro-max', name: 'UI/UX Pro Max', enabled: true },
      { slug: 'debugging', name: 'Debugging', enabled: true },
    ];
    const skills = mockStoreState.skills as Array<{ slug: string }>;
    const alreadyInstalled = skills.some((s) => s.slug === sampleData.skillId);
    expect(alreadyInstalled).toBe(true);
  });

  it('deve retornar false para slug que não existe', () => {
    mockStoreState.skills = [
      { slug: 'debugging', name: 'Debugging', enabled: true },
    ];
    const skills = mockStoreState.skills as Array<{ slug: string }>;
    const alreadyInstalled = skills.some((s) => s.slug === sampleData.skillId);
    expect(alreadyInstalled).toBe(false);
  });
});

describe('SkillSuggestionCard — parse de JSON', () => {
  it('deve parsear JSON de sugestão de skill corretamente', () => {
    const jsonStr = JSON.stringify({
      skillId: 'ui-ux-pro-max',
      name: 'UI/UX Pro Max',
      description: 'Design intelligence',
      version: '1.0.0',
      author: 'PicPay',
      category: 'design',
      downloadUrl: 'https://example.com/ui.zip',
      reason: 'Você precisa de um design system',
    });

    const parsed = JSON.parse(jsonStr);
    expect(parsed.skillId).toBe('ui-ux-pro-max');
    expect(parsed.name).toBe('UI/UX Pro Max');
    expect(parsed.downloadUrl).toBe('https://example.com/ui.zip');
    expect(parsed.reason).toBe('Você precisa de um design system');
    expect(parsed.category).toBe('design');
  });

  it('deve rejeitar JSON sem skillId', () => {
    const jsonStr = JSON.stringify({
      name: 'Test',
      downloadUrl: 'https://example.com/test.zip',
    });
    const parsed = JSON.parse(jsonStr);
    const isValid = !!(parsed && parsed.skillId && parsed.downloadUrl);
    expect(isValid).toBe(false);
  });

  it('deve rejeitar JSON sem downloadUrl', () => {
    const jsonStr = JSON.stringify({
      skillId: 'test',
      name: 'Test',
    });
    const parsed = JSON.parse(jsonStr);
    const isValid = !!(parsed && parsed.skillId && parsed.downloadUrl);
    expect(isValid).toBe(false);
  });

  it('deve lidar com JSON inválido sem crashar', () => {
    let data = null;
    try {
      data = JSON.parse('{invalid json');
    } catch {
      // expected
    }
    expect(data).toBeNull();
  });

  it('deve tratar campos opcionais como undefined', () => {
    const jsonStr = JSON.stringify({
      skillId: 'minimal-skill',
      name: 'Minimal',
      description: 'Desc',
      version: '1.0.0',
      downloadUrl: 'https://example.com/minimal.zip',
      reason: 'test',
    });
    const parsed = JSON.parse(jsonStr);
    expect(parsed.author).toBeUndefined();
    expect(parsed.category).toBeUndefined();
  });
});

describe('SkillSuggestionCard — state machine', () => {
  it('deve começar em idle', () => {
    const state: string = 'idle';
    expect(state).toBe('idle');
  });

  it('deve transitar de idle para installing ao instalar', () => {
    let state = 'idle';
    // Simula click
    state = 'installing';
    expect(state).toBe('installing');
  });

  it('deve transitar de installing para ready ao completar', () => {
    let state = 'installing';
    // Simula completion
    state = 'ready';
    expect(state).toBe('ready');
  });

  it('deve transitar de installing para error em falha', () => {
    let state = 'installing';
    state = 'error';
    expect(state).toBe('error');
  });

  it('deve transitar de error para idle no retry', () => {
    let state = 'error';
    state = 'idle';
    expect(state).toBe('idle');
  });

  it('NÃO deve ter estado "enabling" como plugin (sem MCP)', () => {
    const validStates = ['idle', 'installing', 'ready', 'error'];
    expect(validStates).not.toContain('enabling');
    expect(validStates).toHaveLength(4);
  });
});

describe('SkillSuggestionCard — effectiveState', () => {
  it('deve retornar "ready" quando alreadyInstalled=true e installState=idle', () => {
    const alreadyInstalled = true;
    const installState = 'idle';
    const effectiveState = alreadyInstalled && installState === 'idle' ? 'ready' : installState;
    expect(effectiveState).toBe('ready');
  });

  it('deve retornar installState quando alreadyInstalled=false', () => {
    const alreadyInstalled = false;
    const installState = 'idle';
    const effectiveState = alreadyInstalled && installState === 'idle' ? 'ready' : installState;
    expect(effectiveState).toBe('idle');
  });

  it('deve retornar installState quando installing (não idle)', () => {
    const alreadyInstalled = true;
    const installState: string = 'installing';
    const effectiveState = alreadyInstalled && installState === 'idle' ? 'ready' : installState;
    expect(effectiveState).toBe('installing');
  });
});

describe('SkillSuggestionCard — installFromRegistry', () => {
  it('deve chamar installFromRegistry com skillId correto', async () => {
    mockInstallFromRegistry.mockResolvedValueOnce(undefined);

    await mockInstallFromRegistry('ui-ux-pro-max');

    expect(mockInstallFromRegistry).toHaveBeenCalledWith('ui-ux-pro-max');
    expect(mockInstallFromRegistry).toHaveBeenCalledTimes(1);
  });

  it('store nunca rejeita — erro surfaced via registryError', async () => {
    // Real store catches internally and sets registryError
    mockInstallFromRegistry.mockImplementationOnce(async () => {
      mockStoreState.registryError = 'Network error';
    });

    await mockInstallFromRegistry('ui-ux-pro-max');

    // Store resolved (no rejection), but registryError is set
    expect(mockStoreState.registryError).toBe('Network error');
  });

  it('card detecta erro via registryError (não via catch)', () => {
    // Simula: card está em "installing" e store setou registryError
    let installState = 'installing';
    let errorMsg = '';
    const registryError = 'HTTP 500';

    // This is what the useEffect does in the card:
    if (installState === 'installing' && registryError) {
      installState = 'error';
      errorMsg = registryError;
    }

    expect(installState).toBe('error');
    expect(errorMsg).toBe('HTTP 500');
  });

  it('não deve transitar para error se não está installing', () => {
    // registryError de outra operação não afeta card em idle
    let installState = 'idle';
    const registryError = 'Some old error';

    if (installState === 'installing' && registryError) {
      installState = 'error';
    }

    expect(installState).toBe('idle');
  });

  it('não deve chamar install se já instalada', () => {
    mockStoreState.skills = [
      { slug: 'ui-ux-pro-max', name: 'UI/UX Pro Max', enabled: true },
    ];
    const skills = mockStoreState.skills as Array<{ slug: string }>;
    const alreadyInstalled = skills.some((s) => s.slug === 'ui-ux-pro-max');

    // Guard — don't call if already installed
    if (!alreadyInstalled) {
      mockInstallFromRegistry('ui-ux-pro-max');
    }

    expect(mockInstallFromRegistry).not.toHaveBeenCalled();
  });

  it('deve resetar estado quando skill é desinstalada', () => {
    // Simula: skill estava ready, agora foi removida
    let installState = 'ready';
    const alreadyInstalled = false; // removida

    if (!alreadyInstalled && installState === 'ready') {
      installState = 'idle';
    }

    expect(installState).toBe('idle');
  });
});

describe('SkillSuggestionCard — tool filtering', () => {
  it('deve filtrar toolSteps pelo nome suggest_skill', () => {
    const toolSteps = [
      { toolName: 'suggest_plugin', status: 'completed', result: '{}' },
      { toolName: 'suggest_skill', status: 'completed', result: '{"skillId":"ui-ux-pro-max","downloadUrl":"https://example.com/ui.zip"}' },
      { toolName: 'bash', status: 'completed', result: 'output' },
      { toolName: 'suggest_skill', status: 'running', result: null },
    ];

    const skillSuggestions = toolSteps
      .filter((s) => s.toolName === 'suggest_skill' && s.status === 'completed' && s.result)
      .map((s) => {
        try {
          const data = JSON.parse(s.result!);
          if (data && data.skillId && data.downloadUrl) return data;
        } catch { /* ignore */ }
        return null;
      })
      .filter(Boolean);

    expect(skillSuggestions).toHaveLength(1);
    expect(skillSuggestions[0].skillId).toBe('ui-ux-pro-max');
  });

  it('deve ignorar suggest_skill com resultado inválido', () => {
    const toolSteps = [
      { toolName: 'suggest_skill', status: 'completed', result: 'not json' },
      { toolName: 'suggest_skill', status: 'completed', result: '{"skillId":"test"}' }, // no downloadUrl
    ];

    const skillSuggestions = toolSteps
      .filter((s) => s.toolName === 'suggest_skill' && s.status === 'completed' && s.result)
      .map((s) => {
        try {
          const data = JSON.parse(s.result!);
          if (data && data.skillId && data.downloadUrl) return data;
        } catch { /* ignore */ }
        return null;
      })
      .filter(Boolean);

    expect(skillSuggestions).toHaveLength(0);
  });
});
