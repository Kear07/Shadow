/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import React from 'react'

// ── Store mocks ───────────────────────────────────────────────────────────

const backupState = vi.hoisted(() => ({
  entries: [] as Array<{
    id: string; name: string; size: number; createdAt: string; day: string
    stats?: { sessions: number; agents: number; memories: number }
  }>,
  progress: null as { phase: string; progress: number; message: string } | null,
  loading: false,
  error: null as string | null,
  hasDriveScope: true as boolean | null,
  fetchBackups: vi.fn(),
  createBackup: vi.fn(),
  restoreBackup: vi.fn(),
  deleteBackup: vi.fn(),
  clearError: vi.fn(),
  checkDriveScope: vi.fn(),
}))

const ssoState = vi.hoisted(() => ({
  user: null as { email: string } | null,
  status: 'connected' as string,
  logout: vi.fn().mockResolvedValue(undefined),
  startLogin: vi.fn().mockResolvedValue('https://login.example.com'),
}))

vi.mock('@/store/backupStore', () => {
  const store = Object.assign(
    (sel?: (s: typeof backupState) => unknown) => sel ? sel(backupState) : backupState,
    { getState: () => backupState, setState: vi.fn(), subscribe: vi.fn() },
  )
  return { useBackupStore: store }
})

vi.mock('@/features/sso/store/ssoStore', () => {
  const store = Object.assign(
    (sel?: (s: typeof ssoState) => unknown) => sel ? sel(ssoState) : ssoState,
    { getState: () => ssoState, setState: vi.fn(), subscribe: vi.fn() },
  )
  return { useSSOStore: store }
})

// ── DS mocks ──────────────────────────────────────────────────────────────

vi.mock('@/design-system', () => ({
  BackupTimeline: ({ entries, onRestore, onDelete, isLoading }: {
    entries: unknown[]; onRestore: (e: unknown) => void; onDelete: (e: unknown) => void; isLoading?: boolean
  }) =>
    React.createElement('div', { 'data-testid': 'timeline', 'data-loading': isLoading },
      entries.map((e: unknown, i: number) =>
        React.createElement('div', { key: i, 'data-testid': `entry-${i}` },
          React.createElement('button', { 'data-testid': `restore-${i}`, onClick: () => onRestore(e) }),
          React.createElement('button', { 'data-testid': `delete-${i}`, onClick: () => onDelete(e) }),
        ),
      ),
    ),
  BackupProgressOverlay: ({ phase, message }: { phase: string; message: string }) =>
    React.createElement('div', { 'data-testid': 'progress', 'data-phase': phase }, message),
  Button: ({ children, onClick, disabled, className }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) =>
    React.createElement('button', { onClick, disabled, className }, children),
  ConfirmDialog: ({ open, onConfirm, onClose, title }: { open: boolean; onConfirm: () => void; onClose: () => void; title: string }) =>
    open ? React.createElement('div', { 'data-testid': 'confirm-dialog', 'data-title': title },
      React.createElement('button', { 'data-testid': 'confirm-btn', onClick: onConfirm }),
      React.createElement('button', { 'data-testid': 'confirm-close', onClick: onClose }),
    ) : null,
  Dialog: ({ open, title, children, onClose }: { open: boolean; title: string; children: React.ReactNode; onClose: () => void }) =>
    open ? React.createElement('div', { 'data-testid': 'dialog', 'data-title': title }, children,
      React.createElement('button', { 'data-testid': 'dialog-close', onClick: onClose }),
    ) : null,
  Badge: ({ children }: { children: React.ReactNode }) =>
    React.createElement('span', { 'data-testid': 'badge' }, children),
  ErrorBanner: ({ message, onDismiss }: { message: string; onDismiss: () => void }) =>
    React.createElement('div', { 'data-testid': 'error-banner', onClick: onDismiss }, message),
  SettingsPageLayout: ({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'settings-layout', 'data-title': title, 'data-subtitle': subtitle }, children),
  SegmentedControl: ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) =>
    React.createElement('div', { 'data-testid': 'segmented' },
      ...options.map(o => React.createElement('button', { key: o.value, onClick: () => onChange(o.value), 'data-active': o.value === value }, o.label)),
    ),
  Checkbox: ({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) =>
    React.createElement('label', null,
      React.createElement('input', { type: 'checkbox', checked, onChange }),
      label,
    ),
  Spinner: () => React.createElement('span', { 'data-testid': 'spinner' }),
  SectionHeader: ({ children, className }: { children: React.ReactNode; className?: string }) =>
    React.createElement('h3', { className }, children),
}))

// lucide stub
vi.mock('lucide-react', () => ({
  CloudUpload: () => React.createElement('span', null, 'upload-icon'),
  RefreshCw: () => React.createElement('span', null, 'refresh-icon'),
  Shield: () => React.createElement('span', null, 'shield-icon'),
  AlertTriangle: () => React.createElement('span', null, 'alert-icon'),
  LogIn: () => React.createElement('span', null, 'login-icon'),
}))

// ── Import after mocks ───────────────────────────────────────────────────

import { BackupTab } from '@/components/settings/BackupTab'

// ── Tests ─────────────────────────────────────────────────────────────────

describe('BackupTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    backupState.entries = []
    backupState.progress = null
    backupState.loading = false
    backupState.error = null
    backupState.hasDriveScope = true
    backupState.fetchBackups = vi.fn()
    backupState.createBackup = vi.fn()
    backupState.restoreBackup = vi.fn()
    backupState.deleteBackup = vi.fn()
    backupState.clearError = vi.fn()
    backupState.checkDriveScope = vi.fn()
    ssoState.user = { email: 'user@picpay.com' }
    ssoState.status = 'connected'
    ssoState.logout = vi.fn().mockResolvedValue(undefined)
    ssoState.startLogin = vi.fn().mockResolvedValue('https://login.example.com')
  })

  afterEach(cleanup)

  it('renderiza SSO gate quando desconectado', () => {
    ssoState.status = 'disconnected'
    render(React.createElement(BackupTab))
    expect(screen.getByText(/Faça login via SSO/)).toBeTruthy()
    expect(screen.queryByText('Fazer backup agora')).toBeNull()
  })

  it('renderiza botão de backup quando conectado', () => {
    render(React.createElement(BackupTab))
    expect(screen.getByText('Fazer backup agora')).toBeTruthy()
    expect(screen.getByText('Atualizar')).toBeTruthy()
  })

  it('mostra subtítulo com email do usuário', () => {
    render(React.createElement(BackupTab))
    const layout = screen.getByTestId('settings-layout')
    expect(layout.getAttribute('data-subtitle')).toContain('user@picpay.com')
  })

  it('mostra scope warning quando hasDriveScope é false', () => {
    backupState.hasDriveScope = false
    render(React.createElement(BackupTab))
    expect(screen.getByText(/Autorização do Google Drive necessária/)).toBeTruthy()
    expect(screen.getByText('Reconectar')).toBeTruthy()
  })

  it('desabilita botão de backup quando scope está ausente', () => {
    backupState.hasDriveScope = false
    render(React.createElement(BackupTab))
    const btn = screen.getByText('Fazer backup agora').closest('button')
    expect(btn?.disabled).toBe(true)
  })

  it('mostra error banner quando há erro', () => {
    backupState.error = 'Falha ao conectar'
    render(React.createElement(BackupTab))
    expect(screen.getByTestId('error-banner')).toBeTruthy()
    expect(screen.getByText('Falha ao conectar')).toBeTruthy()
  })

  it('mostra progress overlay durante operação', () => {
    backupState.progress = { phase: 'uploading', progress: 0.5, message: 'Enviando...' }
    render(React.createElement(BackupTab))
    expect(screen.getByTestId('progress')).toBeTruthy()
  })

  it('chama fetchBackups ao montar quando conectado', () => {
    render(React.createElement(BackupTab))
    expect(backupState.fetchBackups).toHaveBeenCalled()
  })

  it('chama checkDriveScope quando hasDriveScope é null', () => {
    backupState.hasDriveScope = null
    render(React.createElement(BackupTab))
    expect(backupState.checkDriveScope).toHaveBeenCalled()
  })

  it('renderiza timeline com entries', () => {
    backupState.entries = [
      { id: '1', name: 'b.tar.gz', size: 100, createdAt: '2026-04-06', day: '2026-04-06' },
    ]
    render(React.createElement(BackupTab))
    expect(screen.getByTestId('timeline')).toBeTruthy()
    expect(screen.getByTestId('entry-0')).toBeTruthy()
  })

  it('mostra subtítulo genérico quando user é null', () => {
    ssoState.user = null
    render(React.createElement(BackupTab))
    const layout = screen.getByTestId('settings-layout')
    expect(layout.getAttribute('data-subtitle')).toBe('Google Drive')
  })
})
