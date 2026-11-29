/**
 * ProviderStore — store central para o provider bridge ativo.
 *
 * Gerencia o ciclo de vida do ProviderBridge:
 * - Inicialização do bridge ativo
 * - Troca de provider (requer restart)
 * - Acesso ao bridge de qualquer parte da aplicação
 *
 * NÃO persiste o bridge em si (instâncias não são serializáveis),
 * mas persiste o `activeProviderId` para restaurar entre sessões.
 */

'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ProviderBridge, ProviderInfo, AIProvider } from '@shadow/shared';
import { providerRegistry } from '@/lib/providers/registry';
import { GhostBridge } from '@/lib/providers/ghost/bridge';

// ─── Registro de Providers ────────────────────────────────────────

/** Garante que o Ghost está registrado no registry (idempotente) */
function ensureGhostRegistered(): void {
  if (!providerRegistry.has('ghost')) {
    providerRegistry.register({
      id: 'ghost',
      displayName: 'Shadow',
      description: 'Backend AI via ghost-server com GitHub Copilot',
      factory: () => new GhostBridge(),
    });
  }
}

// Registrar imediatamente ao importar este módulo
ensureGhostRegistered();

// ─── Tipos ────────────────────────────────────────────────────────

interface ProviderStoreState {
  /** ID do provider ativo (persistido) */
  activeProviderId: string;
  /** Instância do bridge ativo (transiente, não serializada) */
  bridge: ProviderBridge | null;
  /** Se o bridge foi inicializado com sucesso */
  ready: boolean;
  /** Erro de inicialização (se houver) */
  error: string | null;

  // ─── Ações ────────────────────────────────────────────────────
  /** Inicializa o bridge para o provider ativo */
  initializeBridge: () => Promise<boolean>;
  /** Retorna o bridge ativo (lança erro se não inicializado) */
  getBridge: () => ProviderBridge;
  /** Retorna o bridge ativo ou null (sem lançar erro) */
  getBridgeOrNull: () => ProviderBridge | null;
  /** Lista providers disponíveis no registry */
  getAvailableProviders: () => ProviderInfo[];
  /** Troca o provider ativo (requer restart da aplicação para ter efeito) */
  setActiveProviderId: (id: string) => void;
  /** Destrói o bridge ativo e libera recursos */
  destroyBridge: () => void;
}

// ─── Singleton do bridge ativo (fora do store para evitar serialização) ───

let _activeBridge: ProviderBridge | null = null;

/** Guard de reentrance: se initializeBridge() já está rodando, retorna a promise existente. */
let _initializingPromise: Promise<boolean> | null = null;

/** H13: Generation counter para evitar que .finally() de um doInit antigo nullifique a promise de um novo. */
let _initGeneration = 0;

// ─── Store ────────────────────────────────────────────────────────

export const useProviderStore = create<ProviderStoreState>()(
  persist(
    (set, get) => ({
      activeProviderId: 'ghost',
      bridge: null,
      ready: false,
      error: null,

      initializeBridge: async () => {
        // Reentrance guard: if already initializing, return the existing promise.
        // Isso evita race conditions quando React Strict Mode (ou HMR) chama
        // initializeBridge() duas vezes quase simultaneamente — a segunda chamada
        // does not destroy the bridge that the first call is still initializing.
        if (_initializingPromise) {
          return _initializingPromise;
        }

        // H13: Incrementar geração para que o .finally() do doInit anterior
        // does not nullify the promise of this newer doInit.
        _initGeneration++;
        const thisGeneration = _initGeneration;

        const doInit = async (): Promise<boolean> => {
          const { activeProviderId } = get();

          // Destruir bridge anterior se existir
          if (_activeBridge) {
            _activeBridge.destroy();
            _activeBridge = null;
          }

          set({ bridge: null, ready: false, error: null });

          try {
            const bridge = providerRegistry.create(activeProviderId);
            _activeBridge = bridge;

            // Expose bridge via state (as reference — not serialized by persist)
            set({ bridge });

            const ok = await bridge.initialize();

            // Guard: se destroyBridge() foi chamado durante o await, o bridge
            // was already destroyed and _activeBridge is null. Do not set ready/error
            // to avoid inconsistent state (ready: true with bridge: null).
            if (_activeBridge !== bridge) {
              return false;
            }

            set({ ready: ok, error: ok ? null : `Provider "${activeProviderId}" não está acessível` });
            return ok;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[ProviderStore] Erro ao inicializar bridge:', msg);

            // Mesmo guard: só setar erro se o bridge ainda é o ativo
            if (_activeBridge) {
              set({ ready: false, error: msg });
            }
            return false;
          }
        };

        _initializingPromise = doInit().finally(() => {
          // H13: Only nullify if no newer doInit has already set a new promise.
          // Sem isso, o .finally() de um init antigo zera o guard de um init em progresso.
          if (thisGeneration === _initGeneration) {
            _initializingPromise = null;
          }
        });

        return _initializingPromise;
      },

      getBridge: () => {
        const bridge = _activeBridge;
        if (!bridge) {
          throw new Error('[ProviderStore] Bridge não inicializado. Chame initializeBridge() primeiro.');
        }
        return bridge;
      },

      getBridgeOrNull: () => _activeBridge,

      getAvailableProviders: () => providerRegistry.getAll(),

      setActiveProviderId: (id: string) => {
        if (!providerRegistry.has(id)) {
          console.error(`[ProviderStore] Provider desconhecido: "${id}"`);
          return;
        }
        set({ activeProviderId: id });
        // Nota: a troca só terá efeito após reinicialização do bridge
        console.log(`[ProviderStore] Provider alterado para "${id}" — reinicie o app para aplicar`);
      },

      destroyBridge: () => {
        _initializingPromise = null;
        if (_activeBridge) {
          _activeBridge.destroy();
          _activeBridge = null;
        }
        set({ bridge: null, ready: false });
      },
    }),
    {
      name: 'shadow-provider',
      // Persistir apenas o ID do provider ativo — o bridge é transiente
      partialize: (state) => ({ activeProviderId: state.activeProviderId }),
      // Migração: activeProviderId legado → 'ghost' (renomeação do provider na v2)
      version: 2,
      migrate: (persistedState: unknown) => {
        const state = persistedState as { activeProviderId?: string };
        if (state.activeProviderId === 'opencode' || state.activeProviderId === 'wolf') {
          state.activeProviderId = 'ghost';
        }
        return state as ProviderStoreState;
      },
    },
  ),
);

/**
 * Retorna o bridge ativo de forma imperativa (sem hook).
 * Útil em funções fora de componentes React (stores, utils).
 *
 * Lazy initialization: se o bridge ainda não foi criado via initializeBridge(),
 * cria uma instância agora usando o activeProviderId persistido no store.
 * Isso garante que answerQuestion(), loadSessions() e outros métodos que dependem
 * do bridge funcionem mesmo que initializeBridge() não tenha sido chamado explicitamente.
 *
 * Nota: não chama bridge.initialize() — a inicialização completa (SSE listener)
 * é gerenciada pelo chatStore via initializeProvider().
 */
export function getActiveBridge(): ProviderBridge | null {
  if (!_activeBridge) {
    // C5: If initializeBridge() is in progress, don't create an orphan bridge
    // que competiria com o que está sendo inicializado. Retorna null — callers
    // already handle missing bridge (getBridgeAI returns null, ensureBridgeAI throws).
    if (_initializingPromise) {
      return null;
    }
    try {
      const { activeProviderId } = useProviderStore.getState();
      _activeBridge = providerRegistry.create(activeProviderId);
    } catch (err) {
      console.error('[ProviderStore] Erro na lazy initialization do bridge:', err);
      return null;
    }
  }
  return _activeBridge;
}

/**
 * Retorna o AIProvider do bridge ativo.
 * Usado pelo chatStore para todas as operações de streaming/sessões/mensagens.
 *
 * Lazy: cria o bridge se não existir (sem inicializar SSE).
 * A inicialização completa (SSE + health check) é feita em initializeBridge().
 */
export function getBridgeAI(): AIProvider | null {
  const bridge = getActiveBridge();
  return bridge?.ai ?? null;
}

/**
 * Retorna o AIProvider do bridge ativo, garantindo que existe.
 * Lança erro se o bridge não puder ser criado.
 */
export function ensureBridgeAI(): AIProvider {
  const ai = getBridgeAI();
  if (!ai) {
    throw new Error('[ProviderStore] Bridge AI não disponível. O provider não foi inicializado.');
  }
  return ai;
}
