/**
 * Wolf QuestionBridge — responder/rejeitar perguntas interativas via API do ghost-server.
 *
 * Extrai a lógica que estava no chatStore (fetch direto a :4080/question/:id).
 */

import type { QuestionBridge } from '@shadow/shared';

export class WolfQuestionBridge implements QuestionBridge {
  constructor(
    private readonly baseUrl: string,
    private readonly defaultDirectory: string = '.',
  ) {}

  private getHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      'x-opencode-directory': encodeURIComponent(this.defaultDirectory),
      ...extra,
    };
  }

  async answer(questionId: string, answers: string[][], directory?: string): Promise<void> {
    const params = directory ? `?directory=${encodeURIComponent(directory)}` : '';
    const res = await fetch(`${this.baseUrl}/question/${questionId}/reply${params}`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json', 'Accept': 'application/json' }),
      body: JSON.stringify({ answers }),
    });
    if (!res.ok) {
      const errorBody = await res.text().catch(() => 'sem detalhes');
      throw new Error(`Falha ao responder pergunta (${res.status}): ${errorBody}`);
    }
  }

  async reject(questionId: string, directory?: string): Promise<void> {
    const params = directory ? `?directory=${encodeURIComponent(directory)}` : '';
    const res = await fetch(`${this.baseUrl}/question/${questionId}/reject${params}`, {
      method: 'POST',
      headers: this.getHeaders({ 'Accept': 'application/json' }),
    });
    if (!res.ok) {
      const errorBody = await res.text().catch(() => 'sem detalhes');
      throw new Error(`Falha ao rejeitar pergunta (${res.status}): ${errorBody}`);
    }
  }
}
