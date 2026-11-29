/**
 * Constantes compartilhadas da aplicação.
 */

import { getActiveBridge } from '@/store/providerStore';

/** Modelo disponível no provider */
export interface AvailableModel {
  id: string;
  label: string;
  description: string;
  thinking?: boolean;
}

/**
 * Modelos estáticos de fallback do Wolf (github-copilot).
 * Usados quando a bridge ainda não está inicializada.
 */
const FALLBACK_MODELS: AvailableModel[] = [
  {
    id: "github-copilot/claude-opus-4.6",
    label: "Claude Opus 4.6",
    description: "Modelo mais capaz, com thinking",
    thinking: true,
  },
  {
    id: "github-copilot/claude-sonnet-4.6",
    label: "Claude Sonnet 4.6",
    description: "Equilíbrio entre velocidade e qualidade",
    thinking: false,
  },
  {
    id: "github-copilot/claude-haiku-4.5",
    label: "Claude Haiku 4.5",
    description: "Mais rápido, para tarefas simples",
    thinking: false,
  },
];

/**
 * @deprecated Prefira getAvailableModels() para obter modelos dinamicamente via bridge.
 */
export const AVAILABLE_MODELS: AvailableModel[] = FALLBACK_MODELS;

/**
 * Retorna os modelos disponíveis via bridge ativa, com fallback para FALLBACK_MODELS.
 * Use esta função em componentes para obter a lista correta independente do provider.
 */
export function getAvailableModels(): AvailableModel[] {
  const bridge = getActiveBridge();
  if (!bridge) return FALLBACK_MODELS;

  const models = bridge.models.getAll();
  // Se o bridge existe mas ainda não carregou modelos, usar fallback
  if (models.length === 0) return FALLBACK_MODELS;

  return models.map((m) => ({
    id: m.id,
    label: m.displayName,
    description: m.description ?? '',
    thinking: m.supportsThinking,
  }));
}

/**
 * Retorna o modelo padrão do provider ativo via bridge.
 * Retorna undefined se não há modelos disponíveis.
 */
export function getDefaultModelId(): string | undefined {
  const bridge = getActiveBridge();
  if (!bridge) return undefined;
  return bridge.models.getDefault()?.id;
}
