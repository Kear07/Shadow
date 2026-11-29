/**
 * Wolf SessionBridge — listagem, deleção e rename de sessões via API HTTP do ghost-server.
 *
 * Extrai a lógica que estava espalhada no chatStore (fetch direto a :4080).
 */

import type { SessionBridge, SessionListItem } from '@shadow/shared';

// ─── Wire types (JSON format from ghost-server Go) ───────────────────────────

/** Wire representation of a session returned by ghost-server */
interface WolfSessionWire {
  id: string;
  title?: string;
  time?: { created: number; updated: number };
  parentID?: string;
  forkSourceID?: string;
  forkMessageID?: string;
  providerID?: string;
  modelID?: string;
  variant?: string;
  agentConfig?: string;
  toolCallId?: string;
  agents?: Array<{ agentId: string; role: string }>;
}

/** Converte wire format (Go casing) → SessionListItem (frontend casing) */
function wireToSessionListItem(s: WolfSessionWire): SessionListItem {
  return {
    id: s.id,
    title: s.title ?? 'Sessão',
    createdAt: s.time?.created ?? 0,
    updatedAt: s.time?.updated ?? s.time?.created ?? 0,
    parentId: s.parentID || undefined,
    forkSourceId: s.forkSourceID || undefined,
    forkMessageId: s.forkMessageID || undefined,
    providerID: s.providerID || undefined,
    modelID: s.modelID || undefined,
    variant: s.variant || undefined,
    agentConfig: s.agentConfig || undefined,
    toolCallId: s.toolCallId || undefined,
    agents: s.agents?.length
      ? s.agents.map((a) => ({ agentId: a.agentId, role: a.role, joinedAt: 0 }))
      : undefined,
  };
}

export class WolfSessionBridge implements SessionBridge {
  constructor(
    private readonly baseUrl: string,
    private readonly directory: string = '.',
  ) {}

  private getHeaders(): Record<string, string> {
    return {
      'x-opencode-directory': encodeURIComponent(this.directory),
    };
  }

  async list(): Promise<SessionListItem[]> {
    const res = await fetch(`${this.baseUrl}/session`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Falha ao listar sessões: ${res.status} ${res.statusText}`);
    }
    const data = await res.json() as WolfSessionWire[];
    return (data || []).map(wireToSessionListItem);
  }

  async delete(sessionId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/session/${sessionId}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Falha ao deletar sessão: ${res.status} ${res.statusText}`);
    }
  }

  async rename(sessionId: string, title: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/session/${sessionId}`, {
      method: 'PATCH',
      headers: { ...this.getHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) {
      throw new Error(`Falha ao renomear sessão: ${res.status} ${res.statusText}`);
    }
  }

  async deleteMessage(sessionId: string, messageId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/session/${sessionId}/message/${messageId}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Falha ao deletar mensagem: ${res.status} ${res.statusText}`);
    }
  }

  async fork(sessionId: string, messageId: string): Promise<SessionListItem> {
    const res = await fetch(`${this.baseUrl}/session/${sessionId}/fork`, {
      method: 'POST',
      headers: { ...this.getHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Falha ao derivar conversa: ${res.status} ${body}`);
    }
    const s = await res.json() as WolfSessionWire;
    return wireToSessionListItem(s);
  }
}
