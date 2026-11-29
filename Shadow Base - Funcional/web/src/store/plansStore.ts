/**
 * Plans Store — Estado dos planos/specs do Wolf.
 *
 * Dados vêm do ghost-server (sem persist local).
 * SSE events (plan.created/updated/deleted) disparam refresh automático.
 */

import { create } from "zustand";
import type { PlanMeta, Plan } from "@shadow/shared";
import { useToastStore } from "./toastStore";

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

interface PlansState {
  /** Lista de metadados de todos os planos */
  plans: PlanMeta[];
  /** Plano aberto no overlay (com content) */
  activePlan: Plan | null;
  /** Loading state pra lista */
  loading: boolean;
  /** ID do plano recém-criado (highlight animation, limpa após 3s) */
  newPlanId: string | null;

  /** Buscar lista de planos do server */
  fetchPlans: () => Promise<void>;
  /** Abrir um plano no overlay (fetch content) */
  openPlan: (id: string) => Promise<void>;
  /** Fechar overlay */
  closePlan: () => void;
  /** Deletar um plano */
  deletePlan: (id: string) => Promise<void>;
  /** Handler para SSE events de plans */
  handlePlanEvent: (type: string, meta: PlanMeta) => void;
}

export const usePlansStore = create<PlansState>((set, get) => ({
  plans: [],
  activePlan: null,
  loading: false,
  newPlanId: null,

  fetchPlans: async () => {
    set({ loading: true });
    try {
      const res = await fetch(`${GHOST_URL}/plans`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ plans: data.plans || [], loading: false });
    } catch (err) {
      console.warn("[plansStore] Failed to fetch plans:", err);
      set({ loading: false });
    }
  },

  openPlan: async (id: string) => {
    try {
      const res = await fetch(`${GHOST_URL}/plans/${id}`);
      if (res.status === 404) {
        set({ activePlan: null });
        useToastStore.getState().addToast({
          message: "Este plano foi removido e não está mais disponível",
          type: "warning",
          duration: 4000,
        });
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const plan: Plan = await res.json();
      set({ activePlan: plan });
    } catch (err) {
      console.warn("[plansStore] Failed to fetch plan:", err);
      useToastStore.getState().addToast({
        message: "Erro ao carregar plano",
        type: "error",
        duration: 3000,
      });
    }
  },

  closePlan: () => {
    set({ activePlan: null });
  },

  deletePlan: async (id: string) => {
    try {
      const res = await fetch(`${GHOST_URL}/plans/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Se o plano deletado é o que tá aberto, fechar
      const { activePlan } = get();
      if (activePlan?.id === id) {
        set({ activePlan: null });
      }
      // Refresh lista
      void get().fetchPlans();
    } catch (err) {
      console.warn("[plansStore] Failed to delete plan:", err);
      useToastStore.getState().addToast({
        message: "Erro ao deletar plano",
        type: "error",
        duration: 3000,
      });
    }
  },

  handlePlanEvent: (type: string, meta: PlanMeta) => {
    const { activePlan, fetchPlans, openPlan } = get();

    // Sempre refresh a lista
    void fetchPlans();

    if (type === "plan.created") {
      // Highlight animation — o plano novo fica piscando quando o usuário abrir a tab Plans.
      // Não fazemos auto-switch de tab nem auto-open de sidebar pra não interromper o fluxo.
      set({ newPlanId: meta.id });
      setTimeout(() => {
        if (get().newPlanId === meta.id) {
          set({ newPlanId: null });
        }
      }, 3000);
    }

    if (type === "plan.updated" && activePlan?.id === meta.id) {
      // Re-fetch o plan aberto pra atualizar content
      void openPlan(meta.id);
    }

    if (type === "plan.deleted" && activePlan?.id === meta.id) {
      set({ activePlan: null });
    }
  },
}));
