/**
 * ProviderRegistry — registro central de providers AI disponíveis.
 *
 * Cada provider se registra com um ID único e uma factory.
 * O providerStore usa o registry para criar a instância ativa.
 */

import type { ProviderInfo, ProviderBridge } from '@shadow/shared';

class ProviderRegistry {
  private providers = new Map<string, ProviderInfo>();

  /** Registra um provider no registry */
  register(info: ProviderInfo): void {
    this.providers.set(info.id, info);
  }

  /** Retorna todos os providers registrados */
  getAll(): ProviderInfo[] {
    return Array.from(this.providers.values());
  }

  /** Retorna um provider por ID */
  getById(id: string): ProviderInfo | undefined {
    return this.providers.get(id);
  }

  /** Cria uma instância do provider pelo ID */
  create(id: string): ProviderBridge {
    const info = this.providers.get(id);
    if (!info) {
      throw new Error(`Provider desconhecido: "${id}". Registrados: ${Array.from(this.providers.keys()).join(', ')}`);
    }
    return info.factory();
  }

  /** Verifica se um provider está registrado */
  has(id: string): boolean {
    return this.providers.has(id);
  }
}

/** Singleton global do registry */
export const providerRegistry = new ProviderRegistry();
