/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DriveAuthBanner } from '../DriveAuthBanner'

// ── Mocks ─────────────────────────────────────────────────────────────────

const mockBackupStore = vi.hoisted(() => ({
  hasDriveScope: null as boolean | null,
  checkDriveScope: vi.fn(),
}))

const mockSSOStore = vi.hoisted(() => ({
  status: 'connected' as string,
  logout: vi.fn(),
  startLogin: vi.fn(),
}))

const mockFlagsStore = vi.hoisted(() => ({
  isEnabled: vi.fn().mockReturnValue(true),
}))

vi.mock('@/store/backupStore', () => ({
  useBackupStore: (sel: (s: typeof mockBackupStore) => unknown) => sel(mockBackupStore),
}))

vi.mock('@/features/sso/store/ssoStore', () => ({
  useSSOStore: (sel: (s: typeof mockSSOStore) => unknown) => sel(mockSSOStore),
}))

vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (sel: (s: typeof mockFlagsStore) => unknown) => sel(mockFlagsStore),
}))

vi.mock('@/lib/flags/keys.generated', () => ({
  FLAGS: { BACKUP: { key: 'shadow_is_enable_backup' } },
}))

describe('DriveAuthBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBackupStore.hasDriveScope = null
    mockSSOStore.status = 'connected'
    mockFlagsStore.isEnabled.mockReturnValue(true)
    mockSSOStore.logout.mockResolvedValue(undefined)
    mockSSOStore.startLogin.mockResolvedValue('https://accounts.google.com/auth')
    sessionStorage.clear()
  })

  it('renderiza nada quando scope é null (não checado ainda)', () => {
    mockBackupStore.hasDriveScope = null
    const { container } = render(<DriveAuthBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renderiza nada quando scope é true', () => {
    mockBackupStore.hasDriveScope = true
    const { container } = render(<DriveAuthBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renderiza banner quando scope é false', () => {
    mockBackupStore.hasDriveScope = false
    render(<DriveAuthBanner />)
    expect(screen.getByText('Backup no Google Drive disponível')).toBeTruthy()
    expect(screen.getByText(/Reconecte sua conta Google/)).toBeTruthy()
  })

  it('renderiza nada quando flag está desabilitada', () => {
    mockBackupStore.hasDriveScope = false
    mockFlagsStore.isEnabled.mockReturnValue(false)
    const { container } = render(<DriveAuthBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renderiza nada quando SSO não está conectado', () => {
    mockBackupStore.hasDriveScope = false
    mockSSOStore.status = 'disconnected'
    const { container } = render(<DriveAuthBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('dismiss esconde o banner via sessionStorage', () => {
    mockBackupStore.hasDriveScope = false
    const { rerender, container } = render(<DriveAuthBanner />)

    fireEvent.click(screen.getByText('Depois'))
    rerender(<DriveAuthBanner />)

    expect(container.firstChild).toBeNull()
    expect(sessionStorage.getItem('drive-auth-banner-dismissed')).toBe('1')
  })

  it('clique em Reconectar chama logout + startLogin', async () => {
    mockBackupStore.hasDriveScope = false

    render(<DriveAuthBanner />)
    fireEvent.click(screen.getByText('Reconectar Google'))

    await vi.waitFor(() => {
      expect(mockSSOStore.logout).toHaveBeenCalledOnce()
      expect(mockSSOStore.startLogin).toHaveBeenCalledOnce()
    })
  })
})
