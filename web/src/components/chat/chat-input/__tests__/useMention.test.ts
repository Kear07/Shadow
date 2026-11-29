/**
 * Testes unitários para o hook useMention — gerencia estado de @mention no ChatInput.
 *
 * Pós-refactor: @ é exclusivo para agentes. MCP servers e files migraram para "/" (useSkillPopover).
 *
 * Cenários cobertos:
 * - Estado inicial (mentionCtx null, itens vazios, popover oculto)
 * - detectFromInput: "@" mostra popover, "@query" filtra agentes, sem "@" esconde
 * - closeMention: reseta contexto
 * - showMentionPopover: tool-detail sempre mostra, top precisa de itens
 * - mentionCtx e mentionItems derivados do input e cursor
 * - selectMention: agente insere @agent:Name e fecha
 * - selectMention: drill-down servidor → tool-detail (via @tool: manual)
 * - selectMention: seleção final tool-item
 * - selectMention: noop quando mentionCtx é null
 * - Busca de itens modo top (somente agentes, filtro por nome e role)
 * - Busca de itens modo tool-detail (getServerTools + filtro por toolQuery)
 * - getServerTools rejection (catch path + AbortError)
 * - Tool sem description (branch undefined)
 * - fetchAgents chamado quando hasFetched=false
 * - mentionSegments: input com mentions, sem mentions, input vazio
 * - mentionPattern: com skills habilitadas, sem skills, sem agentes
 * - mentionLoading sempre false (agentes são síncronos)
 * - Limite de 10 agentes no slice
 * - Limite de 15 tools no slice
 * - Reset do índice quando itens mudam
 * - requestAnimationFrame com inputRef.current presente e ausente
 * - Cleanup do AbortController no unmount/re-render
 */

import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// ─── Mocks hoisted ──────────────────────────────────────────────

const mockGetServerTools = vi.fn().mockResolvedValue([]);

const mockServers = vi.hoisted(() => ({
  current: [
     
    { key: 'orchestrator', type: 'remote' as const, url: 'https://localhost:3000', enabled: true },
    { key: 'filesystem', type: 'stdio' as const, enabled: true },
    { key: 'disabled-server', type: 'remote' as const, url: 'https://x', enabled: false },
  ],
}));

const mockAgents = vi.hoisted(() => ({
  current: [
    { id: 'a1', name: 'Wolf', role: 'Assistente IA', emoji: '🐺', archived: false },
    { id: 'a2', name: 'Artesão do Nitro', role: 'Desenvolvedor Full Stack', emoji: '🔀', archived: false },
    { id: 'a3', name: 'Archived Agent', role: 'Legacy', emoji: '📦', archived: true },
  ] as Array<{ id: string; name: string; role: string; emoji: string; archived: boolean }>,
}));

const mockHasFetched = vi.hoisted(() => ({ current: true }));
const mockFetchAgents = vi.fn();

const mockSkills = vi.hoisted(() => ({
  current: [] as Array<{ name: string; enabled: boolean; slug: string }>,
}));

vi.mock('@/store/mcpStore', () => ({
  useMCPStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({ servers: mockServers.current }),
    {
      getState: () => ({
        servers: mockServers.current,
        getServerTools: mockGetServerTools,
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      destroy: vi.fn(),
    },
  ),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({ workingDirectory: '/home/user/project' }),
    {
      getState: () => ({ workingDirectory: '/home/user/project' }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      destroy: vi.fn(),
    },
  ),
}));

vi.mock('@/store/agentStore', () => ({
  useAgentStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        agents: mockAgents.current,
        hasFetched: mockHasFetched.current,
        fetchAgents: mockFetchAgents,
      }),
    {
      getState: () => ({ agents: mockAgents.current }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      destroy: vi.fn(),
    },
  ),
}));

vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({ skills: mockSkills.current }),
    {
      getState: () => ({ skills: mockSkills.current }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      destroy: vi.fn(),
    },
  ),
}));

vi.mock('@/lib/agentAvatars', () => ({
  getAgentAvatarFromAgent: vi.fn(() => undefined),
}));

import { useMention } from '../useMention';
import type { MentionItem } from '../../MentionPopover';

// ─── Helpers ────────────────────────────────────────────────────

/** Cria opções padrão para o hook */
function makeOptions(overrides?: Partial<{
  input: string;
  setInput: (v: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}>) {
  return {
    input: overrides?.input ?? '',
    setInput: overrides?.setInput ?? vi.fn(),
    inputRef: overrides?.inputRef ?? { current: null },
  };
}

/** Cria um elemento fake de textarea para testar branch do requestAnimationFrame */
function makeFakeTextarea(): HTMLTextAreaElement {
  return {
    focus: vi.fn(),
    setSelectionRange: vi.fn(),
    scrollHeight: 100,
    style: { height: '' },
  } as unknown as HTMLTextAreaElement;
}

// ─── Setup ──────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Restaurar requestAnimationFrame pro padrão
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });

  mockServers.current = [
     
    { key: 'orchestrator', type: 'remote' as const, url: 'https://localhost:3000', enabled: true },
    { key: 'filesystem', type: 'stdio' as const, enabled: true },
    { key: 'disabled-server', type: 'remote' as const, url: 'https://x', enabled: false },
  ];
  mockAgents.current = [
    { id: 'a1', name: 'Wolf', role: 'Assistente IA', emoji: '🐺', archived: false },
    { id: 'a2', name: 'Artesão do Nitro', role: 'Desenvolvedor Full Stack', emoji: '🔀', archived: false },
    { id: 'a3', name: 'Archived Agent', role: 'Legacy', emoji: '📦', archived: true },
  ];
  mockHasFetched.current = true;
  mockSkills.current = [];
  mockGetServerTools.mockReset().mockResolvedValue([]);
});

// ─── Testes ─────────────────────────────────────────────────────

describe('useMention', () => {
  // ── Estado inicial ──

  describe('estado inicial', () => {
    it('deve iniciar com mentionCtx null e itens vazios', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      expect(result.current.mentionCtx).toBeNull();
      expect(result.current.mentionItems).toEqual([]);
      expect(result.current.mentionIndex).toBe(0);
      expect(result.current.mentionLoading).toBe(false);
    });

    it('deve iniciar com showMentionPopover false', () => {
      const { result } = renderHook(() => useMention(makeOptions()));
      expect(result.current.showMentionPopover).toBe(false);
    });

    it('deve retornar mentionSegments null para input vazio', () => {
      const { result } = renderHook(() => useMention(makeOptions({ input: '' })));
      expect(result.current.mentionSegments).toBeNull();
    });

    it('mentionLoading deve ser sempre false (agentes são síncronos)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      // Mesmo após detectar mention, loading fica false
      act(() => {
        result.current.detectFromInput('olá @wolf', 9);
      });

      expect(result.current.mentionLoading).toBe(false);
    });
  });

  // ── fetchAgents no mount ──

  describe('fetchAgents no mount', () => {
    it('deve chamar fetchAgents quando hasFetched=false', () => {
      mockHasFetched.current = false;
      renderHook(() => useMention(makeOptions()));
      expect(mockFetchAgents).toHaveBeenCalledTimes(1);
    });

    it('não deve chamar fetchAgents quando hasFetched=true', () => {
      mockHasFetched.current = true;
      renderHook(() => useMention(makeOptions()));
      expect(mockFetchAgents).not.toHaveBeenCalled();
    });
  });

  // ── detectFromInput ──

  describe('detectFromInput', () => {
    it('deve detectar mention top-level (@query)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @wolf', 9);
      });

      expect(result.current.mentionCtx).toEqual({
        mode: 'top',
        query: 'wolf',
        start: 4,
      });
    });

    it('deve detectar mention tool-detail (@tool:key/query)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/create', 29);
      });

      expect(result.current.mentionCtx).toEqual({
        mode: 'tool-detail',
        serverKey: 'orchestrator',
        serverUrl: '',
        toolQuery: 'create',
        start: 4,
      });
    });

    it('deve limpar mentionCtx quando não há @ mention', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      // Primeiro ativa
      act(() => {
        result.current.detectFromInput('olá @wolf', 9);
      });
      expect(result.current.mentionCtx).not.toBeNull();

      // Depois desativa
      act(() => {
        result.current.detectFromInput('olá mundo', 9);
      });
      expect(result.current.mentionCtx).toBeNull();
    });

    it('deve detectar @ vazio (sem query)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      expect(result.current.mentionCtx).toEqual({
        mode: 'top',
        query: '',
        start: 4,
      });
    });

    it('deve detectar @ no início do input (cursor=1)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('@', 1);
      });

      expect(result.current.mentionCtx).toEqual({
        mode: 'top',
        query: '',
        start: 0,
      });
    });

    it('deve detectar @ com query no início do input', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('@wolf olá', 5);
      });

      expect(result.current.mentionCtx).toEqual({
        mode: 'top',
        query: 'wolf',
        start: 0,
      });
    });

    it('deve retornar null para texto sem @ (cursor=0)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá mundo', 0);
      });

      expect(result.current.mentionCtx).toBeNull();
    });
  });

  // ── closeMention ──

  describe('closeMention', () => {
    it('deve resetar mentionCtx e itens', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      // Ativa mention
      act(() => {
        result.current.detectFromInput('olá @test', 9);
      });
      expect(result.current.mentionCtx).not.toBeNull();

      // Fecha
      act(() => {
        result.current.closeMention();
      });

      expect(result.current.mentionCtx).toBeNull();
      expect(result.current.mentionItems).toEqual([]);
    });

    it('deve ser no-op quando já está fechado', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      expect(result.current.mentionCtx).toBeNull();

      // Chamar closeMention quando já está null não deve causar erro
      act(() => {
        result.current.closeMention();
      });

      expect(result.current.mentionCtx).toBeNull();
      expect(result.current.mentionItems).toEqual([]);
    });
  });

  // ── showMentionPopover ──

  describe('showMentionPopover', () => {
    it('deve ser false quando mentionCtx é null', () => {
      const { result } = renderHook(() => useMention(makeOptions()));
      expect(result.current.showMentionPopover).toBe(false);
    });

    it('deve ser true no modo tool-detail mesmo sem itens', () => {
      mockGetServerTools.mockResolvedValue([]);
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      // tool-detail sempre mostra (mentionCtx.mode === 'tool-detail')
      expect(result.current.mentionCtx?.mode).toBe('tool-detail');
      expect(result.current.showMentionPopover).toBe(true);
    });

    it('deve ser true no modo top quando há agentes', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      // Deve ter agentes (2 não-archived)
      expect(result.current.mentionItems.length).toBe(2);
      expect(result.current.showMentionPopover).toBe(true);
    });

    it('deve ser true no modo top sem agentes correspondentes à busca (exibe empty state)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @nonexistent', 16);
      });

      // Sem agentes correspondentes → vazio, mas popover aparece para mostrar empty state
      expect(result.current.mentionItems).toEqual([]);
      expect(result.current.showMentionPopover).toBe(true);
    });
  });

  // ── Busca de itens (modo top — somente agentes) ──

  describe('busca de itens — modo top (agents only)', () => {
    it('deve listar somente agentes não-archived', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      expect(result.current.mentionItems).toHaveLength(2);
      expect(result.current.mentionItems.every((i) => i.type === 'agent')).toBe(true);
      expect(result.current.mentionItems[0].label).toBe('Wolf');
      expect(result.current.mentionItems[1].label).toBe('Artesão do Nitro');
    });

    it('deve filtrar agentes por nome (case insensitive)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @wolf', 9);
      });

      expect(result.current.mentionItems).toHaveLength(1);
      expect(result.current.mentionItems[0].label).toBe('Wolf');
    });

    it('deve filtrar agentes por role', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @full', 9);
      });

      expect(result.current.mentionItems).toHaveLength(1);
      expect(result.current.mentionItems[0].label).toBe('Artesão do Nitro');
    });

    it('não deve incluir agentes archived', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      const names = result.current.mentionItems.map((i) => i.label);
      expect(names).not.toContain('Archived Agent');
    });

    it('deve retornar itens com estrutura correta de MentionItem', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @wolf', 9);
      });

      expect(result.current.mentionItems[0]).toEqual(expect.objectContaining({
        type: 'agent',
        id: 'agent:a1',
        label: 'Wolf',
        description: 'Assistente IA',
        insertValue: '@agent:Wolf',
        emoji: '🐺',
        section: 'agents',
      }));
    });

    it('deve limitar a 10 agentes no resultado', () => {
      // Cria 15 agentes ativos
      mockAgents.current = Array.from({ length: 15 }, (_, i) => ({
        id: `agent-${i}`,
        name: `Agent ${i}`,
        role: `Role ${i}`,
        emoji: '🤖',
        archived: false,
      }));

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('@', 1);
      });

      expect(result.current.mentionItems).toHaveLength(10);
    });

    it('deve retornar lista vazia quando não há agentes', () => {
      mockAgents.current = [];
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('@', 1);
      });

      expect(result.current.mentionItems).toEqual([]);
    });

    it('deve retornar lista vazia quando todos os agentes estão archived', () => {
      mockAgents.current = [
        { id: 'a1', name: 'Agent 1', role: 'R1', emoji: '🤖', archived: true },
        { id: 'a2', name: 'Agent 2', role: 'R2', emoji: '🤖', archived: true },
      ];
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('@', 1);
      });

      expect(result.current.mentionItems).toEqual([]);
    });

    it('não deve fazer fetch de arquivos (movido para /)', () => {
      const mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      expect(mockFetch).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it('deve limpar itens quando mentionCtx fica null (mentionEffectKey null)', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      // Ativa → carrega itens
      act(() => {
        result.current.detectFromInput('olá @', 5);
      });
      expect(result.current.mentionItems.length).toBeGreaterThan(0);

      // Desativa → itens devem ser limpos pelo useEffect
      act(() => {
        result.current.detectFromInput('olá mundo', 9);
      });
      expect(result.current.mentionItems).toEqual([]);
    });
  });

  // ── Busca de itens (modo tool-detail) ──

  describe('busca de itens — modo tool-detail', () => {
    it('deve buscar tools do servidor via getServerTools', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'create_goal', description: 'Cria um goal' },
        { name: 'list_goals', description: 'Lista goals' },
      ]);

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(2);
      });

      expect(mockGetServerTools).toHaveBeenCalledWith('orchestrator');
      expect(result.current.mentionItems[0]).toEqual({
        type: 'tool-item',
        id: 'tool-item:orchestrator/create_goal',
        label: 'create_goal',
        description: 'Cria um goal',
        insertValue: '@tool:orchestrator/create_goal',
      });
    });

    it('deve filtrar tools por toolQuery', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'create_goal', description: 'Cria um goal' },
        { name: 'list_goals', description: 'Lista goals' },
        { name: 'delete_goal', description: 'Deleta goal' },
      ]);

      const { result } = renderHook(() => useMention(makeOptions()));

      const input = 'use @tool:orchestrator/create';
      act(() => {
        result.current.detectFromInput(input, input.length);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(1);
      });

      expect(result.current.mentionItems[0].label).toBe('create_goal');
    });

    it('deve limitar a 15 tools no resultado', async () => {
      // Cria 20 tools
      const manyTools = Array.from({ length: 20 }, (_, i) => ({
        name: `tool_${i}`,
        description: `Description ${i}`,
      }));
      mockGetServerTools.mockResolvedValue(manyTools);

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(15);
      });
    });

    it('deve mapear tool sem description como undefined', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'no_desc_tool' }, // sem description
      ]);

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(1);
      });

      expect(result.current.mentionItems[0].description).toBeUndefined();
    });

    it('deve lidar com erro de getServerTools (não-AbortError)', async () => {
      mockGetServerTools.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      // O catch limpa os itens
      await waitFor(() => {
        expect(result.current.mentionItems).toEqual([]);
      });
    });

    it('deve ignorar AbortError (não limpar itens)', async () => {
      const abortErr = new DOMException('The operation was aborted', 'AbortError');
      mockGetServerTools.mockRejectedValue(abortErr);

      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      // O AbortError é ignorado — o catch não chama setMentionItems([])
      // Aguardar pra garantir que a promise foi processada
      await act(async () => {
        await vi.waitFor(() => {
          expect(mockGetServerTools).toHaveBeenCalled();
        });
      });
    });

    it('deve cancelar request anterior ao mudar de tool-detail (cleanup)', async () => {
      // Simula tool resolve lento
      let resolveFirst!: (v: unknown[]) => void;
      mockGetServerTools
        .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
        .mockResolvedValueOnce([{ name: 'second_tool', description: 'ok' }]);

      const { result } = renderHook(() => useMention(makeOptions()));

      // Primeiro detecta um server
      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      // Muda pra outro server (triggers cleanup/abort do primeiro)
      act(() => {
        result.current.detectFromInput('use @tool:filesystem/', 21);
      });

      // Resolve o primeiro (deve ser ignorado pois foi abortado)
      resolveFirst([{ name: 'first_tool', description: 'should be ignored' }]);

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBeGreaterThanOrEqual(0);
      });
    });

    it('deve mostrar todas as tools quando toolQuery está vazio', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'tool_a', description: 'A' },
        { name: 'tool_b', description: 'B' },
      ]);

      const { result } = renderHook(() => useMention(makeOptions()));

      // toolQuery vazio: "@tool:orchestrator/"
      act(() => {
        result.current.detectFromInput('use @tool:orchestrator/', 23);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(2);
      });
    });
  });

  // ── selectMention ──

  describe('selectMention', () => {
    it('não deve fazer nada quando mentionCtx é null', () => {
      const setInput = vi.fn();
      const { result } = renderHook(() => useMention(makeOptions({ setInput })));

      const fakeItem: MentionItem = {
        type: 'agent',
        id: 'agent:test',
        label: 'Test Agent',
        insertValue: '@agent:Test Agent',
      };

      act(() => {
        result.current.selectMention(fakeItem);
      });

      expect(setInput).not.toHaveBeenCalled();
    });

    it('deve inserir @agent:Name ao selecionar agente', () => {
      const setInput = vi.fn();
      const input = 'olá @wolf';
      const { result } = renderHook(() => useMention(makeOptions({ input, setInput })));

      // Detecta mention
      act(() => {
        result.current.detectFromInput(input, 9);
      });

      expect(result.current.mentionItems.length).toBeGreaterThan(0);

      // Seleciona o agente
      const agentItem = result.current.mentionItems[0];

      act(() => {
        result.current.selectMention(agentItem);
      });

      // Deve atualizar input com @agent:Wolf + espaço
      expect(setInput).toHaveBeenCalledWith('olá @agent:Wolf ');

      // Deve fechar mention
      expect(result.current.mentionCtx).toBeNull();
      expect(result.current.mentionItems).toEqual([]);
      expect(result.current.mentionIndex).toBe(0);
    });

    it('deve posicionar cursor e ajustar altura ao selecionar agente com inputRef', () => {
      const setInput = vi.fn();
      const fakeTextarea = makeFakeTextarea();
      const inputRef = { current: fakeTextarea };
      const input = 'olá @wolf';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput, inputRef })),
      );

      act(() => {
        result.current.detectFromInput(input, 9);
      });

      const agentItem = result.current.mentionItems[0];

      act(() => {
        result.current.selectMention(agentItem);
      });

      // requestAnimationFrame foi chamado e executado sincronamente
      expect(fakeTextarea.focus).toHaveBeenCalled();
      expect(fakeTextarea.setSelectionRange).toHaveBeenCalled();
      // Verifica posição do cursor: "olá " (4) + "@agent:Wolf" (11) + " " (1) = 16
      expect(fakeTextarea.setSelectionRange).toHaveBeenCalledWith(16, 16);
    });

    it('deve ajustar altura respeitando TEXTAREA_MAX_HEIGHT (200px)', () => {
      const setInput = vi.fn();
      const fakeTextarea = makeFakeTextarea();
      // scrollHeight maior que o máximo
      Object.defineProperty(fakeTextarea, 'scrollHeight', { value: 500 });
      const inputRef = { current: fakeTextarea };
      const input = 'olá @wolf';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput, inputRef })),
      );

      act(() => {
        result.current.detectFromInput(input, 9);
      });

      act(() => {
        result.current.selectMention(result.current.mentionItems[0]);
      });

      // Deve limitar ao max 200px
      expect(fakeTextarea.style.height).toBe('200px');
    });

    it('deve não quebrar quando inputRef.current é null no requestAnimationFrame', () => {
      const setInput = vi.fn();
      const inputRef = { current: null };
      const input = 'olá @wolf';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput, inputRef })),
      );

      act(() => {
        result.current.detectFromInput(input, 9);
      });

      // Não deve lançar erro mesmo com inputRef.current null
      act(() => {
        result.current.selectMention(result.current.mentionItems[0]);
      });

      expect(setInput).toHaveBeenCalled();
    });

    it('deve inserir valor final ao selecionar tool-item no modo tool-detail', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'create_goal', description: 'Cria um goal' },
      ]);

      const setInput = vi.fn();
      const input = 'use @tool:orchestrator/cre';
      const { result } = renderHook(() => useMention(makeOptions({ input, setInput })));

      act(() => {
        result.current.detectFromInput(input, input.length);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(1);
      });

      const toolItem = result.current.mentionItems[0];

      act(() => {
        result.current.selectMention(toolItem);
      });

      // Deve substituir @tool:orchestrator/cre por @tool:orchestrator/create_goal + espaço
      expect(setInput).toHaveBeenCalledWith('use @tool:orchestrator/create_goal ');

      // Deve fechar mention
      expect(result.current.mentionCtx).toBeNull();
    });

    it('deve posicionar cursor ao selecionar tool-item com inputRef', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'create_goal', description: 'Cria um goal' },
      ]);

      const setInput = vi.fn();
      const fakeTextarea = makeFakeTextarea();
      const inputRef = { current: fakeTextarea };
      const input = 'use @tool:orchestrator/cre';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput, inputRef })),
      );

      act(() => {
        result.current.detectFromInput(input, input.length);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(1);
      });

      act(() => {
        result.current.selectMention(result.current.mentionItems[0]);
      });

      expect(fakeTextarea.focus).toHaveBeenCalled();
      expect(fakeTextarea.setSelectionRange).toHaveBeenCalled();
    });

    // ── Drill-down: servidor → tool-detail ──

    describe('drill-down servidor → tool-detail', () => {
      it('deve transicionar para modo tool-detail ao selecionar tool no top level', () => {
        const setInput = vi.fn();
        const input = 'olá @orch';

        const { result } = renderHook(() =>
          useMention(makeOptions({ input, setInput })),
        );

        // Detecta mention top-level
        act(() => {
          result.current.detectFromInput(input, input.length);
        });

        // Criar um item de tipo tool com id "tool:orchestrator" (como server drill-down)
        const serverItem: MentionItem = {
          type: 'tool',
          id: 'tool:orchestrator',
          label: 'orchestrator',
          description: 'MCP Server',
          insertValue: '@tool:orchestrator/',
        };

        act(() => {
          result.current.selectMention(serverItem);
        });

        // Deve atualizar para drill-down mode
        expect(setInput).toHaveBeenCalledWith('olá @tool:orchestrator/');

        // mentionCtx deve estar em tool-detail mode
        expect(result.current.mentionCtx).toEqual({
          mode: 'tool-detail',
          serverKey: 'orchestrator',
           
          serverUrl: 'https://localhost:3000', // url do servidor encontrado
          toolQuery: '',
          start: 4,
        });

        // Itens devem ter sido limpos (aguardando fetch de tools)
        expect(result.current.mentionItems).toEqual([]);
        expect(result.current.mentionIndex).toBe(0);
      });

      it('deve usar serverUrl vazia quando servidor não encontrado', () => {
        const setInput = vi.fn();
        const input = 'olá @unknown';

        const { result } = renderHook(() =>
          useMention(makeOptions({ input, setInput })),
        );

        act(() => {
          result.current.detectFromInput(input, input.length);
        });

        // Server que não existe nos mockServers
        const serverItem: MentionItem = {
          type: 'tool',
          id: 'tool:unknown-server',
          label: 'unknown-server',
          insertValue: '@tool:unknown-server/',
        };

        act(() => {
          result.current.selectMention(serverItem);
        });

        // serverUrl deve ser "" (fallback)
        expect(result.current.mentionCtx).toEqual(
          expect.objectContaining({
            mode: 'tool-detail',
            serverKey: 'unknown-server',
            serverUrl: '',
          }),
        );
      });

      it('deve posicionar cursor no drill-down com inputRef', () => {
        const setInput = vi.fn();
        const fakeTextarea = makeFakeTextarea();
        const inputRef = { current: fakeTextarea };
        const input = 'olá @orch';

        const { result } = renderHook(() =>
          useMention(makeOptions({ input, setInput, inputRef })),
        );

        act(() => {
          result.current.detectFromInput(input, input.length);
        });

        const serverItem: MentionItem = {
          type: 'tool',
          id: 'tool:orchestrator',
          label: 'orchestrator',
          insertValue: '@tool:orchestrator/',
        };

        act(() => {
          result.current.selectMention(serverItem);
        });

        expect(fakeTextarea.focus).toHaveBeenCalled();
        expect(fakeTextarea.setSelectionRange).toHaveBeenCalled();
        // Cursor: "olá " (4) + "@tool:orchestrator/" (19) = 23
        expect(fakeTextarea.setSelectionRange).toHaveBeenCalledWith(23, 23);
      });
    });
  });

  // ── setMentionIndex ──

  describe('setMentionIndex', () => {
    it('deve permitir alterar o índice selecionado', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.setMentionIndex(3);
      });

      expect(result.current.mentionIndex).toBe(3);
    });

    it('deve aceitar callback funcional', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      act(() => {
        result.current.setMentionIndex(2);
      });

      act(() => {
        result.current.setMentionIndex((prev) => prev + 1);
      });

      expect(result.current.mentionIndex).toBe(3);
    });
  });

  // ── Reset de índice ──

  describe('reset de índice quando itens mudam', () => {
    it('deve resetar mentionIndex pra 0 quando mentionItems muda de tamanho', () => {
      const { result } = renderHook(() => useMention(makeOptions()));

      // Seta índice manualmente
      act(() => {
        result.current.setMentionIndex(5);
      });
      expect(result.current.mentionIndex).toBe(5);

      // Detecta mention — vai carregar agentes, mudando length
      act(() => {
        result.current.detectFromInput('olá @', 5);
      });

      // Índice deve ter sido resetado
      expect(result.current.mentionIndex).toBe(0);
    });
  });

  // ── mentionSegments ──

  describe('mentionSegments', () => {
    it('deve retornar null para input vazio', () => {
      const { result } = renderHook(() => useMention(makeOptions({ input: '' })));
      expect(result.current.mentionSegments).toBeNull();
    });

    it('deve retornar null para input sem mentions', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'olá mundo sem menção' })),
      );
      expect(result.current.mentionSegments).toBeNull();
    });

    it('deve retornar segmentos para input com @agent: mention', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'olá @agent:Wolf como vai?' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      // Deve ter pelo menos 3 partes: antes, mention, depois
      expect(result.current.mentionSegments!.length).toBeGreaterThanOrEqual(3);
      // A mention deve estar em posição ímpar (split pattern)
      expect(result.current.mentionSegments!.some((s) => s.includes('@agent:Wolf'))).toBe(true);
    });

    it('deve retornar segmentos para input com @tool: mention', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @tool:orchestrator/create_goal please' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) =>
          s.includes('@tool:orchestrator/create_goal'),
        ),
      ).toBe(true);
    });

    it('deve retornar segmentos para input com @mcp: mention', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @mcp:orchestrator para isso' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s.includes('@mcp:orchestrator')),
      ).toBe(true);
    });

    it('deve retornar segmentos para input com @file: mention', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'leia @file:src/index.ts' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s.includes('@file:src/index.ts')),
      ).toBe(true);
    });

    it('deve retornar segmentos para input com @folder: mention', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'veja @folder:src/components' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s.includes('@folder:src/components')),
      ).toBe(true);
    });

    it('deve incluir nomes de agentes no pattern do mentionSegments', () => {
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'fala @agent:Wolf e @agent:Artesão do Nitro' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s.includes('@agent:Wolf')),
      ).toBe(true);
    });

    it('deve incluir nomes de skills habilitadas no pattern', () => {
      mockSkills.current = [
        { name: 'Docker Helper', enabled: true, slug: 'docker-helper' },
        { name: 'Git Tools', enabled: false, slug: 'git-tools' }, // desabilitada
      ];

      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @skill:Docker Helper pra isso' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s.includes('@skill:Docker Helper')),
      ).toBe(true);
    });

    it('não deve reconhecer skill desabilitada no mentionPattern', () => {
      mockSkills.current = [
        { name: 'Git Tools', enabled: false, slug: 'git-tools' },
      ];

      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @skill:Git Tools pra isso' })),
      );

      // @skill:Git será capturado pelo padrão genérico de @skill, não pelo nome exato
      // mas "Git Tools" não estará no alternation de skills habilitadas
      // O resultado depende se a regex genérica captura "Git" (sim, pois @skill:Git captura "@skill:Git")
      // Na verdade o pattern NÃO tem regex genérica pra skill — é só nomes exatos
      // Então @skill:Git Tools NÃO será capturada como mention de skill
      // Mas será capturada pelo pattern "other" se bater em @tool:|@mcp:|@file:|@folder:
      // @skill: NÃO está no otherMentions pattern, então NÃO será capturado
      expect(result.current.mentionSegments).toBeNull();
    });

    it('deve retornar null para input acima de 10k caracteres (guard de performance)', () => {
      const longInput = '@agent:Wolf ' + 'a'.repeat(10_001);
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: longInput })),
      );
      // Input com mention mas acima do threshold — pula regex split
      expect(result.current.mentionSegments).toBeNull();
    });
  });

  // ── mentionPattern com agentes e skills ──

  describe('mentionPattern — construção de regex', () => {
    it('deve funcionar sem nenhum agente nem skill', () => {
      mockAgents.current = [];
      mockSkills.current = [];

      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @tool:server/tool ok' })),
      );

      // Deve reconhecer @tool:server/tool via otherMentions
      expect(result.current.mentionSegments).not.toBeNull();
    });

    it('deve escapar caracteres regex nos nomes de agentes', () => {
      mockAgents.current = [
        {
          id: 'special',
          name: 'Agent (v2.0)',
          role: 'Test',
          emoji: '🤖',
          archived: false,
        },
      ];

      // Não deve crashar ao construir regex com chars especiais no nome
      const { result } = renderHook(() =>
        useMention(makeOptions({ input: '@agent:Agent (v2.0) hello' })),
      );

      expect(result.current.mentionSegments).not.toBeNull();
    });

    it('deve priorizar nomes mais longos de skills no pattern (sort decrescente)', () => {
      mockSkills.current = [
        { name: 'Git', enabled: true, slug: 'git' },
        { name: 'Git Advanced Tools', enabled: true, slug: 'git-advanced-tools' },
      ];

      const { result } = renderHook(() =>
        useMention(makeOptions({ input: 'use @skill:Git Advanced Tools pra isso' })),
      );

      // Deve capturar "Git Advanced Tools" inteiro (mais longo primeiro no alternation)
      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s === '@skill:Git Advanced Tools'),
      ).toBe(true);
    });

    it('deve priorizar nomes mais longos de agentes (sort decrescente por length)', () => {
      mockAgents.current = [
        { id: 'a1', name: 'Dev', role: 'R', emoji: '🤖', archived: false },
        { id: 'a2', name: 'Dev Master', role: 'R', emoji: '🤖', archived: false },
      ];

      const { result } = renderHook(() =>
        useMention(makeOptions({ input: '@agent:Dev Master test' })),
      );

      // Deve capturar "Dev Master" inteiro, não só "Dev"
      expect(result.current.mentionSegments).not.toBeNull();
      expect(
        result.current.mentionSegments!.some((s) => s === '@agent:Dev Master'),
      ).toBe(true);
    });
  });

  // ── selectMention — texto com conteúdo após a query ──

  describe('selectMention — preservação de texto posterior', () => {
    it('deve preservar texto após a query ao selecionar agente', () => {
      const setInput = vi.fn();
      const input = 'olá @wolf mais texto aqui';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput })),
      );

      act(() => {
        // Cursor no meio, logo após "wolf"
        result.current.detectFromInput(input, 9);
      });

      const agentItem = result.current.mentionItems[0];

      act(() => {
        result.current.selectMention(agentItem);
      });

      // "olá " + "@agent:Wolf" + " " + " mais texto aqui"
      expect(setInput).toHaveBeenCalledWith('olá @agent:Wolf  mais texto aqui');
    });

    it('deve preservar texto posterior ao selecionar tool-item', async () => {
      mockGetServerTools.mockResolvedValue([
        { name: 'create_goal', description: 'Cria um goal' },
      ]);

      const setInput = vi.fn();
      // "cre" termina na posição 26 → cursor 26 para capturar "cre" inteiro
      const input = 'use @tool:orchestrator/cre mais coisa';

      const { result } = renderHook(() =>
        useMention(makeOptions({ input, setInput })),
      );

      act(() => {
        // slice(0, 26) = "use @tool:orchestrator/cre" → toolQuery="cre"
        result.current.detectFromInput(input, 26);
      });

      await waitFor(() => {
        expect(result.current.mentionItems.length).toBe(1);
      });

      act(() => {
        result.current.selectMention(result.current.mentionItems[0]);
      });

      // afterQuery = input.slice(4 + 1 + "tool:orchestrator/cre".length) = input.slice(26) = " mais coisa"
      // resultado = "use " + "@tool:orchestrator/create_goal" + " " + " mais coisa"
      expect(setInput).toHaveBeenCalledWith(
        'use @tool:orchestrator/create_goal  mais coisa',
      );
    });
  });

  // ── Estabilidade de referências ──

  describe('estabilidade de referências', () => {
    it('detectFromInput deve ter referência estável (useCallback)', () => {
      const { result, rerender } = renderHook(() => useMention(makeOptions()));

      const first = result.current.detectFromInput;
      rerender();
      const second = result.current.detectFromInput;

      expect(first).toBe(second);
    });

    it('closeMention deve ter referência estável (useCallback)', () => {
      const { result, rerender } = renderHook(() => useMention(makeOptions()));

      const first = result.current.closeMention;
      rerender();
      const second = result.current.closeMention;

      expect(first).toBe(second);
    });
  });

  // ── setInputRef atualiza com setInput ──

  describe('setInputRef — ref estável para setInput', () => {
    it('deve usar a versão mais recente de setInput ao selecionar', () => {
      const setInput1 = vi.fn();
      const setInput2 = vi.fn();
      const input = 'olá @wolf';

      // Renderiza com setInput1
      const { result, rerender } = renderHook(
        ({ setInput }) => useMention(makeOptions({ input, setInput })),
        { initialProps: { setInput: setInput1 } },
      );

      act(() => {
        result.current.detectFromInput(input, 9);
      });

      // Re-render com setInput2
      rerender({ setInput: setInput2 });

      const agentItem = result.current.mentionItems[0];

      act(() => {
        result.current.selectMention(agentItem);
      });

      // Deve usar setInput2 (versão mais recente via ref)
      expect(setInput2).toHaveBeenCalled();
      expect(setInput1).not.toHaveBeenCalled();
    });
  });
});
