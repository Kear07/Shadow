/**
 * Backup Store — global backup/restore state via Zustand.
 *
 * Manages operation status, backup list, and progress.
 * Consumes SSE events "backup.progress" and "backup.restored" for reactivity.
 */

import { create } from 'zustand'
import { backupService } from '@/lib/services/backupService'

// ─── Types ─────────────────────────────────────────────────────────────────

interface BackupEntry {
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

interface BackupProgress {
  phase: string
  progress: number
  message: string
}

type RestoreMode = 'full' | 'selective' | 'skip'
type Category = 'agents' | 'sessions' | 'memories' | 'plans' | 'skills' | 'workflows' | 'plugins' | 'config'

interface BackupState {
  entries: BackupEntry[]
  hasLocal: boolean
  progress: BackupProgress | null
  loading: boolean
  error: string | null
  /** Whether the Drive token includes drive.appdata scope — null = unchecked */
  hasDriveScope: boolean | null

  fetchBackups: () => Promise<void>
  createBackup: () => Promise<void>
  restoreBackup: (backupId: string, mode: RestoreMode, categories?: Category[]) => Promise<void>
  deleteBackup: (backupId: string) => Promise<void>
  checkDriveScope: () => Promise<void>
  handleProgressEvent: (data: BackupProgress) => void
  handleRestoredEvent: () => void
  clearError: () => void
}

// ─── Store ─────────────────────────────────────────────────────────────────

export const useBackupStore = create<BackupState>((set, get) => ({
  entries: [],
  hasLocal: true,
  progress: null,
  loading: false,
  error: null,
  hasDriveScope: null,

  fetchBackups: async () => {
    set({ loading: true, error: null })
    try {
      const data = await backupService.list()
      set({
        entries: data.backups ?? [],
        hasLocal: data.hasLocal ?? true,
        loading: false,
      })
    } catch (err) {
      set({ loading: false, error: (err as Error).message })
    }
  },

  createBackup: async () => {
    set({ error: null, progress: { phase: 'exporting', progress: 0, message: 'Iniciando...' } })
    try {
      await backupService.create()
      set({ progress: null })
      void get().fetchBackups()
    } catch (err) {
      set({ progress: null, error: (err as Error).message })
    }
  },

  restoreBackup: async (backupId, mode, categories) => {
    if (mode === 'skip') return
    set({ error: null, progress: { phase: 'downloading', progress: 0, message: 'Iniciando...' } })
    try {
      await backupService.restore({ backupId, mode, categories })
      set({ progress: null })
    } catch (err) {
      set({ progress: null, error: (err as Error).message })
    }
  },

  deleteBackup: async (backupId) => {
    set({ error: null })
    try {
      await backupService.delete(backupId)
      set((s) => ({ entries: s.entries.filter((e) => e.id !== backupId) }))
    } catch (err) {
      set({ error: (err as Error).message })
    }
  },

  handleProgressEvent: (data) => {
    set({ progress: data })
  },

  handleRestoredEvent: () => {
    set({ progress: null })
    void get().fetchBackups()
  },

  checkDriveScope: async () => {
    try {
      const has = await backupService.checkDriveScope()
      set({ hasDriveScope: has })
    } catch {
      // Network error or 401/404 — assume scope missing
      set({ hasDriveScope: false })
    }
  },

  clearError: () => set({ error: null }),
}))
