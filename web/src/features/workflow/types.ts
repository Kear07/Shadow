// ─── Step Roles ──────────────────────────────────────────────────────

export type StepRole = 'planner' | 'designer' | 'developer' | 'tester' | 'reviewer' | 'qa' | 'custom';

export interface RoleInfo {
  label: string;
  color: string;
  icon: string;
  toolPolicy: string;
}

export const STEP_ROLES: Record<StepRole, RoleInfo> = {
  planner:   { label: 'Planner',   color: 'text-blue-400',   icon: '📋', toolPolicy: 'read-only' },
  designer:  { label: 'Designer',  color: 'text-purple-400', icon: '🎨', toolPolicy: 'read-only' },
  developer: { label: 'Developer', color: 'text-green-400',  icon: '💻', toolPolicy: 'full' },
  tester:    { label: 'Tester',    color: 'text-yellow-400', icon: '🧪', toolPolicy: 'test-only' },
  reviewer:  { label: 'Reviewer',  color: 'text-orange-400', icon: '🔍', toolPolicy: 'read-only' },
  qa:        { label: 'QA',        color: 'text-red-400',    icon: '✅', toolPolicy: 'read-only' },
  custom:    { label: 'Custom',    color: 'text-gray-400',   icon: '⚙️', toolPolicy: 'full' },
};

// ─── Domain Types ────────────────────────────────────────────────────

export interface WorkflowStep {
  id: string;
  role: StepRole;
  customLabel?: string;
  agentId?: string;
  agentName?: string;
  description: string;
  maxIterations: number;
  modelId?: string;
  thinkingBudget?: string;
  group?: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
  createdAt: Date;
  updatedAt: Date;
}

export interface StepEvent {
  kind: string;
  timestamp: number;
  iteration: number;
  detail?: string;
}

export interface StepRun {
  id: string;
  runId: string;
  stepIndex: number;
  stepId: string;
  sessionId?: string;
  agentId?: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  iteration: number;
  output: string;
  outputHistory: Array<{ iteration: number; output: string; timestamp: number }>;
  error?: string;
  sentBackBy?: { stepIndex: number; role: string; reason?: string };
  events: StepEvent[];
  startedAt?: Date;
  finishedAt?: Date;
}

export type RunStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  status: RunStatus;
  task: string;
  directory?: string;
  currentStepIndex: number;
  totalIterations: number;
  startedAt: Date;
  finishedAt?: Date;
  error?: string;
  steps: StepRun[];
}

// ─── View State ──────────────────────────────────────────────────────

export type WorkflowView = 'list' | 'builder' | 'run';
