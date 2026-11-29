'use client';

import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useWorkflowStore } from '../workflowStore';
import { STEP_ROLES, type WorkflowRun, type StepRun } from '../types';

// ─── Helpers ────────────────────────────────────────────────────────

function statusIcon(status: string) {
  switch (status) {
    case 'running': return '⏳';
    case 'done': return '✅';
    case 'failed': return '❌';
    case 'skipped': return '⏭️';
    case 'pending': return '⏸️';
    default: return '•';
  }
}

function statusColor(status: string) {
  switch (status) {
    case 'running': return 'border-blue-500 bg-blue-500/5';
    case 'done': return 'border-green-500/30 bg-green-500/5';
    case 'failed': return 'border-red-500/30 bg-red-500/5';
    case 'skipped': return 'border-gray-500/30 bg-gray-500/5';
    default: return 'border-[var(--ghost-border)]';
  }
}

function formatDuration(start?: Date, end?: Date): string {
  if (!start) return '';
  const ms = (end ?? new Date()).getTime() - start.getTime();
  if (ms < 1000) return '<1s';
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

// ─── Step Detail Card ───────────────────────────────────────────────

function StepRunCard({ stepRun, stepIndex, workflowSteps }: {
  stepRun: StepRun;
  stepIndex: number;
  workflowSteps?: WorkflowRun['steps'];
}) {
  const isExpanded = stepRun.status === 'running' || stepRun.status === 'failed';

  return (
    <div className={`rounded-lg border p-4 transition-colors ${statusColor(stepRun.status)}`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-lg">{statusIcon(stepRun.status)}</span>
          <span className="font-medium text-sm">Step {stepIndex + 1}</span>
          {stepRun.iteration > 1 && (
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-[var(--ghost-bg-tertiary)] text-[var(--ghost-text-muted)]">
              Iteração {stepRun.iteration}
            </span>
          )}
        </div>
        <span className="text-xs text-[var(--ghost-text-muted)]">
          {formatDuration(stepRun.startedAt, stepRun.finishedAt)}
        </span>
      </div>

      {/* Output (expandable) */}
      {(isExpanded || stepRun.output) && (
        <div className="mt-3">
          {stepRun.error && (
            <div className="text-sm text-red-400 bg-red-500/10 rounded p-2 mb-2">
              {stepRun.error}
            </div>
          )}
          {stepRun.output && (
            <div className="text-sm text-[var(--ghost-text-secondary)] bg-[var(--ghost-bg-primary)] rounded p-3 max-h-60 overflow-y-auto whitespace-pre-wrap font-mono text-xs">
              {stepRun.output}
            </div>
          )}
        </div>
      )}

      {/* Sent back info */}
      {stepRun.sentBackBy && (
        <div className="mt-2 text-xs text-yellow-400 bg-yellow-500/10 rounded p-2">
          Retornado pelo step {stepRun.sentBackBy.stepIndex + 1}
          {stepRun.sentBackBy.reason && `: ${stepRun.sentBackBy.reason}`}
        </div>
      )}

      {/* Activity log */}
      {stepRun.events.length > 0 && isExpanded && (
        <div className="mt-3 space-y-1">
          {stepRun.events.slice(-5).map((evt, i) => (
            <div key={i} className="text-xs text-[var(--ghost-text-muted)] flex items-center gap-2">
              <span className="opacity-50">{new Date(evt.timestamp).toLocaleTimeString()}</span>
              <span>{evt.kind}</span>
              {evt.detail && <span className="truncate max-w-[200px]">{evt.detail}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── WorkflowRunView ────────────────────────────────────────────────

export function WorkflowRunView({ runId, onBack }: {
  runId: string;
  onBack: () => void;
}) {
  const store = useWorkflowStore();
  const run = store.runs.find(r => r.id === runId);

  // Auto-refresh while running
  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const interval = setInterval(() => store.refreshRun(runId), 3000);
    return () => clearInterval(interval);
  }, [runId, run?.status]);

  // Initial load
  useEffect(() => {
    store.refreshRun(runId);
  }, [runId]);

  if (!run) {
    return (
      <div className="flex flex-col h-full items-center justify-center text-[var(--ghost-text-muted)]">
        <p>Carregando execução...</p>
      </div>
    );
  }

  const runStatusLabel = {
    running: 'Rodando',
    done: 'Concluído',
    failed: 'Falhou',
    cancelled: 'Cancelado',
  }[run.status] ?? run.status;

  const runStatusColor = {
    running: 'text-blue-400',
    done: 'text-green-400',
    failed: 'text-red-400',
    cancelled: 'text-gray-400',
  }[run.status] ?? '';

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--ghost-border)]">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-accent transition-colors" title="Voltar">
            <ArrowLeft className="h-4 w-4 text-muted-foreground" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold">{run.workflowName}</h1>
              <span className={`text-sm font-medium ${runStatusColor}`}>{runStatusLabel}</span>
            </div>
            <p className="text-xs text-[var(--ghost-text-muted)] truncate max-w-md">{run.task}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {run.status === 'running' && (
            <button
              onClick={() => store.cancelRun(runId)}
              className="px-3 py-1.5 text-xs rounded-md text-red-400 border border-red-500/30 hover:bg-red-500/10"
            >
              Cancelar
            </button>
          )}
          {(run.status === 'failed' || run.status === 'cancelled') && (
            <button
              onClick={() => { /* TODO: resumeRun */ }}
              className="px-3 py-1.5 text-xs rounded-md bg-[var(--ghost-accent)] text-white hover:opacity-90"
            >
              Retomar
            </button>
          )}
          <button
            onClick={() => store.deleteRun(runId).then(onBack)}
            className="px-3 py-1.5 text-xs rounded-md text-red-400 hover:bg-red-500/10"
          >
            Excluir
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="px-6 py-2 border-b border-[var(--ghost-border)]">
        <div className="flex items-center gap-2 text-xs text-[var(--ghost-text-muted)]">
          <span>Step {run.currentStepIndex + 1} de {run.steps.length}</span>
          <span>•</span>
          <span>{run.totalIterations} iterações</span>
          <span>•</span>
          <span>{formatDuration(run.startedAt, run.finishedAt)}</span>
        </div>
        <div className="mt-1.5 w-full h-1.5 bg-[var(--ghost-bg-tertiary)] rounded-full overflow-hidden">
          <div
            className="h-full bg-[var(--ghost-accent)] rounded-full transition-all duration-500"
            style={{
              width: run.steps.length > 0
                ? `${(run.steps.filter(s => s.status === 'done').length / run.steps.length) * 100}%`
                : '0%'
            }}
          />
        </div>
      </div>

      {/* Steps */}
      <div className="flex-1 overflow-y-auto p-6 space-y-3">
        {run.error && (
          <div className="text-sm text-red-400 bg-red-500/10 rounded-lg p-4 border border-red-500/20">
            {run.error}
          </div>
        )}
        {run.steps.map((stepRun, i) => (
          <StepRunCard
            key={stepRun.id}
            stepRun={stepRun}
            stepIndex={i}
          />
        ))}
      </div>
    </div>
  );
}
