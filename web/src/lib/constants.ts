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
 * Providers que existem no produto: Ollama (local) e OpenRouter Free.
 * Qualquer outro id vindo do backend é ignorado pela UI.
 */
export const SUPPORTED_PROVIDERS = ['ollama', 'openrouter_free'] as const;

/** Extrai o provider de um id composto ("provider/modelo"). */
export function providerOfModel(modelId: string): string {
  const slash = modelId.indexOf('/');
  return slash >= 0 ? modelId.slice(0, slash) : modelId;
}

/**
 * @deprecated Sem modelos estáticos. Use getAvailableModels().
 */
export const AVAILABLE_MODELS: AvailableModel[] = [];

/**
 * Retorna os modelos disponíveis via bridge ativa.
 *
 * Sem fallback estático: quando o bridge não carregou modelos (Ollama parado,
 * OpenRouter sem chave), a lista volta vazia e a UI mostra o estado vazio.
 */
export function getAvailableModels(): AvailableModel[] {
  const bridge = getActiveBridge();
  if (!bridge) return [];
  return bridge.models
    .getAll()
    .filter((m) => (SUPPORTED_PROVIDERS as readonly string[]).includes(providerOfModel(m.id)))
    .map((m) => ({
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
