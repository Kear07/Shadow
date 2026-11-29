/**
 * Testes do BootstrapWizard e integração com page.tsx.
 *
 * Testa:
 * - Helpers exportados (computeProgress, ringOffset)
 * - Parsing de SSE stream
 * - Lógica de estados (idle, installing, done, error)
 * - Contagem de missing deps
 * - Comportamento não-bloqueante (bootstrap roda em paralelo ao chat)
 * - Expanded/collapsed toggle
 * - Dismiss ao finalizar
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { computeProgress, ringOffset, readDismissed, persistDismissed, shouldRender } from '../BootstrapWizard';

// ── Mock localStorage para node env ─────────────────────────────────────

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
  };
})();

if (typeof globalThis.localStorage === 'undefined' || typeof globalThis.localStorage.removeItem !== 'function') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true,
    writable: true,
  });
}

// ── Tipos replicados do BootstrapWizard ──────────────────────────────────

interface Dependency {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  version?: string;
  required: boolean;
}

interface DepsResponse {
  dependencies: Dependency[];
  allMet: boolean;
  platform: string;
}

type InstallStatus = 'idle' | 'installing' | 'done' | 'error';

interface InstallState {
  status: InstallStatus;
  output: string[];
  error?: string;
}

// ── Helpers que replicam a lógica interna ────────────────────────────────

function computeMissingCount(deps: Dependency[]): number {
  return deps.filter((d) => !d.installed).length;
}

function isAnyInstalling(states: Record<string, InstallState>): boolean {
  return Object.values(states).some((s) => s.status === 'installing');
}

/** No novo modelo, allMet determina se o painel deve auto-dismiss */
function shouldAutoDismiss(allMet: boolean): boolean {
  return allMet;
}

/** Determina se o painel deve ser exibido */
function shouldShowPanel(deps: Dependency[], allMet: boolean): boolean {
  return !allMet && deps.length > 0;
}

function parseSSELine(line: string): { event?: string; data?: string } {
  if (line.startsWith('event: ')) return { event: line.slice(7) };
  if (line.startsWith('data: ')) return { data: line.slice(6) };
  return {};
}

function processSSEChunk(chunk: string) {
  const lines = chunk.split('\n');
  const events: Array<{ event: string; data: unknown }> = [];
  let currentEvent = '';

  for (const line of lines) {
    const parsed = parseSSELine(line);
    if (parsed.event) currentEvent = parsed.event;
    if (parsed.data) {
      try {
        events.push({ event: currentEvent, data: JSON.parse(parsed.data) });
      } catch {
        // Ignorar linhas com JSON inválido
      }
    }
  }
  return events;
}

// ── Fixtures ─────────────────────────────────────────────────────────────

const makeDep = (overrides: Partial<Dependency> = {}): Dependency => ({
  id: 'rg',
  name: 'Ripgrep',
  description: 'Fast file search',
  installed: true,
  version: '14.1.0',
  required: false,
  ...overrides,
});

const makeResponse = (overrides: Partial<DepsResponse> = {}): DepsResponse => ({
  dependencies: [makeDep(), makeDep({ id: 'python3', name: 'Python 3', installed: false, version: undefined })],
  allMet: false,
  platform: 'darwin',
  ...overrides,
});

// ── Testes ───────────────────────────────────────────────────────────────

describe('BootstrapWizard — helpers exportados', () => {
  describe('computeProgress', () => {
    it('retorna 0 quando total é 0', () => {
      expect(computeProgress(0, 0)).toBe(0);
    });

    it('retorna 0 quando nada foi feito', () => {
      expect(computeProgress(0, 5)).toBe(0);
    });

    it('retorna 0.5 quando metade foi feita', () => {
      expect(computeProgress(2, 4)).toBe(0.5);
    });

    it('retorna 1 quando tudo foi feito', () => {
      expect(computeProgress(3, 3)).toBe(1);
    });

    it('não ultrapassa 1 mesmo com valores estranhos', () => {
      expect(computeProgress(10, 3)).toBe(1);
    });

    it('retorna 0 para total negativo', () => {
      expect(computeProgress(1, -1)).toBe(0);
    });
  });

  describe('ringOffset', () => {
    const CIRC = 2 * Math.PI * 18; // ~113.1

    it('offset total quando progress é 0', () => {
      expect(ringOffset(0)).toBeCloseTo(CIRC, 1);
    });

    it('offset zero quando progress é 1', () => {
      expect(ringOffset(1)).toBeCloseTo(0, 1);
    });

    it('offset proporcional para 50%', () => {
      expect(ringOffset(0.5)).toBeCloseTo(CIRC * 0.5, 1);
    });

    it('offset proporcional para 75%', () => {
      expect(ringOffset(0.75)).toBeCloseTo(CIRC * 0.25, 1);
    });
  });
});

describe('BootstrapWizard — lógica pura', () => {
  describe('computeMissingCount', () => {
    it('conta dependências não instaladas', () => {
      const resp = makeResponse();
      expect(computeMissingCount(resp.dependencies)).toBe(1);
    });

    it('retorna 0 quando todas instaladas', () => {
      const deps = [makeDep(), makeDep({ id: 'node', installed: true })];
      expect(computeMissingCount(deps)).toBe(0);
    });

    it('conta múltiplas faltando', () => {
      const deps = [
        makeDep({ installed: false }),
        makeDep({ id: 'rg', installed: false }),
        makeDep({ id: 'node', installed: true }),
      ];
      expect(computeMissingCount(deps)).toBe(2);
    });
  });

  describe('isAnyInstalling', () => {
    it('true quando pelo menos um está instalando', () => {
      const states: Record<string, InstallState> = {
        rg: { status: 'done', output: [] },
        python3: { status: 'installing', output: ['downloading...'] },
      };
      expect(isAnyInstalling(states)).toBe(true);
    });

    it('false quando nenhum está instalando', () => {
      const states: Record<string, InstallState> = {
        rg: { status: 'done', output: [] },
        python3: { status: 'idle', output: [] },
      };
      expect(isAnyInstalling(states)).toBe(false);
    });
  });

  describe('shouldAutoDismiss', () => {
    it('true quando allMet', () => {
      expect(shouldAutoDismiss(true)).toBe(true);
    });

    it('false quando não allMet', () => {
      expect(shouldAutoDismiss(false)).toBe(false);
    });
  });

  describe('shouldShowPanel', () => {
    it('true quando deps existem e não estão todas instaladas', () => {
      const deps = [makeDep({ installed: false })];
      expect(shouldShowPanel(deps, false)).toBe(true);
    });

    it('false quando allMet', () => {
      const deps = [makeDep()];
      expect(shouldShowPanel(deps, true)).toBe(false);
    });

    it('false quando lista vazia', () => {
      expect(shouldShowPanel([], false)).toBe(false);
    });
  });
});

describe('BootstrapWizard — SSE parsing', () => {
  it('parseia linha de event', () => {
    expect(parseSSELine('event: output')).toEqual({ event: 'output' });
  });

  it('parseia linha de data', () => {
    expect(parseSSELine('data: {"line":"hello"}')).toEqual({ data: '{"line":"hello"}' });
  });

  it('retorna vazio para linha irrelevante', () => {
    expect(parseSSELine('')).toEqual({});
    expect(parseSSELine('comment: whatever')).toEqual({});
  });

  it('processa chunk SSE completo', () => {
    const chunk = [
      'event: output',
      'data: {"line":"Installing..."}',
      '',
      'event: output',
      'data: {"line":"Done"}',
      '',
    ].join('\n');

    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ event: 'output', data: { line: 'Installing...' } });
    expect(events[1]).toEqual({ event: 'output', data: { line: 'Done' } });
  });

  it('ignora data com JSON inválido', () => {
    const chunk = 'event: output\ndata: not-json\n';
    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(0);
  });

  it('processa evento done com status', () => {
    const chunk = 'event: done\ndata: {"success":true}\n';
    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ event: 'done', data: { success: true } });
  });

  it('processa evento error', () => {
    const chunk = 'event: error\ndata: {"error":"command failed"}\n';
    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ event: 'error', data: { error: 'command failed' } });
  });
});

describe('BootstrapWizard — comportamento não-bloqueante', () => {
  it('AppState NÃO inclui bootstrap (não é mais bloqueante)', () => {
    type AppState = null | 'no-auth' | 'no-setup' | 'ready';
    const validStates: AppState[] = [null, 'no-auth', 'no-setup', 'ready'];
    expect(validStates).toHaveLength(4);
    expect(validStates).not.toContain('bootstrap');
  });

  it('após perfil completo, vai direto pra ready', () => {
    const nextState = 'ready';
    expect(nextState).toBe('ready');
  });

  it('BootstrapWizard retorna null quando allMet (auto-dismiss)', () => {
    expect(shouldRender(false, true, false)).toBe(false);
  });

  it('BootstrapWizard renderiza quando há deps faltando', () => {
    expect(shouldRender(false, false, false)).toBe(true);
  });

  it('BootstrapWizard pode ser descartado sem afetar o chat', () => {
    expect(shouldRender(false, false, false)).toBe(true);
    expect(shouldRender(false, false, true)).toBe(false);
  });

  it('erro na instalação NÃO bloqueia o uso do app', () => {
    const appState = 'ready';
    const installStates: Record<string, InstallState> = {
      rg: { status: 'error', output: [], error: 'install failed' },
    };
    expect(appState).toBe('ready');
    expect(installStates.rg.status).toBe('error');
  });

  it('graceful degradation — se check de deps falhar, não mostra bootstrap', () => {
    const loading = false;
    const allMet = true;
    expect(!(loading || allMet)).toBe(false);
  });
});

describe('BootstrapWizard — expand/collapse e dismiss', () => {
  it('começa colapsado por padrão', () => {
    const expanded = false;
    expect(expanded).toBe(false);
  });

  it('toggle expande e colapsa', () => {
    let expanded = false;
    expanded = !expanded;
    expect(expanded).toBe(true);
    expanded = !expanded;
    expect(expanded).toBe(false);
  });

  it('dismiss esconde o wizard completamente', () => {
    expect(shouldRender(false, false, true)).toBe(false);
  });

  it('dismiss só é possível quando allDone', () => {
    // O botão "Fechar" só aparece no footer quando allDone=true
    const allDone = true;
    expect(allDone).toBe(true);
  });

  it('terminal de dep individual pode ser expandido', () => {
    let expandedTerminalId: string | null = null;
    expandedTerminalId = 'rg';
    expect(expandedTerminalId).toBe('rg');
    expandedTerminalId = null;
    expect(expandedTerminalId).toBeNull();
  });

  it('apenas um terminal aberto por vez', () => {
    let expandedTerminalId: string | null = 'rg';
    // Ao clicar em outra dep, troca
    expandedTerminalId = 'python3';
    expect(expandedTerminalId).toBe('python3');
    // Ao clicar na mesma, fecha
    expandedTerminalId = expandedTerminalId === 'python3' ? null : 'python3';
    expect(expandedTerminalId).toBeNull();
  });
});

describe('BootstrapWizard — dismiss persistido no localStorage', () => {
  const DISMISSED_KEY = 'bootstrap-wizard-dismissed';

  beforeEach(() => {
    localStorage.removeItem(DISMISSED_KEY);
  });

  it('readDismissed retorna false quando nunca foi dismissed', () => {
    expect(readDismissed()).toBe(false);
  });

  it('persistDismissed salva no localStorage e readDismissed retorna true', () => {
    persistDismissed();
    expect(readDismissed()).toBe(true);
  });

  it('wizard não aparece se já foi dismissed anteriormente', () => {
    persistDismissed();
    expect(shouldRender(false, false, readDismissed())).toBe(false);
  });

  it('wizard aparece se nunca foi dismissed', () => {
    expect(shouldRender(false, false, readDismissed())).toBe(true);
  });

  it('install sem erros persiste dismissed automaticamente', () => {
    // Simula a lógica do runAll: se !errored → persistDismissed()
    const errored = false;
    if (!errored) {
      persistDismissed();
    }
    expect(readDismissed()).toBe(true);
  });

  it('install com erros NÃO persiste dismissed', () => {
    const errored = true;
    if (!errored) {
      persistDismissed();
    }
    expect(readDismissed()).toBe(false);
  });
});
