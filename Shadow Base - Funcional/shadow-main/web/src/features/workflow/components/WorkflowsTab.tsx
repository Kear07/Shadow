'use client';

import { useEffect, useState } from 'react';
import { useWorkflowStore } from '../workflowStore';
import { STEP_ROLES, type WorkflowDefinition, type WorkflowRun } from '../types';
import { WorkflowBuilder } from './WorkflowBuilder';
import { WorkflowRunView } from './WorkflowRunView';

// ─── Status helpers ─────────────────────────────────────────────────

function statusColor(status: string) {
  switch (status) {
    case 'running': return 'bg-blue-500';
    case 'done': return 'bg-green-500';
    case 'failed': return 'bg-red-500';
    case 'cancelled': return 'bg-gray-500';
    default: return 'bg-gray-400';
  }
}

function statusLabel(status: string) {
  switch (status) {
    case 'running': return 'Rodando';
    case 'done': return 'Concluído';
    case 'failed': return 'Falhou';
    case 'cancelled': return 'Cancelado';
    default: return status;
  }
}

function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'agora';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}min atrás`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h atrás`;
  return `${Math.floor(seconds / 86400)}d atrás`;
}

// ─── Mini Pipeline ──────────────────────────────────────────────────

function MiniPipeline({ steps }: { steps: WorkflowDefinition['steps'] }) {
  return (
    <div className="flex items-center gap-1">
      {steps.map((step, i) => {
        const role = STEP_ROLES[step.role] ?? STEP_ROLES.custom;
        return (
          <div key={step.id} className="flex items-center gap-1">
            {i > 0 && <span className="text-[var(--ghost-text-muted)] text-xs">→</span>}
            <span title={step.customLabel || role.label} className="text-sm">
              {role.icon}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Run Task Input Dialog ──────────────────────────────────────────

function RunDialog({ workflow, onRun, onCancel }: {
  workflow: WorkflowDefinition;
  onRun: (task: string) => void;
  onCancel: () => void;
}) {
  const [task, setTask] = useState('');

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-[var(--ghost-bg-secondary)] rounded-lg p-6 w-[500px] shadow-xl">
        <h2 className="text-lg font-semibold mb-1">Executar: {workflow.name}</h2>
        <p className="text-sm text-[var(--ghost-text-muted)] mb-4">{workflow.description}</p>
        <textarea
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder="Descreva a tarefa para este workflow..."
          className="w-full h-32 rounded-md bg-[var(--ghost-bg-primary)] border border-[var(--ghost-border)] p-3 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[var(--ghost-accent)]"
          autoFocus
        />
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onCancel} className="px-4 py-2 text-sm rounded-md hover:bg-[var(--ghost-bg-tertiary)] transition-colors">
            Cancelar
          </button>
          <button
            onClick={() => task.trim() && onRun(task.trim())}
            disabled={!task.trim()}
            className="px-4 py-2 text-sm rounded-md bg-[var(--ghost-accent)] text-white disabled:opacity-50 hover:opacity-90 transition-opacity"
          >
            Executar
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── WorkflowsTab ───────────────────────────────────────────────────

export function WorkflowsTab() {
  const store = useWorkflowStore();
  const [runDialog, setRunDialog] = useState<WorkflowDefinition | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  useEffect(() => {
    if (!store.loaded) store.loadFromBackend();
  }, [store.loaded]);

  // ─── View Router ────────────────────────────────────────────────

  if (store.view === 'builder') {
    return (
      <WorkflowBuilder
        workflowId={store.editingId}
        onBack={store.backToList}
        onSaved={() => { store.loadFromBackend(); store.backToList(); }}
      />
    );
  }

  if (store.view === 'run' && store.viewingRunId) {
    return (
      <WorkflowRunView
        runId={store.viewingRunId}
        onBack={store.backToList}
      />
    );
  }

  // ─── List View ──────────────────────────────────────────────────

  const handleStartRun = async (task: string) => {
    if (!runDialog) return;
    try {
      const run = await store.startRun(runDialog.id, task);
      setRunDialog(null);
      store.viewRun(run.id);
    } catch (err) {
      console.error('Failed to start run:', err);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--ghost-border)]">
        <div>
          <h1 className="text-xl font-semibold">Workflows</h1>
          <p className="text-sm text-[var(--ghost-text-muted)]">
            Automações multi-step com agentes especializados
          </p>
        </div>
        <button
          onClick={() => store.setView('builder')}
          className="px-4 py-2 text-sm rounded-md bg-[var(--ghost-accent)] text-white hover:opacity-90 transition-opacity"
        >
          + Novo Workflow
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-8 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent">
        {/* Definitions */}
        <section>
          <h2 className="text-sm font-medium text-[var(--ghost-text-muted)] uppercase tracking-wider mb-3">
            Workflows ({store.definitions.length})
          </h2>
          {store.definitions.length === 0 ? (
            <div className="text-center py-12 text-[var(--ghost-text-muted)]">
              <p className="text-lg mb-2">Nenhum workflow criado</p>
              <p className="text-sm">Crie seu primeiro workflow clicando em "+ Novo Workflow"</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {store.definitions.map((def) => (
                <div
                  key={def.id}
                  className="flex items-center justify-between p-4 rounded-lg bg-[var(--ghost-bg-secondary)] border border-[var(--ghost-border)] hover:border-[var(--ghost-accent)]/30 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3">
                      <h3 className="font-medium truncate">{def.name}</h3>
                      <MiniPipeline steps={def.steps} />
                    </div>
                    <p className="text-sm text-[var(--ghost-text-muted)] mt-1 truncate">
                      {def.description || `${def.steps.length} steps`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 ml-4">
                    <button
                      onClick={() => setRunDialog(def)}
                      className="px-3 py-1.5 text-xs rounded-md bg-[var(--ghost-accent)] text-white hover:opacity-90"
                    >
                      Executar
                    </button>
                    <button
                      onClick={() => store.editWorkflow(def.id)}
                      className="px-3 py-1.5 text-xs rounded-md hover:bg-[var(--ghost-bg-tertiary)]"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => store.duplicateWorkflow(def.id)}
                      className="px-3 py-1.5 text-xs rounded-md hover:bg-[var(--ghost-bg-tertiary)]"
                    >
                      Duplicar
                    </button>
                    <button
                      onClick={() => setDeleteConfirm(def.id)}
                      className="px-3 py-1.5 text-xs rounded-md text-red-400 hover:bg-red-500/10"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Runs */}
        {store.runs.length > 0 && (
          <section>
            <h2 className="text-sm font-medium text-[var(--ghost-text-muted)] uppercase tracking-wider mb-3">
              Execuções Recentes ({store.totalRuns})
            </h2>
            <div className="grid gap-2">
              {store.runs.slice(0, 20).map((run) => (
                <button
                  key={run.id}
                  onClick={() => store.viewRun(run.id)}
                  className="flex items-center gap-3 p-3 rounded-lg bg-[var(--ghost-bg-secondary)] border border-[var(--ghost-border)] hover:border-[var(--ghost-accent)]/30 transition-colors text-left w-full"
                >
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${statusColor(run.status)}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">{run.workflowName}</span>
                      <span className="text-xs text-[var(--ghost-text-muted)]">{statusLabel(run.status)}</span>
                    </div>
                    <p className="text-xs text-[var(--ghost-text-muted)] truncate mt-0.5">{run.task}</p>
                  </div>
                  <span className="text-xs text-[var(--ghost-text-muted)] flex-shrink-0">
                    {timeAgo(run.startedAt)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Dialogs */}
      {runDialog && (
        <RunDialog
          workflow={runDialog}
          onRun={handleStartRun}
          onCancel={() => setRunDialog(null)}
        />
      )}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-[var(--ghost-bg-secondary)] rounded-lg p-6 w-[400px] shadow-xl">
            <h2 className="text-lg font-semibold mb-2">Excluir workflow?</h2>
            <p className="text-sm text-[var(--ghost-text-muted)] mb-4">
              Isso vai excluir o workflow e todas as execuções associadas. Essa ação não pode ser desfeita.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteConfirm(null)} className="px-4 py-2 text-sm rounded-md hover:bg-[var(--ghost-bg-tertiary)]">
                Cancelar
              </button>
              <button
                onClick={() => { store.deleteWorkflow(deleteConfirm); setDeleteConfirm(null); }}
                className="px-4 py-2 text-sm rounded-md bg-red-500 text-white hover:bg-red-600"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default WorkflowsTab;
