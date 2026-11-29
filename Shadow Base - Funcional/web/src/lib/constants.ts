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

/** Fallback com modelos padrão caso bridge não esteja disponível */
const FALLBACK_MODELS: AvailableModel[] = [
  {
    id: 'ollama/llama3.2',
    label: 'Llama 3.2 (Ollama)',
    description: 'Modelo local via Ollama',
    thinking: false,
  },
  {
    id: 'openrouter_free/llama-3.2-3b',
    label: 'Llama 3.2 3B (OpenRouter Free)',
    description: 'Modelo gratuito via OpenRouter',
    thinking: false,
  },
  {
    id: 'openrouter_free/qwen2.5-coder-7b',
    label: 'Qwen 2.5 Coder 7B (OpenRouter Free)',
    description: 'Modelo de código gratuito via OpenRouter',
    thinking: true,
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
