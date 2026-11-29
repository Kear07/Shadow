/**
 * Backup Service — network layer for backup/restore operations.
 *
 * Isolates all fetch() calls from the store, following the service layer guardrail.
 */

import { GHOST_URL } from '@/lib/ghost-url'

export interface BackupEntryDTO {
  id: string
  name: string
  size: number
  createdAt: string
  day: string
  stats?: {
    sessions: number
    messages: number
    agents: number
    memories: number
  }
}

interface ListBackupsResponse {
  backups: BackupEntryDTO[]
  hasLocal: boolean
}

interface CreateBackupResponse {
  entry: BackupEntryDTO
  cleaned: number
}

type RestoreMode = 'full' | 'selective' | 'skip'
type Category = 'agents' | 'sessions' | 'memories' | 'plans' | 'skills' | 'workflows' | 'plugins' | 'config'

interface RestoreRequest {
  backupId: string
  mode: RestoreMode
  categories?: Category[]
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.text()
    let message = body || `HTTP ${res.status}`
    try {
      const parsed = JSON.parse(body)
      if (parsed.error) message = parsed.error
    } catch { /* body is not JSON — use raw text */ }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export const backupService = {
  async list(): Promise<ListBackupsResponse> {
    const res = await fetch(`${GHOST_URL}/backup/list`)
    return handleResponse<ListBackupsResponse>(res)
  },

  async create(): Promise<CreateBackupResponse> {
    const res = await fetch(`${GHOST_URL}/backup/create`, { method: 'POST' })
    return handleResponse<CreateBackupResponse>(res)
  },

  async restore(req: RestoreRequest): Promise<void> {
    const res = await fetch(`${GHOST_URL}/backup/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    })
    await handleResponse(res)
  },

  async delete(backupId: string): Promise<void> {
    const res = await fetch(`${GHOST_URL}/backup/${backupId}`, { method: 'DELETE' })
    await handleResponse(res)
  },

  async checkDriveScope(): Promise<boolean> {
    const res = await fetch(`${GHOST_URL}/backup/scope-check`)
    if (!res.ok) return false
    const data: { hasDriveScope: boolean } = await res.json()
    return data.hasDriveScope
  },
} as const
