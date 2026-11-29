'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { DarkSelect } from './DarkSelect';
import { useWorkflowStore } from '../workflowStore';
import { STEP_ROLES, type StepRole, type WorkflowStep, type WorkflowDefinition } from '../types';
import * as api from '../workflowApi';

const EMPTY_STEP: Omit<WorkflowStep, 'id'> = {
  role: 'developer',
  description: '',
  maxIterations: 3,
};

function generateId() {
  return crypto.randomUUID?.() ?? `step-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ─── Step Card ──────────────────────────────────────────────────────

function StepCard({ step, index, total, onChange, onRemove, onMoveUp, onMoveDown }: {
  step: WorkflowStep;
  index: number;
  total: number;
  onChange: (s: WorkflowStep) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const role = STEP_ROLES[step.role] ?? STEP_ROLES.custom;

  return (
    <div className="relative">
      {/* Connector */}
      {index > 0 && (
        <div className="flex justify-center -mt-1 mb-1">
          <div className="w-px h-6 bg-[var(--ghost-border)]" />
        </div>
      )}

      <div className="rounded-lg border border-[var(--ghost-border)] bg-[var(--ghost-bg-secondary)] p-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="text-lg">{role.icon}</span>
            <span className="text-xs font-medium text-[var(--ghost-text-muted)] uppercase">
              Step {index + 1}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={onMoveUp} disabled={index === 0}
              className="p-1 rounded hover:bg-[var(--ghost-bg-tertiary)] disabled:opacity-30 text-xs">
              ↑
            </button>
            <button onClick={onMoveDown} disabled={index === total - 1}
              className="p-1 rounded hover:bg-[var(--ghost-bg-tertiary)] disabled:opacity-30 text-xs">
              ↓
            </button>
            <button onClick={onRemove}
              className="p-1 rounded hover:bg-red-500/10 text-red-400 text-xs ml-1">
              ✕
            </button>
          </div>
        </div>

        {/* Role selector */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="text-xs text-[var(--ghost-text-muted)] block mb-1">Role</label>
            <DarkSelect
              value={step.role}
              onChange={(v) => onChange({ ...step, role: v as StepRole })}
              options={Object.entries(STEP_ROLES).map(([key, info]) => ({ value: key, label: `${info.icon} ${info.label}` }))}
            />
          </div>
          <div>
            <label className="text-xs text-[var(--ghost-text-muted)] block mb-1">Label (opcional)</label>
            <input
              value={step.customLabel || ''}
              onChange={(e) => onChange({ ...step, customLabel: e.target.value || undefined })}
              placeholder={role.label}
              className="w-full rounded-md bg-[var(--ghost-bg-primary)] border border-[var(--ghost-border)] p-2 text-sm"
            />
          </div>
        </div>

        {/* Description */}
        <div className="mb-3">
          <label className="text-xs text-[var(--ghost-text-muted)] block mb-1">Descrição do step</label>
          <textarea
            value={step.description}
            onChange={(e) => onChange({ ...step, description: e.target.value })}
            placeholder="O que este step deve fazer..."
            rows={2}
            className="w-full rounded-md bg-[var(--ghost-bg-primary)] border border-[var(--ghost-border)] p-2 text-sm resize-none"
          />
        </div>

        {/* Max iterations + thinking */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-[var(--ghost-text-muted)] block mb-1">Max iterações</label>
            <input
              type="number" min={1} max={50}
              value={step.maxIterations}
              onChange={(e) => onChange({ ...step, maxIterations: Math.max(1, parseInt(e.target.value) || 1) })}
              className="w-full rounded-md bg-[var(--ghost-bg-primary)] border border-[var(--ghost-border)] p-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-[var(--ghost-text-muted)] block mb-1">Thinking</label>
            <DarkSelect
              value={step.thinkingBudget || ''}
              onChange={(v) => onChange({ ...step, thinkingBudget: v || undefined })}
              options={[
                { value: '', label: 'Desativado' },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'adaptive', label: 'Adaptive' },
              ]}
            />
          </div>
        </div>

        {/* Tool policy badge */}
        <div className="mt-3 flex items-center gap-2">
          <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--ghost-bg-tertiary)] text-[var(--ghost-text-muted)]">
            Tools: {role.toolPolicy}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── WorkflowBuilder ────────────────────────────────────────────────

export function WorkflowBuilder({ workflowId, onBack, onSaved }: {
  workflowId: string | null;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState<WorkflowStep[]>([
    { ...EMPTY_STEP, id: generateId() },
  ]);
  const [saving, setSaving] = useState(false);

  // Load existing workflow for editing
  useEffect(() => {
    if (!workflowId) return;
    api.getWorkflow(workflowId).then((w) => {
      setName(w.name);
      setDescription(w.description);
      setSteps(w.steps.map(s => ({ ...s, role: s.role as StepRole })));
    }).catch(console.error);
  }, [workflowId]);

  const addStep = () => {
    setSteps(prev => [...prev, { ...EMPTY_STEP, id: generateId() }]);
  };

  const updateStep = (index: number, step: WorkflowStep) => {
    setSteps(prev => prev.map((s, i) => i === index ? step : s));
  };

  const removeStep = (index: number) => {
    if (steps.length <= 1) return;
    setSteps(prev => prev.filter((_, i) => i !== index));
  };

  const moveStep = (from: number, to: number) => {
    setSteps(prev => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const handleSave = async () => {
    if (!name.trim() || steps.some(s => !s.description.trim())) return;
    setSaving(true);
    try {
      const store = useWorkflowStore.getState();
      if (workflowId) {
        await store.updateWorkflow(workflowId, { name, description, steps });
      } else {
        await store.createWorkflow(name, description, steps);
      }
      onSaved();
    } catch (err) {
      console.error('Failed to save workflow:', err);
    } finally {
      setSaving(false);
    }
  };

  const isValid = name.trim() && steps.length > 0 && steps.every(s => s.description.trim());

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--ghost-border)]">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-accent transition-colors" title="Voltar">
            <ArrowLeft className="h-4 w-4 text-muted-foreground" />
          </button>
          <h1 className="text-base font-semibold text-foreground">
            {workflowId ? 'Editar Workflow' : 'Novo Workflow'}
          </h1>
        </div>
        <button
          onClick={handleSave}
          disabled={!isValid || saving}
          className="px-4 py-2 text-sm rounded-md bg-[var(--ghost-accent)] text-white disabled:opacity-50 hover:opacity-90 transition-opacity"
        >
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent">
        {/* Name + Description */}
        <div className="space-y-3 mb-6">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do workflow"
            className="w-full rounded-md bg-[var(--ghost-bg-secondary)] border border-[var(--ghost-border)] p-3 text-lg font-medium focus:outline-none focus:ring-1 focus:ring-[var(--ghost-accent)]"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descrição (opcional)"
            rows={2}
            className="w-full rounded-md bg-[var(--ghost-bg-secondary)] border border-[var(--ghost-border)] p-3 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[var(--ghost-accent)]"
          />
        </div>

        {/* Steps */}
        <div className="space-y-0">
          {steps.map((step, i) => (
            <StepCard
              key={step.id}
              step={step}
              index={i}
              total={steps.length}
              onChange={(s) => updateStep(i, s)}
              onRemove={() => removeStep(i)}
              onMoveUp={() => moveStep(i, i - 1)}
              onMoveDown={() => moveStep(i, i + 1)}
            />
          ))}
        </div>

        {/* Add step button */}
        <div className="flex justify-center mt-4">
          <button
            onClick={addStep}
            className="px-4 py-2 text-sm rounded-md border border-dashed border-[var(--ghost-border)] hover:border-[var(--ghost-accent)] hover:text-[var(--ghost-accent)] transition-colors"
          >
            + Adicionar step
          </button>
        </div>
      </div>
    </div>
  );
}
