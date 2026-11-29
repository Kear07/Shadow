/**
 * Testes do backupService — camada de rede para backup/restore.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock GHOST_URL ─────────────────────────────────────────────────────────

vi.mock('@/lib/ghost-url', () => ({
  GHOST_URL: 'http://localhost:4070',
}))

// ── Mock fetch ────────────────────────────────────────────────────────────

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

import { backupService } from '../backupService'

// ── Helpers ───────────────────────────────────────────────────────────────

function mockOkResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  }
}

function mockErrorResponse(status: number, body: string) {
  return {
    ok: false,
    status,
    json: () => Promise.resolve({ error: body }),
    text: () => Promise.resolve(JSON.stringify({ error: body })),
  }
}

function mockTextErrorResponse(status: number, body: string) {
  return {
    ok: false,
    status,
    json: () => { throw new Error('not json') },
    text: () => Promise.resolve(body),
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('backupService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('list', () => {
    it('retorna backups e hasLocal do response', async () => {
      const data = { backups: [{ id: '1', name: 'b', size: 100, createdAt: '', day: '' }], hasLocal: false }
      mockFetch.mockResolvedValue(mockOkResponse(data))

      const result = await backupService.list()

      expect(mockFetch).toHaveBeenCalledWith('http://localhost:4070/backup/list')
      expect(result).toEqual(data)
    })

    it('lança erro quando response não é ok', async () => {
      mockFetch.mockResolvedValue(mockErrorResponse(500, 'server error'))

      await expect(backupService.list()).rejects.toThrow('server error')
    })

    it('usa texto raw quando body não é JSON válido', async () => {
      mockFetch.mockResolvedValue(mockTextErrorResponse(500, 'plain text error'))

      await expect(backupService.list()).rejects.toThrow('plain text error')
    })
  })

  describe('create', () => {
    it('chama POST /backup/create e retorna entry', async () => {
      const data = { entry: { id: 'new' }, cleaned: 1 }
      mockFetch.mockResolvedValue(mockOkResponse(data))

      const result = await backupService.create()

      expect(mockFetch).toHaveBeenCalledWith('http://localhost:4070/backup/create', { method: 'POST' })
      expect(result).toEqual(data)
    })

    it('lança erro quando create falha', async () => {
      mockFetch.mockResolvedValue(mockErrorResponse(507, 'quota exceeded'))

      await expect(backupService.create()).rejects.toThrow('quota exceeded')
    })
  })

  describe('restore', () => {
    it('chama POST /backup/restore com body JSON', async () => {
      mockFetch.mockResolvedValue(mockOkResponse({}))

      await backupService.restore({ backupId: 'b1', mode: 'full' })

      expect(mockFetch).toHaveBeenCalledWith('http://localhost:4070/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupId: 'b1', mode: 'full' }),
      })
    })

    it('passa categories quando mode é selective', async () => {
      mockFetch.mockResolvedValue(mockOkResponse({}))

      await backupService.restore({ backupId: 'b1', mode: 'selective', categories: ['agents', 'memories'] })

      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.categories).toEqual(['agents', 'memories'])
    })

    it('lança erro quando restore falha', async () => {
      mockFetch.mockResolvedValue(mockErrorResponse(409, 'checksum mismatch'))

      await expect(backupService.restore({ backupId: 'b1', mode: 'full' })).rejects.toThrow('checksum mismatch')
    })
  })

  describe('delete', () => {
    it('chama DELETE /backup/:id', async () => {
      mockFetch.mockResolvedValue(mockOkResponse({}))

      await backupService.delete('backup-123')

      expect(mockFetch).toHaveBeenCalledWith('http://localhost:4070/backup/backup-123', { method: 'DELETE' })
    })

    it('lança erro quando delete falha', async () => {
      mockFetch.mockResolvedValue(mockErrorResponse(403, 'forbidden'))

      await expect(backupService.delete('x')).rejects.toThrow('forbidden')
    })
  })

  describe('checkDriveScope', () => {
    it('retorna true quando scope está presente', async () => {
      mockFetch.mockResolvedValue(mockOkResponse({ hasDriveScope: true }))

      const result = await backupService.checkDriveScope()

      expect(mockFetch).toHaveBeenCalledWith('http://localhost:4070/backup/scope-check')
      expect(result).toBe(true)
    })

    it('retorna false quando scope está ausente', async () => {
      mockFetch.mockResolvedValue(mockOkResponse({ hasDriveScope: false }))

      const result = await backupService.checkDriveScope()

      expect(result).toBe(false)
    })

    it('retorna false quando response não é ok', async () => {
      mockFetch.mockResolvedValue({ ok: false, status: 401, text: () => Promise.resolve('') })

      const result = await backupService.checkDriveScope()

      expect(result).toBe(false)
    })
  })

  describe('handleResponse edge cases', () => {
    it('usa HTTP status como fallback quando body é vazio', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 502,
        text: () => Promise.resolve(''),
        json: () => Promise.reject(new Error('no body')),
      })

      await expect(backupService.list()).rejects.toThrow('HTTP 502')
    })
  })
})
