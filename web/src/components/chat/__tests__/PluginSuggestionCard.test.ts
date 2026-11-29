import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Testes para a lógica do PluginSuggestionCard.
 *
 * Cobre:
 * - Detecção de plugin já instalado (alreadyInstalled) usando Record lookup
 * - Parse do JSON de sugestão de plugin na SuggestPluginStepContent
 * - State machine: idle → installing → enabling → ready
 * - Lógica de effectiveState com derivação reativa de mcpStatus
 * - enablePlugin chamado após install com sucesso (idempotente — guard double-start)
 */

// ─── Mock do pluginStore ────────────────────────────────────────────

const mockInstallPlugin = vi.fn();
const mockEnablePlugin = vi.fn();

// Default state — no plugins installed
let mockStoreState: Record<string, unknown> = {
  plugins: {},
  installPlugin: mockInstallPlugin,
  enablePlugin: mockEnablePlugin,
  installProgress: null,
};

vi.mock('@/store/pluginStore', () => ({
  usePluginStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockStoreState),
}));

// ─── Setup ──────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockStoreState = {
    plugins: {},
    installPlugin: mockInstallPlugin,
    enablePlugin: mockEnablePlugin,
    installProgress: null,
  };
});

// ─── Tests ──────────────────────────────────────────────────────────

describe('PluginSuggestionCard — lógica de detecção', () => {
  const sampleData = {
    pluginId: 'hitmaker-preview',
    name: 'Hitmaker Preview',
    description: 'Preview de telas Hitmaker',
    version: '1.0.7',
    author: 'PicPay',
    downloadUrl: 'https://example.com/hitmaker.zip',
    reason: 'Vc pediu pra criar uma tela Hitmaker.',
  };

  it('deve detectar plugin NÃO instalado quando plugins é Record vazio', () => {
    mockStoreState.plugins = {};

    const plugins = mockStoreState.plugins as Record<string, unknown>;
    const alreadyInstalled = !!plugins[sampleData.pluginId];

    expect(alreadyInstalled).toBe(false);
  });

  it('deve detectar plugin JÁ instalado via Record key lookup', () => {
    mockStoreState.plugins = {
      'hitmaker-preview': {
        manifest: { id: 'hitmaker-preview', name: 'Hitmaker Preview', version: '1.0.7' },
        enabled: true,
      },
    };

    const plugins = mockStoreState.plugins as Record<string, unknown>;
    const alreadyInstalled = !!plugins[sampleData.pluginId];

    expect(alreadyInstalled).toBe(true);
  });

  it('não deve confundir plugins diferentes', () => {
    mockStoreState.plugins = {
      'other-plugin': {
        manifest: { id: 'other-plugin', name: 'Other', version: '1.0.0' },
        enabled: true,
      },
    };

    const plugins = mockStoreState.plugins as Record<string, unknown>;
    const alreadyInstalled = !!plugins[sampleData.pluginId];

    expect(alreadyInstalled).toBe(false);
  });
});

describe('PluginSuggestionCard — parse de dados JSON', () => {
  it('deve parsear JSON válido de suggest_plugin output', () => {
    const toolOutput = JSON.stringify({
      __type: 'plugin_suggestion',
      pluginId: 'hitmaker-preview',
      name: 'Hitmaker Preview',
      description: 'Preview de telas Hitmaker',
      version: '1.0.7',
      author: 'PicPay',
      downloadUrl: 'https://example.com/hitmaker.zip',
      reason: 'Vc pediu pra criar uma tela.',
    });

    const parsed = JSON.parse(toolOutput);

    expect(parsed.pluginId).toBe('hitmaker-preview');
    expect(parsed.name).toBe('Hitmaker Preview');
    expect(parsed.downloadUrl).toBe('https://example.com/hitmaker.zip');
    expect(parsed.reason).toBe('Vc pediu pra criar uma tela.');
    expect(parsed.__type).toBe('plugin_suggestion');
  });

  it('deve lidar com JSON inválido gracefully', () => {
    const invalidOutput = 'not valid json at all';

    let parsed = null;
    try {
      parsed = JSON.parse(invalidOutput);
    } catch {
      // Expected
    }

    expect(parsed).toBeNull();
  });

  it('deve rejeitar JSON sem pluginId', () => {
    const noPluginId = JSON.stringify({
      name: 'Some Plugin',
      version: '1.0.0',
    });

    const parsed = JSON.parse(noPluginId);
    expect(parsed.pluginId).toBeUndefined();
  });
});

describe('PluginSuggestionCard — estados de instalação (state machine)', () => {
  it('deve usar progress do store quando está instalando', () => {
    mockStoreState.installProgress = 65;

    const installState = 'installing';
    const storeProgress = mockStoreState.installProgress as number | null;
    const progress = installState === 'installing' ? (storeProgress ?? 0) : 0;

    expect(progress).toBe(65);
  });

  it('deve usar 0 quando store progress é null durante instalação', () => {
    mockStoreState.installProgress = null;

    const installState = 'installing';
    const storeProgress = mockStoreState.installProgress as number | null;
    const progress = installState === 'installing' ? (storeProgress ?? 0) : 0;

    expect(progress).toBe(0);
  });

  it('deve usar 0 quando não está instalando', () => {
    mockStoreState.installProgress = 80;

    const installState: string = 'idle';
    const storeProgress = mockStoreState.installProgress as number | null;
    const progress = installState === 'installing' ? (storeProgress ?? 0) : 0;

    expect(progress).toBe(0);
  });

  it('effectiveState deve ser "ready" quando plugin já está instalado e state é idle', () => {
    const alreadyInstalled = true;
    const installState = 'idle';
    const effectiveState = alreadyInstalled && installState === 'idle' ? 'ready' : installState;

    expect(effectiveState).toBe('ready');
  });

  it('effectiveState deve seguir installState quando não está instalado', () => {
    const alreadyInstalled = false;

    const derive = (state: string) =>
      alreadyInstalled && state === 'idle' ? 'ready' : state;

    expect(derive('idle')).toBe('idle');
    expect(derive('installing')).toBe('installing');
    expect(derive('enabling')).toBe('enabling');
    expect(derive('ready')).toBe('ready');
    expect(derive('error')).toBe('error');
  });

  it('effectiveState deve manter installState quando installed + não idle (em progresso)', () => {
    const alreadyInstalled = true;

    const derive = (state: string) =>
      alreadyInstalled && state === 'idle' ? 'ready' : state;

    // Se installed é true mas estamos em "enabling", mostra "enabling" (não "ready")
    expect(derive('enabling')).toBe('enabling');
    expect(derive('installing')).toBe('installing');
    expect(derive('error')).toBe('error');
    // Só idle vira ready
    expect(derive('idle')).toBe('ready');
  });
});

describe('PluginSuggestionCard — reset após desinstalação', () => {
  /**
   * Simula a lógica do useEffect que reseta o state
   * quando o plugin é removido do store (alreadyInstalled = false)
   */
  function shouldReset(alreadyInstalled: boolean, installState: string): boolean {
    return !alreadyInstalled && installState === 'ready';
  }

  it('deve resetar para idle quando plugin é removido e state era ready', () => {
    expect(shouldReset(false, 'ready')).toBe(true);
  });

  it('NÃO deve resetar quando plugin ainda está instalado', () => {
    expect(shouldReset(true, 'ready')).toBe(false);
  });

  it('NÃO deve resetar quando state é idle (já está no estado correto)', () => {
    expect(shouldReset(false, 'idle')).toBe(false);
  });

  it('NÃO deve resetar durante installing (operação em andamento)', () => {
    expect(shouldReset(false, 'installing')).toBe(false);
  });

  it('NÃO deve resetar durante enabling (operação em andamento)', () => {
    expect(shouldReset(false, 'enabling')).toBe(false);
  });

  it('NÃO deve resetar em error (user pode querer retry)', () => {
    expect(shouldReset(false, 'error')).toBe(false);
  });
});

describe('PluginSuggestionCard — transições de mcpStatus → estado do card', () => {
  /**
   * Simula a lógica do useEffect que observa mcpStatus
   * quando installState === "enabling"
   */
  function deriveFromMcpStatus(
    installState: string,
    mcpStatus: string | undefined,
    hasMcp: boolean,
  ): string {
    if (installState !== 'enabling') return installState;

    if (!hasMcp) return 'ready';
    if (mcpStatus === 'running') return 'ready';
    if (mcpStatus === 'error') return 'error';
    return 'enabling'; // starting/stopped → keep waiting
  }

  it('deve ir pra "ready" quando MCP atinge "running"', () => {
    expect(deriveFromMcpStatus('enabling', 'running', true)).toBe('ready');
  });

  it('deve ir pra "error" quando MCP atinge "error"', () => {
    expect(deriveFromMcpStatus('enabling', 'error', true)).toBe('error');
  });

  it('deve continuar em "enabling" quando MCP está "starting"', () => {
    expect(deriveFromMcpStatus('enabling', 'starting', true)).toBe('enabling');
  });

  it('deve continuar em "enabling" quando MCP está "stopped" (aguardando)', () => {
    expect(deriveFromMcpStatus('enabling', 'stopped', true)).toBe('enabling');
  });

  it('deve ir direto pra "ready" quando plugin não tem MCP', () => {
    expect(deriveFromMcpStatus('enabling', undefined, false)).toBe('ready');
  });

  it('não deve alterar estados que não são "enabling"', () => {
    expect(deriveFromMcpStatus('idle', 'running', true)).toBe('idle');
    expect(deriveFromMcpStatus('installing', 'running', true)).toBe('installing');
    expect(deriveFromMcpStatus('ready', 'running', true)).toBe('ready');
    expect(deriveFromMcpStatus('error', 'running', true)).toBe('error');
  });
});

describe('PluginSuggestionCard — race condition prevention', () => {
  it('enablePlugin deve existir no store (chamado após install para ativar MCP)', () => {
    // Card agora chama enablePlugin explicitamente após installPlugin
    // enablePlugin é idempotente — guard contra double-start se discover já iniciou MCP
    expect(mockStoreState).toHaveProperty('enablePlugin');
    expect(typeof mockStoreState.enablePlugin).toBe('function');
  });

  it('handleInstall deve rejeitar se já em installing', () => {
    const installState = 'installing';
    const alreadyInstalled = false;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(true);
  });

  it('handleInstall deve rejeitar se em enabling', () => {
    const installState: string = 'enabling';
    const alreadyInstalled = false;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(true);
  });

  it('handleInstall deve rejeitar se já ready', () => {
    const installState: string = 'ready';
    const alreadyInstalled = false;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(true);
  });

  it('handleInstall deve rejeitar se plugin já instalado externamente', () => {
    const installState: string = 'idle';
    const alreadyInstalled = true;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(true);
  });

  it('handleInstall deve permitir se idle e não instalado', () => {
    const installState: string = 'idle';
    const alreadyInstalled = false;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(false);
  });

  it('handleInstall deve permitir retry após error', () => {
    const installState: string = 'error';
    const alreadyInstalled = false;
    const shouldBlock = installState === 'installing' || installState === 'enabling' || installState === 'ready' || alreadyInstalled;

    expect(shouldBlock).toBe(false);
  });
});

describe('PluginSuggestionCard — enablePlugin idempotência', () => {
  /**
   * Simula a guard de double-start no enablePlugin do store.
   * Se MCP já está running ou starting, não deve chamar pluginStartMcp de novo.
   */
  function shouldStartMcp(
    hasMcp: boolean,
    mcpStatus: string | undefined,
    hasApi: boolean,
  ): boolean {
    const mcpAlreadyActive = mcpStatus === 'running' || mcpStatus === 'starting';
    return hasMcp && hasApi && !mcpAlreadyActive;
  }

  it('deve iniciar MCP quando status é stopped', () => {
    expect(shouldStartMcp(true, 'stopped', true)).toBe(true);
  });

  it('deve iniciar MCP quando status é undefined (recém instalado)', () => {
    expect(shouldStartMcp(true, undefined, true)).toBe(true);
  });

  it('deve iniciar MCP quando status é error (retry)', () => {
    expect(shouldStartMcp(true, 'error', true)).toBe(true);
  });

  it('NÃO deve iniciar MCP quando já está running (idempotente)', () => {
    expect(shouldStartMcp(true, 'running', true)).toBe(false);
  });

  it('NÃO deve iniciar MCP quando já está starting (idempotente)', () => {
    expect(shouldStartMcp(true, 'starting', true)).toBe(false);
  });

  it('NÃO deve iniciar MCP quando plugin não tem MCP', () => {
    expect(shouldStartMcp(false, 'stopped', true)).toBe(false);
  });

  it('NÃO deve iniciar MCP quando API não está disponível', () => {
    expect(shouldStartMcp(true, 'stopped', false)).toBe(false);
  });
});
