/**
 * @vitest-environment happy-dom
 *
 * Testes do useSessionAgent — hook que resolve um CustomAgent para uma sessão.
 *
 * Caminhos de resolução (em ordem):
 *  1. Server-side pivot (session.agents[]) → lookup no agentStore
 *  2. Legacy agentConfig JSON blob → lookup por agentId/id
 *  3. Ghost agent a partir do agentConfig (fallback de migração)
 *  4. Retorna { agent: undefined, avatarUrl: undefined } para sessões sem agente
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import type { CustomAgent, SessionAgent } from '@shadow/shared';

// ─── Mocks ──────────────────────────────────────────────────────────────

let mockAgents: CustomAgent[] = [];

vi.mock('@/store/agentStore', () => ({
  useAgentStore: (sel: (s: unknown) => unknown) => sel({ agents: mockAgents }),
}));

const mockGetAgentAvatarFromAgent = vi.fn((a: CustomAgent) => `/avatar/${a.id}`);
const mockGetAgentAvatar = vi.fn((role: string) => `/avatar/${role}`);

vi.mock('@/lib/agentAvatars', () => ({
  getAgentAvatarFromAgent: (a: any) => mockGetAgentAvatarFromAgent(a),
  getAgentAvatar: (role: any) => mockGetAgentAvatar(role),
}));

// ─── Helpers ────────────────────────────────────────────────────────────

function makeAgent(overrides: Partial<CustomAgent> & { id: string; name: string }): CustomAgent {
  return {
    role: 'Dev',
    emoji: '🧑‍💻',
    behavior: '',
    skillSlugs: [],
    createdAt: Date.now(),
    ...overrides,
  };
}

function makeSessionAgent(agentId: string): SessionAgent {
  return { agentId, role: 'primary', joinedAt: Date.now() };
}

// ─── Setup / Teardown ───────────────────────────────────────────────────

let useSessionAgent: typeof import('@/hooks/useSessionAgent').useSessionAgent;

beforeEach(async () => {
  vi.resetModules();
  mockAgents = [];
  mockGetAgentAvatarFromAgent.mockClear();
  mockGetAgentAvatar.mockClear();

  // Re-import para cada teste garantir módulo limpo
  const mod = await import('@/hooks/useSessionAgent');
  useSessionAgent = mod.useSessionAgent;
});

afterEach(cleanup);

// ─── Testes ─────────────────────────────────────────────────────────────

describe('useSessionAgent', () => {
  // ── Caso base ─────────────────────────────────────────────────────────

  it('deve retornar agent e avatarUrl undefined quando session é undefined', () => {
    const { result } = renderHook(() => useSessionAgent(undefined));

    expect(result.current.agent).toBeUndefined();
    expect(result.current.avatarUrl).toBeUndefined();
  });

  it('deve retornar undefined para sessão sem agentConfig e sem agents', () => {
    const { result } = renderHook(() => useSessionAgent({}));

    expect(result.current.agent).toBeUndefined();
    expect(result.current.avatarUrl).toBeUndefined();
  });

  // ── Path 1: Server-side pivot (session.agents[]) ─────────────────────

  describe('Path 1 — server-side pivot', () => {
    it('deve resolver agente quando session.agents[0].agentId bate com store', () => {
      const agent = makeAgent({ id: 'agent-1', name: 'DevOps Agent' });
      mockAgents = [agent];

      const session = { agents: [makeSessionAgent('agent-1')] };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBe(agent);
      expect(result.current.avatarUrl).toBe('/avatar/agent-1');
      expect(mockGetAgentAvatarFromAgent).toHaveBeenCalledWith(agent);
    });

    it('deve cair pro Path 2 quando pivot existe mas agente não está no store', () => {
      // Store vazio — agente do pivot não encontrado
      mockAgents = [];

      const config = JSON.stringify({ agentId: 'agent-fallback', name: 'Fallback' });
      const session = {
        agents: [makeSessionAgent('agent-missing')],
        agentConfig: config,
      };

      const { result } = renderHook(() => useSessionAgent(session));

      // Sem agente no store, vai cair no ghost via Path 3
      expect(result.current.agent).toBeDefined();
      expect(result.current.agent!.name).toBe('Fallback');
    });
  });

  // ── Path 2: Legacy agentConfig JSON blob ──────────────────────────────

  describe('Path 2 — legacy agentConfig', () => {
    it('deve resolver agente via agentConfig.agentId encontrado no store', () => {
      const agent = makeAgent({ id: 'legacy-1', name: 'Legacy Agent' });
      mockAgents = [agent];

      const session = {
        agentConfig: JSON.stringify({ agentId: 'legacy-1', name: 'Legacy Agent' }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBe(agent);
      expect(result.current.avatarUrl).toBe('/avatar/legacy-1');
      expect(mockGetAgentAvatarFromAgent).toHaveBeenCalledWith(agent);
    });

    it('deve resolver agente via agentConfig.id (não agentId) encontrado no store', () => {
      const agent = makeAgent({ id: 'id-only', name: 'ID Only Agent' });
      mockAgents = [agent];

      const session = {
        agentConfig: JSON.stringify({ id: 'id-only', name: 'ID Only Agent' }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBe(agent);
      expect(result.current.avatarUrl).toBe('/avatar/id-only');
    });
  });

  // ── Path 3: Ghost agent (migration-fail fallback) ─────────────────────

  describe('Path 3 — ghost agent', () => {
    it('deve construir ghost agent quando agente não está no store mas config tem name', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({
          agentId: 'ghost-1',
          name: 'Ghost Agent',
          role: 'QA Engineer',
          emoji: '👻',
        }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBeDefined();
      expect(result.current.agent!.id).toBe('ghost-1');
      expect(result.current.agent!.name).toBe('Ghost Agent');
      expect(result.current.agent!.role).toBe('QA Engineer');
      expect(result.current.agent!.emoji).toBe('👻');
      // Ghost sem avatar → usa getAgentAvatar(role)
      expect(mockGetAgentAvatar).toHaveBeenCalledWith('QA Engineer');
      expect(result.current.avatarUrl).toBe('/avatar/QA Engineer');
    });

    it('deve construir ghost HubAI quando config.hubai=true', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({
          name: 'Meu Agente Remoto',
          hubai: true,
        }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      const ghost = result.current.agent!;
      expect(ghost).toBeDefined();
      expect(ghost.name).toBe('Meu Agente Remoto');
      expect(ghost.role).toBe('');
      expect(ghost.avatar).toBeUndefined();
      // Ghost com avatar definido → usa ghost.avatar, não chama getAgentAvatar
      expect(result.current.avatarUrl).toBeDefined();
    });

    it('deve construir ghost HubAI quando config.hubaiAgentId está definido', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({
          name: 'Outro HubAI',
          hubaiAgentId: 'hub-abc-123',
        }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      const ghost = result.current.agent!;
      expect(ghost).toBeDefined();
      expect(ghost.role).toBe('');
      expect(ghost.avatar).toBeUndefined();
      expect(result.current.avatarUrl).toBeDefined();
    });

    it('deve retornar undefined quando agentConfig não tem name (buildGhostAgent retorna null)', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({ agentId: 'no-name', role: 'Some Role' }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBeUndefined();
      expect(result.current.avatarUrl).toBeUndefined();
    });

    it('deve usar config.avatar quando fornecido (sobrescreve padrão HubAI)', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({
          name: 'Custom Avatar Agent',
          hubai: true,
          avatar: '/images/custom-avatar.png',
        }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      const ghost = result.current.agent!;
      expect(ghost.avatar).toBe('/images/custom-avatar.png');
      expect(result.current.avatarUrl).toBe('/images/custom-avatar.png');
    });
  });

  // ── parseAgentConfig — JSON inválido ──────────────────────────────────

  describe('parseAgentConfig — tratamento de JSON', () => {
    it('deve retornar undefined quando agentConfig é JSON inválido', () => {
      mockAgents = [];

      const session = { agentConfig: '{ broken json !!!' };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent).toBeUndefined();
      expect(result.current.avatarUrl).toBeUndefined();
    });
  });

  // ── Ghost agent — campos default ──────────────────────────────────────

  describe('Ghost agent — valores padrão', () => {
    it('deve usar "ghost" como id fallback quando config não tem agentId nem id', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({ name: 'Orphan Agent' }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent!.id).toBe('ghost');
    });

    it('deve preferir agentId sobre id como ghost.id', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({
          agentId: 'preferred-id',
          id: 'fallback-id',
          name: 'Priority Test',
        }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      expect(result.current.agent!.id).toBe('preferred-id');
    });

    it('deve definir skillSlugs como array vazio e behavior como string vazia', () => {
      mockAgents = [];

      const session = {
        agentConfig: JSON.stringify({ name: 'Minimal Ghost' }),
      };
      const { result } = renderHook(() => useSessionAgent(session));

      const ghost = result.current.agent!;
      expect(ghost.skillSlugs).toEqual([]);
      expect(ghost.behavior).toBe('');
    });
  });
});
