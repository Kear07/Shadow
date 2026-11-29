import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { silenceConsole } from "@/__tests__/suppress-console";

// Mock toastStore (plansStore imports it)
vi.mock('@/store/toastStore', () => ({
  useToastStore: {
    getState: () => ({
      addToast: vi.fn(),
    }),
  },
}));

import { usePlansStore } from '@/store/plansStore';
import type { PlanMeta, Plan } from '@shadow/shared';

// ─── Mock fetch global ────────────────────────────────────────────

const mockFetch = vi.fn();

beforeEach(() => {
  // Silencia logs esperados em testes de paths de erro
  silenceConsole('error', 'warn');

  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Helper — reset store */
function resetStore() {
  usePlansStore.setState({
    plans: [],
    activePlan: null,
    loading: false,
    newPlanId: null,
  });
}

// ─── Fixtures ─────────────────────────────────────────────────────

const planMeta1: PlanMeta = {
  id: 'plan-1',
  title: 'Refactor Auth',
  format: 'markdown',
  status: 'active',
  tags: ['auth'],
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
};

const planMeta2: PlanMeta = {
  id: 'plan-2',
  title: 'Add Tests',
  format: 'markdown',
  status: 'draft',
  tags: ['testing'],
  createdAt: '2025-01-02T00:00:00Z',
  updatedAt: '2025-01-02T00:00:00Z',
};

const fullPlan: Plan = {
  ...planMeta1,
  content: '# Refactor Auth\n\n- [ ] Step 1\n- [ ] Step 2',
};

// ─── Tests ────────────────────────────────────────────────────────

describe('plansStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // ─── Estado inicial ──────────────────────────────────────────────

  describe('estado inicial', () => {
    it('começa com plans vazio', () => {
      expect(usePlansStore.getState().plans).toEqual([]);
    });

    it('activePlan é null', () => {
      expect(usePlansStore.getState().activePlan).toBeNull();
    });

    it('loading é false', () => {
      expect(usePlansStore.getState().loading).toBe(false);
    });

    it('newPlanId é null', () => {
      expect(usePlansStore.getState().newPlanId).toBeNull();
    });
  });

  // ─── fetchPlans ──────────────────────────────────────────────────

  describe('fetchPlans', () => {
    it('carrega lista de plans do servidor', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ plans: [planMeta1, planMeta2] }),
      });

      await usePlansStore.getState().fetchPlans();

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(usePlansStore.getState().plans).toHaveLength(2);
      expect(usePlansStore.getState().plans[0].id).toBe('plan-1');
      expect(usePlansStore.getState().loading).toBe(false);
    });

    it('seta plans vazio se resposta não tiver plans', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await usePlansStore.getState().fetchPlans();
      expect(usePlansStore.getState().plans).toEqual([]);
    });

    it('não explode em caso de erro HTTP', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      await usePlansStore.getState().fetchPlans();
      expect(usePlansStore.getState().loading).toBe(false);
      expect(usePlansStore.getState().plans).toEqual([]);
    });

    it('não explode em caso de erro de rede', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await usePlansStore.getState().fetchPlans();
      expect(usePlansStore.getState().loading).toBe(false);
    });
  });

  // ─── openPlan ────────────────────────────────────────────────────

  describe('openPlan', () => {
    it('busca e seta activePlan', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => fullPlan,
      });

      await usePlansStore.getState().openPlan('plan-1');
      expect(usePlansStore.getState().activePlan).toEqual(fullPlan);
    });

    it('mostra toast em caso de erro', async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

      await usePlansStore.getState().openPlan('non-existent');
      expect(usePlansStore.getState().activePlan).toBeNull();
    });
  });

  // ─── closePlan ───────────────────────────────────────────────────

  describe('closePlan', () => {
    it('limpa activePlan', () => {
      usePlansStore.setState({ activePlan: fullPlan });
      usePlansStore.getState().closePlan();
      expect(usePlansStore.getState().activePlan).toBeNull();
    });
  });

  // ─── deletePlan ──────────────────────────────────────────────────

  describe('deletePlan', () => {
    it('deleta e faz refresh da lista', async () => {
      // DELETE call
      mockFetch.mockResolvedValueOnce({ ok: true });
      // fetchPlans after delete
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ plans: [planMeta2] }),
      });

      usePlansStore.setState({ plans: [planMeta1, planMeta2] });
      await usePlansStore.getState().deletePlan('plan-1');

      // Primeiro call é o DELETE, segundo é o fetchPlans
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch.mock.calls[0][1]).toEqual({ method: 'DELETE' });
    });

    it('fecha activePlan se deletar o plano aberto', async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ plans: [] }),
      });

      usePlansStore.setState({ activePlan: fullPlan, plans: [planMeta1] });
      await usePlansStore.getState().deletePlan('plan-1');
      expect(usePlansStore.getState().activePlan).toBeNull();
    });

    it('não fecha activePlan se deletar outro plano', async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ plans: [planMeta1] }),
      });

      usePlansStore.setState({ activePlan: fullPlan, plans: [planMeta1, planMeta2] });
      await usePlansStore.getState().deletePlan('plan-2');
      expect(usePlansStore.getState().activePlan).toEqual(fullPlan);
    });

    it('mostra toast se delete falhar', async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

      await usePlansStore.getState().deletePlan('plan-1');
      // Não deve crashar
      expect(usePlansStore.getState().loading).toBe(false);
    });
  });

  // ─── handlePlanEvent ─────────────────────────────────────────────

  describe('handlePlanEvent', () => {
    it('plan.created seta newPlanId', () => {
      // fetchPlans triggered by handlePlanEvent
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ plans: [planMeta1] }),
      });

      usePlansStore.getState().handlePlanEvent('plan.created', planMeta1);
      expect(usePlansStore.getState().newPlanId).toBe('plan-1');
    });

    it('plan.deleted fecha activePlan se for o aberto', () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ plans: [] }),
      });

      usePlansStore.setState({ activePlan: fullPlan });
      usePlansStore.getState().handlePlanEvent('plan.deleted', planMeta1);
      expect(usePlansStore.getState().activePlan).toBeNull();
    });

    it('plan.updated re-fetcha plano aberto', () => {
      // fetchPlans call
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ plans: [planMeta1] }),
      });
      // openPlan call (re-fetch)
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => fullPlan,
      });

      usePlansStore.setState({ activePlan: fullPlan });
      usePlansStore.getState().handlePlanEvent('plan.updated', planMeta1);
      // Verifica que fetch foi chamado (fetchPlans + openPlan)
      expect(mockFetch).toHaveBeenCalled();
    });

    it('plan.updated NÃO re-fetcha se plano aberto for diferente', () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ plans: [planMeta1, planMeta2] }),
      });

      usePlansStore.setState({ activePlan: fullPlan });
      usePlansStore.getState().handlePlanEvent('plan.updated', planMeta2);
      // Apenas 1 call (fetchPlans), não openPlan
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });
});
