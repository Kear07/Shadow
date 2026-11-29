/**
 * Cronjob Store — state management for scheduled agent tasks.
 *
 * Source of truth is the ghost-server; no localStorage persistence.
 * All network calls are delegated to cronjobService.
 */

"use client";

import { create } from "zustand";
import { cronjobService } from "@/lib/services/cronjobService";
import type {
  CronjobStatus,
  CronjobRun,
  CreateCronjobInput,
  Cronjob,
} from "@/lib/ghost-defaults";

interface CronjobState {
  cronjobs: CronjobStatus[];
  runs: Record<string, CronjobRun[]>;
  loading: boolean;

  fetchCronjobs: () => Promise<void>;
  createCronjob: (data: CreateCronjobInput) => Promise<Cronjob | null>;
  updateCronjob: (
    id: string,
    data: Partial<CreateCronjobInput>,
  ) => Promise<boolean>;
  deleteCronjob: (id: string) => Promise<boolean>;
  triggerRun: (id: string) => Promise<void>;
  fetchRuns: (id: string, limit?: number) => Promise<void>;
}

export const useCronjobStore = create<CronjobState>((set, get) => ({
  cronjobs: [],
  runs: {},
  loading: false,

  fetchCronjobs: async () => {
    set({ loading: true });
    try {
      const data = await cronjobService.list();
      set({ cronjobs: data });
    } catch {
      // silent — ghost may not have cronjob endpoints yet
    } finally {
      set({ loading: false });
    }
  },

  createCronjob: async (data) => {
    try {
      const created = await cronjobService.create(data);
      await get().fetchCronjobs();
      return created;
    } catch {
      return null;
    }
  },

  updateCronjob: async (id, data) => {
    try {
      await cronjobService.update(id, data);
      await get().fetchCronjobs();
      return true;
    } catch {
      return false;
    }
  },

  deleteCronjob: async (id) => {
    try {
      await cronjobService.remove(id);
      set((s) => ({
        cronjobs: s.cronjobs.filter((c) => c.id !== id),
        runs: Object.fromEntries(
          Object.entries(s.runs).filter(([k]) => k !== id),
        ),
      }));
      return true;
    } catch {
      return false;
    }
  },

  triggerRun: async (id) => {
    try {
      await cronjobService.triggerRun(id);
    } catch {
      // silent
    }
  },

  fetchRuns: async (id, limit = 20) => {
    try {
      const data = await cronjobService.listRuns(id, limit);
      set((s) => ({
        runs: { ...s.runs, [id]: data },
      }));
    } catch {
      // silent
    }
  },
}));
