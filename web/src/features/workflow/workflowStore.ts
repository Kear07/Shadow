import { create } from 'zustand';
import type {
  WorkflowDefinition, WorkflowRun, WorkflowView, StepRun, RunStatus,
} from './types';
import * as api from './workflowApi';
import type { WorkflowDefinitionWire, WorkflowRunWire } from './workflowApi';

// ─── Wire → Domain mappers ──────────────────────────────────────────

function wireToDefinition(w: WorkflowDefinitionWire): WorkflowDefinition {
  return {
    ...Object.fromEntries(Object.entries(w).filter(([k]) => k !== 'role')) as Omit<WorkflowDefinitionWire, 'role'>,
    steps: w.steps.map(s => ({ ...s, role: s.role as WorkflowDefinition['steps'][0]['role'] })),
    createdAt: new Date(w.createdAt),
    updatedAt: new Date(w.updatedAt),
  };
}

function wireToRun(w: WorkflowRunWire): WorkflowRun {
  return {
    ...w,
    status: w.status as RunStatus,
    startedAt: new Date(w.startedAt),
    finishedAt: w.finishedAt ? new Date(w.finishedAt) : undefined,
    steps: (w.steps ?? []).map(s => ({
      ...s,
      status: s.status as StepRun['status'],
      startedAt: s.startedAt ? new Date(s.startedAt) : undefined,
      finishedAt: s.finishedAt ? new Date(s.finishedAt) : undefined,
    })),
  };
}

// ─── Store ───────────────────────────────────────────────────────────

interface WorkflowState {
  // Data
  definitions: WorkflowDefinition[];
  runs: WorkflowRun[];
  totalRuns: number;
  loaded: boolean;

  // UI
  view: WorkflowView;
  editingId: string | null;
  viewingRunId: string | null;

  // Actions
  setView: (view: WorkflowView) => void;
  editWorkflow: (id: string) => void;
  viewRun: (id: string) => void;
  backToList: () => void;
  loadFromBackend: () => Promise<void>;
  createWorkflow: (name: string, description: string, steps: WorkflowDefinition['steps']) => Promise<WorkflowDefinition>;
  updateWorkflow: (id: string, data: { name?: string; description?: string; steps?: WorkflowDefinition['steps'] }) => Promise<void>;
  deleteWorkflow: (id: string) => Promise<void>;
  duplicateWorkflow: (id: string) => Promise<void>;
  startRun: (workflowId: string, task: string, directory?: string) => Promise<WorkflowRun>;
  cancelRun: (runId: string) => Promise<void>;
  deleteRun: (runId: string) => Promise<void>;
  refreshRun: (runId: string) => Promise<void>;

  // SSE handlers
  onWorkflowStarted: (data: Record<string, unknown>) => void;
  onStepStarted: (data: Record<string, unknown>) => void;
  onStepCompleted: (data: Record<string, unknown>) => void;
  onStepFailed: (data: Record<string, unknown>) => void;
  onStepRetried: (data: Record<string, unknown>) => void;
  onStepBack: (data: Record<string, unknown>) => void;
  onWorkflowCompleted: (data: Record<string, unknown>) => void;
  onWorkflowFailed: (data: Record<string, unknown>) => void;
  onWorkflowCancelled: (data: Record<string, unknown>) => void;
}

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  definitions: [],
  runs: [],
  totalRuns: 0,
  loaded: false,
  view: 'list',
  editingId: null,
  viewingRunId: null,

  setView: (view) => set({ view }),

  editWorkflow: (id) => set({ view: 'builder', editingId: id }),

  viewRun: (id) => set({ view: 'run', viewingRunId: id }),

  backToList: () => set({ view: 'list', editingId: null, viewingRunId: null }),

  loadFromBackend: async () => {
    try {
      const [defs, runsRes] = await Promise.all([
        api.listWorkflows(),
        api.listAllRuns(50, 0),
      ]);
      set({
        definitions: defs.map(wireToDefinition),
        runs: runsRes.runs.map(wireToRun),
        totalRuns: runsRes.total,
        loaded: true,
      });
    } catch (err) {
      console.error('Failed to load workflows:', err);
    }
  },

  createWorkflow: async (name, description, steps) => {
    const wire = await api.createWorkflow({
      name, description,
      steps: steps.map(s => ({ ...s, id: undefined as never })),
    });
    const def = wireToDefinition(wire);
    set(s => ({ definitions: [def, ...s.definitions] }));
    return def;
  },

  updateWorkflow: async (id, data) => {
    await api.updateWorkflow(id, data);
    set(s => ({
      definitions: s.definitions.map(d =>
        d.id === id ? { ...d, ...data, updatedAt: new Date() } : d
      ),
    }));
  },

  deleteWorkflow: async (id) => {
    await api.deleteWorkflow(id);
    set(s => ({
      definitions: s.definitions.filter(d => d.id !== id),
      runs: s.runs.filter(r => r.workflowId !== id),
    }));
  },

  duplicateWorkflow: async (id) => {
    const wire = await api.duplicateWorkflow(id);
    const def = wireToDefinition(wire);
    set(s => ({ definitions: [def, ...s.definitions] }));
  },

  startRun: async (workflowId, task, directory) => {
    const wire = await api.startRun(workflowId, task, directory);
    const run = wireToRun(wire);
    set(s => ({ runs: [run, ...s.runs] }));
    return run;
  },

  cancelRun: async (runId) => {
    await api.cancelRun(runId);
    set(s => ({
      runs: s.runs.map(r => r.id === runId ? { ...r, status: 'cancelled' as RunStatus } : r),
    }));
  },

  deleteRun: async (runId) => {
    await api.deleteRun(runId);
    set(s => ({ runs: s.runs.filter(r => r.id !== runId) }));
  },

  refreshRun: async (runId) => {
    try {
      const wire = await api.getRun(runId);
      const run = wireToRun(wire);
      set(s => ({ runs: s.runs.map(r => r.id === runId ? run : r) }));
    } catch { /* ignore */ }
  },

  // ─── SSE Event Handlers ───────────────────────────────────────────

  onWorkflowStarted: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onStepStarted: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onStepCompleted: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onStepFailed: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onStepRetried: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onStepBack: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onWorkflowCompleted: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onWorkflowFailed: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },

  onWorkflowCancelled: (data) => {
    const runId = data.runId as string;
    if (runId) get().refreshRun(runId);
  },
}));
