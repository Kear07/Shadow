"use client"

import { useEffect, useState } from 'react'
import { useBackupStore } from '@/store/backupStore'
import { useSSOStore } from '@/features/sso/store/ssoStore'
import {
  BackupTimeline,
  BackupProgressOverlay,
  Button,
  ConfirmDialog,
  Dialog,
  Badge,
  ErrorBanner,
  SettingsPageLayout,
  SegmentedControl,
  Checkbox,
  Spinner,
  SectionHeader,
} from '@/design-system'
import type { BackupEntry } from '@/design-system'
import { CloudUpload, RefreshCw, Shield, AlertTriangle, LogIn } from 'lucide-react'

type RestoreMode = 'full' | 'selective'
type Category = 'agents' | 'sessions' | 'memories' | 'plans' | 'skills' | 'workflows' | 'plugins' | 'config'

const ALL_CATEGORIES: { key: Category; label: string }[] = [
  { key: 'agents', label: 'Agentes' },
  { key: 'sessions', label: 'Sessões e Mensagens' },
  { key: 'memories', label: 'Memórias' },
  { key: 'plans', label: 'Planos' },
  { key: 'skills', label: 'Skills' },
  { key: 'workflows', label: 'Workflows' },
  { key: 'plugins', label: 'Plugins' },
  { key: 'config', label: 'Configurações' },
]

const RESTORE_OPTIONS = [
  { value: 'full', label: 'Substituir tudo' },
  { value: 'selective', label: 'Selecionar categorias' },
]

export function BackupTab() {
  const {
    entries, progress, loading, error, hasDriveScope,
    fetchBackups, createBackup, restoreBackup, deleteBackup, clearError, checkDriveScope,
  } = useBackupStore()

  const ssoUser = useSSOStore((s) => s.user)
  const ssoStatus = useSSOStore((s) => s.status)
  const logout = useSSOStore((s) => s.logout)
  const startLogin = useSSOStore((s) => s.startLogin)

  const [restoreEntry, setRestoreEntry] = useState<BackupEntry | null>(null)
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('full')
  const [selectedCategories, setSelectedCategories] = useState<Set<Category>>(
    new Set(ALL_CATEGORIES.map((c) => c.key)),
  )
  const [deleteEntry, setDeleteEntry] = useState<BackupEntry | null>(null)

  useEffect(() => {
    if (ssoStatus === 'connected') {
      void fetchBackups()
      if (hasDriveScope === null) void checkDriveScope()
    }
  }, [ssoStatus, fetchBackups, checkDriveScope, hasDriveScope])

  const handleReconnect = () => {
    try {
      logout()
      startLogin()
    } catch { /* handled by SSO store */ }
  }

  const toggleCategory = (cat: Category) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
  }

  const handleRestore = () => {
    if (!restoreEntry) return
    const cats = restoreMode === 'selective' ? [...selectedCategories] : undefined
    void restoreBackup(restoreEntry.id, restoreMode, cats)
    setRestoreEntry(null)
  }

  const handleDelete = () => {
    if (!deleteEntry) return
    void deleteBackup(deleteEntry.id)
    setDeleteEntry(null)
  }

  const isOperating = progress !== null

  if (ssoStatus !== 'connected') {
    return (
      <SettingsPageLayout title="Backup" subtitle="Faça login via SSO para acessar o backup.">
        <div className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
          <Shield className="h-10 w-10 opacity-40" />
          <p className="text-sm text-center max-w-xs">
            O backup utiliza sua conta Google para salvar dados no Drive.
            Faça login via SSO para começar.
          </p>
        </div>
      </SettingsPageLayout>
    )
  }

  return (
    <SettingsPageLayout
      title="Backup"
      subtitle={ssoUser ? `Google Drive — ${ssoUser.email}` : 'Google Drive'}
    >
      {error && (
        <ErrorBanner message={error} onDismiss={clearError} className="mb-4" />
      )}

      {hasDriveScope === false && (
        <div className="flex items-center gap-3 rounded-xl bg-gradient-to-r from-warning/12 to-warning/6 border border-warning/20 p-3 mb-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning/15">
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">
              Autorização do Google Drive necessária
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sua conta Google não tem permissão para acessar o Drive. Reconecte para habilitar o backup.
            </p>
          </div>
          <Button
            size="sm"
            className="shrink-0 text-xs font-semibold bg-warning hover:bg-warning/90 text-primary-foreground gap-1.5"
            onClick={handleReconnect}
          >
            <LogIn className="h-3.5 w-3.5" />
            Reconectar
          </Button>
        </div>
      )}

      {progress && (
        <BackupProgressOverlay
          phase={progress.phase}
          progress={progress.progress}
          message={progress.message}
          className="mb-4"
        />
      )}

      <div className="flex items-center gap-2 mb-6">
        <Button onClick={createBackup} disabled={isOperating || loading || hasDriveScope === false} className="gap-2">
          <CloudUpload className="h-4 w-4" />
          Fazer backup agora
        </Button>
        <Button variant="ghost" onClick={fetchBackups} disabled={isOperating || loading} className="gap-2">
          {loading ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </div>

      <SectionHeader className="mb-3">Backups recentes</SectionHeader>
      <BackupTimeline
        entries={entries}
        onRestore={setRestoreEntry}
        onDelete={setDeleteEntry}
        isLoading={loading}
      />

      <p className="text-xs text-muted-foreground mt-4">
        Retenção automática: último backup de cada dia, últimos 4 dias.
      </p>

      {/* ── Restore Dialog ─────────────────────────────────────────────── */}
      <Dialog
        open={restoreEntry !== null}
        onClose={() => setRestoreEntry(null)}
        title="Restaurar backup"
        size="sm"
      >
        <div className="space-y-4">
          {restoreEntry && (
            <p className="text-sm text-muted-foreground">
              Backup de {new Date(restoreEntry.createdAt).toLocaleString('pt-BR')}
            </p>
          )}

          <SegmentedControl
            value={restoreMode}
            onChange={(v) => setRestoreMode(v as RestoreMode)}
            options={RESTORE_OPTIONS}
          />

          {restoreMode === 'full' && (
            <p className="text-sm text-muted-foreground">
              Todos os dados locais serão substituídos pelo conteúdo do backup.
            </p>
          )}

          {restoreMode === 'selective' && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground mb-2">
                Dados adicionados sem sobrescrever o que já existe.
              </p>
              {ALL_CATEGORIES.map(({ key, label }) => (
                <Checkbox
                  key={key}
                  label={label}
                  checked={selectedCategories.has(key)}
                  onChange={() => toggleCategory(key)}
                />
              ))}
            </div>
          )}

          {restoreEntry?.stats && (
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{restoreEntry.stats.sessions} sessões</Badge>
              <Badge variant="outline">{restoreEntry.stats.agents} agentes</Badge>
              <Badge variant="outline">{restoreEntry.stats.memories} memórias</Badge>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setRestoreEntry(null)}>
              Cancelar
            </Button>
            <Button onClick={handleRestore} disabled={restoreMode === 'selective' && selectedCategories.size === 0}>Restaurar</Button>
          </div>
        </div>
      </Dialog>

      {/* ── Delete Confirm ─────────────────────────────────────────────── */}
      <ConfirmDialog
        open={deleteEntry !== null}
        title="Excluir backup"
        description="Tem certeza? Esta ação é irreversível."
        confirmLabel="Excluir"
        variant="destructive"
        onConfirm={handleDelete}
        onClose={() => setDeleteEntry(null)}
      />
    </SettingsPageLayout>
  )
}
