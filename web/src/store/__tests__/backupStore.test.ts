/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useBackupStore } from '../backupStore'

// ── Mock backupService ────────────────────────────────────────────────────

const mockService = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  restore: vi.fn(),
  delete: vi.fn(),
  checkDriveScope: vi.fn(),
}))

vi.mock('@/lib/services/backupService', () => ({
  backupService: mockService,
}))

// ── Helpers ───────────────────────────────────────────────────────────────

function resetStore() {
  useBackupStore.setState({
    entries: [],
    hasLocal: true,
    progress: null,
    loading: false,
    error: null,
    hasDriveScope: null,
  })
}

describe('backupStore', () => {
  beforeEach(() => {
    resetStore()
    vi.clearAllMocks()
  })

  describe('fetchBackups', () => {
    it('popula entries e hasLocal do response', async () => {
      const entries = [{ id: '1', name: 'b.tar.gz', size: 100, createdAt: '2026-04-06T10:00:00Z', day: '2026-04-06' }]
      mockService.list.mockResolvedValue({ backups: entries, hasLocal: false })

      await useBackupStore.getState().fetchBackups()

      const state = useBackupStore.getState()
      expect(state.entries).toEqual(entries)
      expect(state.hasLocal).toBe(false)
      expect(state.loading).toBe(false)
      expect(state.error).toBeNull()
    })

    it('seta error quando service falha', async () => {
      mockService.list.mockRejectedValue(new Error('network error'))

      await useBackupStore.getState().fetchBackups()

      const state = useBackupStore.getState()
      expect(state.entries).toEqual([])
      expect(state.loading).toBe(false)
      expect(state.error).toBe('network error')
    })

    it('seta loading durante fetch', async () => {
      let resolveList!: (v: unknown) => void
      mockService.list.mockReturnValue(new Promise(r => { resolveList = r }))

      const promise = useBackupStore.getState().fetchBackups()
      expect(useBackupStore.getState().loading).toBe(true)

      resolveList({ backups: [], hasLocal: true })
      await promise
      expect(useBackupStore.getState().loading).toBe(false)
    })
  })

  describe('createBackup', () => {
    it('chama service.create e reseta progress', async () => {
      mockService.create.mockResolvedValue({ entry: { id: 'new' }, cleaned: 0 })
      mockService.list.mockResolvedValue({ backups: [], hasLocal: true })

      await useBackupStore.getState().createBackup()

      expect(mockService.create).toHaveBeenCalledOnce()
      expect(useBackupStore.getState().progress).toBeNull()
    })

    it('seta error quando create falha', async () => {
      mockService.create.mockRejectedValue(new Error('quota exceeded'))

      await useBackupStore.getState().createBackup()

      expect(useBackupStore.getState().error).toBe('quota exceeded')
      expect(useBackupStore.getState().progress).toBeNull()
    })
  })

  describe('restoreBackup', () => {
    it('skip mode não chama service', async () => {
      await useBackupStore.getState().restoreBackup('id', 'skip')

      expect(mockService.restore).not.toHaveBeenCalled()
    })

    it('full mode chama service com backupId e mode', async () => {
      mockService.restore.mockResolvedValue(undefined)

      await useBackupStore.getState().restoreBackup('backup-1', 'full')

      expect(mockService.restore).toHaveBeenCalledWith({
        backupId: 'backup-1',
        mode: 'full',
        categories: undefined,
      })
    })

    it('selective mode passa categories', async () => {
      mockService.restore.mockResolvedValue(undefined)

      await useBackupStore.getState().restoreBackup('backup-1', 'selective', ['agents', 'memories'])

      expect(mockService.restore).toHaveBeenCalledWith({
        backupId: 'backup-1',
        mode: 'selective',
        categories: ['agents', 'memories'],
      })
    })

    it('seta error quando restore falha', async () => {
      mockService.restore.mockRejectedValue(new Error('checksum mismatch'))

      await useBackupStore.getState().restoreBackup('id', 'full')

      expect(useBackupStore.getState().error).toBe('checksum mismatch')
    })
  })

  describe('deleteBackup', () => {
    it('remove entry do state local', async () => {
      useBackupStore.setState({
        entries: [
          { id: '1', name: 'a', size: 1, createdAt: '', day: '' },
          { id: '2', name: 'b', size: 2, createdAt: '', day: '' },
        ],
      })
      mockService.delete.mockResolvedValue(undefined)

      await useBackupStore.getState().deleteBackup('1')

      expect(useBackupStore.getState().entries).toHaveLength(1)
      expect(useBackupStore.getState().entries[0].id).toBe('2')
    })

    it('seta error quando delete falha', async () => {
      mockService.delete.mockRejectedValue(new Error('forbidden'))

      await useBackupStore.getState().deleteBackup('1')

      expect(useBackupStore.getState().error).toBe('forbidden')
    })
  })

  describe('handleProgressEvent', () => {
    it('atualiza progress no state', () => {
      useBackupStore.getState().handleProgressEvent({
        phase: 'uploading',
        progress: 0.5,
        message: 'Enviando...',
      })

      expect(useBackupStore.getState().progress).toEqual({
        phase: 'uploading',
        progress: 0.5,
        message: 'Enviando...',
      })
    })
  })

  describe('handleRestoredEvent', () => {
    it('reseta progress e re-fetcha backups', async () => {
      useBackupStore.setState({ progress: { phase: 'restoring', progress: 0.8, message: 'x' } })
      mockService.list.mockResolvedValue({ backups: [], hasLocal: true })

      useBackupStore.getState().handleRestoredEvent()

      expect(useBackupStore.getState().progress).toBeNull()
    })
  })

  describe('clearError', () => {
    it('limpa error', () => {
      useBackupStore.setState({ error: 'some error' })
      useBackupStore.getState().clearError()
      expect(useBackupStore.getState().error).toBeNull()
    })
  })

  describe('checkDriveScope', () => {
    it('seta hasDriveScope true quando service retorna true', async () => {
      mockService.checkDriveScope.mockResolvedValue(true)

      await useBackupStore.getState().checkDriveScope()

      expect(useBackupStore.getState().hasDriveScope).toBe(true)
    })

    it('seta hasDriveScope false quando service retorna false', async () => {
      mockService.checkDriveScope.mockResolvedValue(false)

      await useBackupStore.getState().checkDriveScope()

      expect(useBackupStore.getState().hasDriveScope).toBe(false)
    })

    it('seta hasDriveScope false quando service falha', async () => {
      mockService.checkDriveScope.mockRejectedValue(new Error('network'))

      await useBackupStore.getState().checkDriveScope()

      expect(useBackupStore.getState().hasDriveScope).toBe(false)
    })
  })
})
