/**
 * GhostBridge — implementação do ProviderBridge para o ghost-server.
 *
 * Agrega todos os sub-bridges (sessions, questions, mcp, config, skills, auth, prompt)
 * e expõe a interface ProviderBridge unificada para o resto da aplicação.
 */

import type {
  ProviderBridge,
  ProviderCapabilities,
  ProviderSettingsTab,
  AIProvider,
  AIStreamCallbacks,
  ModelRegistry,
  McpBridge,
  SessionBridge,
  QuestionBridge,
  DelegateBridge,
  ProviderConfigBridge,
  AuthBridge,
  PromptContributions,
} from '@shadow/shared';

import { GhostProvider } from '../ghost-provider';
import { WolfModelRegistry } from './models';
import { WolfSessionBridge } from './sessions';
import { WolfQuestionBridge } from './questions';
import { WolfDelegateBridge } from './delegates';
import { WolfMcpBridge } from './mcp';
import { WolfConfigBridge } from './config';
import { WolfAuthBridge } from './auth';
import { WolfPromptContributions } from './prompt';

interface GhostBridgeConfig {
  baseUrl?: string;
  directory?: string;
}

// IMPORTANTE: usar `process.env.NEXT_PUBLIC_*` sem optional chaining nem guard
// de typeof. O Turbopack/Webpack DefinePlugin substitui APENAS o padrão exato
// `process.env.NEXT_PUBLIC_X` (MemberExpression). Com optional chaining
// (`process.env?.X`) o inlining não acontece e o fallback é usado no browser.
const DEFAULT_BASE_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

const DEFAULT_DIRECTORY =
  process.env.NEXT_PUBLIC_PROJECT_DIR || '.';

export class GhostBridge implements ProviderBridge {
  readonly id = 'ghost';
  readonly displayName = 'Shadow';
  readonly description = 'Backend AI via ghost-server com GitHub Copilot';

  readonly ai: AIProvider;
  readonly models: ModelRegistry;
  readonly mcp: McpBridge;
  readonly sessions: SessionBridge;
  readonly questions: QuestionBridge;
  readonly delegates: DelegateBridge;
  readonly config: ProviderConfigBridge;
  readonly auth: AuthBridge;
  readonly prompt: PromptContributions;

  readonly capabilities: ProviderCapabilities = {
    supportsMcp: true,
    supportsAuth: true,
    supportsThinking: true,
    supportsSessionCompact: true,
  };

  constructor(bridgeConfig?: GhostBridgeConfig) {
    const baseUrl = bridgeConfig?.baseUrl ?? DEFAULT_BASE_URL;
    const directory = bridgeConfig?.directory ?? DEFAULT_DIRECTORY;

    this.models = new WolfModelRegistry();
    this.ai = new GhostProvider({ baseUrl, directory });
    // Inject model registry into provider to avoid circular dependency
    // (ghost-provider → constants → providerStore → bridge → ghost-provider)
    (this.ai as GhostProvider).setModelRegistry(this.models as WolfModelRegistry);
    this.sessions = new WolfSessionBridge(baseUrl, directory);
    this.questions = new WolfQuestionBridge(baseUrl, directory);
    this.delegates = new WolfDelegateBridge(baseUrl, directory);
    this.mcp = new WolfMcpBridge(baseUrl);
    this.config = new WolfConfigBridge(baseUrl);
    this.auth = new WolfAuthBridge();
    this.prompt = new WolfPromptContributions(this.models);
  }

  getSettingsTabs(): ProviderSettingsTab[] {
    // Retorna a aba de configurações específica do Wolf.
    // O componente é carregado via lazy import para evitar dependência circular
    // bridge → componentes React. O SettingsDialog usa React.lazy ou cast para React.ComponentType.
    return [
      {
        id: 'ghost',
        label: 'Shadow',
        iconName: 'Shield',
        // Lazy import para evitar import circular (lib → components)
        component: () => import('@/components/settings/providers/ghost/GhostTab').then((m) => ({ default: m.GhostTab })),
      },
    ];
  }

  setGlobalCallbacks(callbacks: Partial<AIStreamCallbacks>): void {
    this.ai.setGlobalCallbacks?.(callbacks);
  }

  /**
   * Inicializa o bridge: verifica saúde do backend e inicia SSE listener.
   *
   * O provider interno (GhostProvider) é o ÚNICO ponto de SSE da aplicação.
   * Toda comunicação AI (streaming, sessões, callbacks) passa por bridge.ai.
   */
  async initialize(): Promise<boolean> {
    // Usar referência concreta para acessar maxRetries do GhostProvider
    const provider = this.ai as GhostProvider;
    const ok = await provider.initialize(12);
    if (!ok) {
      console.warn('[GhostBridge] Backend não acessível');
      return false;
    }

    // Carregar auth status e modelos antes de retornar.
    // Isso garante que getAll()/getDefault() funcionem corretamente após initialize().
    try {
      await (this.models as WolfModelRegistry).refreshAuth();
    } catch {
      // Falha silenciosa — mostra todos os modelos como fallback permissivo
      console.warn('[GhostBridge] Falha ao carregar auth/modelos, usando fallback');
    }

    return true;
  }

  destroy(): void {
    this.ai.destroy();
  }
}
