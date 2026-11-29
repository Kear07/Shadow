/**
 * WorkflowAPI — HTTP bridge for workflow backend API.
 * Talks to ghost-server /workflow and /wfrun endpoints.
 */

import { ghostClient } from '@/lib/http';

function getHeaders(directory?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (directory) h['x-opencode-directory'] = encodeURIComponent(directory);
  return h;
}

// ─── Wire Types (match Go backend JSON) ─────────────────────────────

export interface WorkflowStepWire {
  id: string;
  role: string;
  customLabel?: string;
  agentId?: string;
  agentName?: string;
  description: string;
  maxIterations: number;
  modelId?: string;
  thinkingBudget?: string;
  group?: string;
}

export interface WorkflowDefinitionWire {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStepWire[];
  createdAt: string;
  updatedAt: string;
}

export interface StepRunWire {
  id: string;
  runId: string;
  stepIndex: number;
  stepId: string;
  sessionId?: string;
  agentId?: string;
  status: string;
  iteration: number;
  output: string;
  outputHistory: Array<{ iteration: number; output: string; timestamp: number }>;
  error?: string;
  sentBackBy?: { stepIndex: number; role: string; reason?: string };
  events: Array<{ kind: string; timestamp: number; iteration: number; detail?: string }>;
  startedAt?: string;
  finishedAt?: string;
}

export interface WorkflowRunWire {
  id: string;
  workflowId: string;
  workflowName: string;
  status: string;
  task: string;
  directory?: string;
  currentStepIndex: number;
  totalIterations: number;
  startedAt: string;
  finishedAt?: string;
  error?: string;
  steps?: StepRunWire[];
}

export interface PaginatedRunsResponse {
  runs: WorkflowRunWire[];
  total: number;
  limit: number;
  offset: number;
}

// ─── Definitions CRUD ───────────────────────────────────────────────

export async function listWorkflows(): Promise<WorkflowDefinitionWire[]> {
  const res = await ghostClient.fetch('/workflow', { headers: getHeaders() });
  if (!res.ok) throw new Error(`listWorkflows: ${res.status}`);
  return res.json();
}

export async function createWorkflow(body: {
  name: string; description: string; steps: Omit<WorkflowStepWire, 'id'>[];
}): Promise<WorkflowDefinitionWire> {
  const res = await ghostClient.fetch('/workflow', {
    method: 'POST', headers: getHeaders(), body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`createWorkflow: ${res.status}`);
  return res.json();
}

export async function getWorkflow(id: string): Promise<WorkflowDefinitionWire> {
  const res = await ghostClient.fetch(`/workflow/${id}`, { headers: getHeaders() });
  if (!res.ok) throw new Error(`getWorkflow: ${res.status}`);
  return res.json();
}

export async function updateWorkflow(id: string, body: {
  name?: string; description?: string; steps?: WorkflowStepWire[];
}): Promise<void> {
  const res = await ghostClient.fetch(`/workflow/${id}`, {
    method: 'PUT', headers: getHeaders(), body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`updateWorkflow: ${res.status}`);
}

export async function deleteWorkflow(id: string): Promise<void> {
  const res = await ghostClient.fetch(`/workflow/${id}`, {
    method: 'DELETE', headers: getHeaders(),
  });
  if (!res.ok) throw new Error(`deleteWorkflow: ${res.status}`);
}

export async function duplicateWorkflow(id: string): Promise<WorkflowDefinitionWire> {
  const res = await ghostClient.fetch(`/workflow/${id}/duplicate`, {
    method: 'POST', headers: getHeaders(),
  });
  if (!res.ok) throw new Error(`duplicateWorkflow: ${res.status}`);
  return res.json();
}

// ─── Runs ───────────────────────────────────────────────────────────

export async function startRun(workflowId: string, task: string, directory?: string): Promise<WorkflowRunWire> {
  const res = await ghostClient.fetch(`/workflow/${workflowId}/run`, {
    method: 'POST', headers: getHeaders(directory), body: JSON.stringify({ task }),
  });
  if (!res.ok) throw new Error(`startRun: ${res.status}`);
  return res.json();
}

export async function listAllRuns(limit = 20, offset = 0): Promise<PaginatedRunsResponse> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const res = await ghostClient.fetch(`/workflow/runs?${params}`, { headers: getHeaders() });
  if (!res.ok) throw new Error(`listAllRuns: ${res.status}`);
  return res.json();
}

export async function getRun(runId: string): Promise<WorkflowRunWire> {
  const res = await ghostClient.fetch(`/wfrun/${runId}`, { headers: getHeaders() });
  if (!res.ok) throw new Error(`getRun: ${res.status}`);
  return res.json();
}

export async function deleteRun(runId: string): Promise<void> {
  const res = await ghostClient.fetch(`/wfrun/${runId}`, {
    method: 'DELETE', headers: getHeaders(),
  });
  if (!res.ok) throw new Error(`deleteRun: ${res.status}`);
}

export async function cancelRun(runId: string): Promise<void> {
  const res = await ghostClient.fetch(`/wfrun/${runId}/cancel`, {
    method: 'POST', headers: getHeaders(),
  });
  if (!res.ok) throw new Error(`cancelRun: ${res.status}`);
}

export async function resumeRun(runId: string): Promise<WorkflowRunWire> {
  const res = await ghostClient.fetch(`/wfrun/${runId}/resume`, {
    method: 'POST', headers: getHeaders(),
  });
  if (!res.ok) throw new Error(`resumeRun: ${res.status}`);
  return res.json();
}

export async function importWorkflows(data: {
  definitions: Array<Partial<Pick<WorkflowDefinitionWire, 'id' | 'createdAt' | 'updatedAt'>> & Omit<WorkflowDefinitionWire, 'id' | 'createdAt' | 'updatedAt'>>;
}): Promise<void> {
  const res = await ghostClient.fetch('/workflow/import', {
    method: 'POST', headers: getHeaders(), body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`importWorkflows: ${res.status}`);
}
