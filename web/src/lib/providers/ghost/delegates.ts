/**
 * Wolf DelegateBridge — aceitar/inline/descartar propostas de delegação via API do ghost-server.
 */

import type { DelegateBridge } from '@shadow/shared';

export class WolfDelegateBridge implements DelegateBridge {
  constructor(
    private readonly baseUrl: string,
    private readonly defaultDirectory: string = '.',
  ) {}

  private getHeaders(): Record<string, string> {
    return {
      'x-opencode-directory': encodeURIComponent(this.defaultDirectory),
      'Accept': 'application/json',
    };
  }

  private async sendAction(requestId: string, action: string, directory?: string): Promise<void> {
    const params = directory ? `?directory=${encodeURIComponent(directory)}` : '';
    const res = await fetch(`${this.baseUrl}/delegate/${requestId}/${action}${params}`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      const errorBody = await res.text().catch(() => 'sem detalhes');
      throw new Error(`Falha ao ${action} delegação (${res.status}): ${errorBody}`);
    }
  }

  async accept(requestId: string, directory?: string): Promise<void> {
    return this.sendAction(requestId, 'accept', directory);
  }

  async inline(requestId: string, directory?: string): Promise<void> {
    return this.sendAction(requestId, 'inline', directory);
  }

  async discard(requestId: string, directory?: string): Promise<void> {
    return this.sendAction(requestId, 'discard', directory);
  }
}
