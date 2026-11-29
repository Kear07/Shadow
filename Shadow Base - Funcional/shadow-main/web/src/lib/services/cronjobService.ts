/**
 * Cronjob Service — network layer for scheduled agent tasks.
 *
 * Isolates all fetch() calls from the store, following the service layer guardrail.
 */

import { GHOST_URL } from "@/lib/ghost-url";
import type {
  Cronjob,
  CronjobStatus,
  CronjobRun,
  CreateCronjobInput,
} from "@/lib/ghost-defaults";

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.text();
    let message = body || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(body);
      if (parsed.error) message = parsed.error;
    } catch { /* body is not JSON — use raw text */ }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const cronjobService = {
  async list(): Promise<CronjobStatus[]> {
    const res = await fetch(`${GHOST_URL}/cronjob`);
    const data = await handleResponse<CronjobStatus[]>(res);
    return Array.isArray(data) ? data : [];
  },

  async create(input: CreateCronjobInput): Promise<Cronjob> {
    const res = await fetch(`${GHOST_URL}/cronjob`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return handleResponse<Cronjob>(res);
  },

  async update(id: string, input: Partial<CreateCronjobInput>): Promise<Cronjob> {
    const res = await fetch(`${GHOST_URL}/cronjob/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return handleResponse<Cronjob>(res);
  },

  async remove(id: string): Promise<void> {
    const res = await fetch(`${GHOST_URL}/cronjob/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(body || `HTTP ${res.status}`);
    }
  },

  async triggerRun(id: string): Promise<void> {
    const res = await fetch(`${GHOST_URL}/cronjob/${id}/run`, { method: "POST" });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(body || `HTTP ${res.status}`);
    }
  },

  async listRuns(id: string, limit = 20): Promise<CronjobRun[]> {
    const res = await fetch(`${GHOST_URL}/cronjob/${id}/runs?limit=${limit}`);
    const data = await handleResponse<CronjobRun[]>(res);
    return Array.isArray(data) ? data : [];
  },
} as const;
