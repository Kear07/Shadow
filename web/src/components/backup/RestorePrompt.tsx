"use client"

import { useEffect, useRef, useState } from 'react'
import { useBackupStore } from '@/store/backupStore'
import { useSSOStore } from '@/features/sso/store/ssoStore'
import { useFlagsStore } from '@/store/flagsStore'
import { FLAGS } from '@/lib/flags'
import {
  Dialog,
  Button,
  BackupProgressOverlay,
  Badge,
  SegmentedControl,
  Checkbox,
} from '@/design-system'
import { CloudDownload, HardDrive, SkipForward } from 'lucide-react'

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
  { value: 'full', label: 'Restaurar tudo' },
  { value: 'selective', label: 'Selecionar' },
]

const DISMISS_KEY = 'shadow:backup-restore-dismissed'

/**
 * RestorePrompt — shown ONCE when:
 * 1. Backup flag is enabled
 * 2. SSO just connected (transition disconnected → connected in this session)
 * 3. No local data (shadow.db is empty)
 * 4. There are backups in Drive
 * 5. Was not dismissed before (sessionStorage)
 *
 * Not shown on normal app reopens (only after a fresh SSO login).
 */
export function RestorePrompt() {
  const backupEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.BACKUP.key))
  const ssoStatus = useSSOStore((s) => s.status)

  const { entries, hasLocal, progress, fetchBackups, restoreBackup } = useBackupStore()

  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
  })

  // Track SSO transition: only trigger on disconnected → connected in this session.
  const prevSSORef = useRef(ssoStatus)
  const [ssoJustConnected, setSSOJustConnected] = useState(false)

  useEffect(() => {
    const prev = prevSSORef.current
    prevSSORef.current = ssoStatus

    if (prev !== 'connected' && ssoStatus === 'connected') {
      setSSOJustConnected(true)
    }
  }, [ssoStatus])

  // Fetch backups only after fresh SSO login.
  useEffect(() => {
    if (backupEnabled && ssoJustConnected) {
      void fetchBackups()
    }
  }, [backupEnabled, ssoJustConnected, fetchBackups])

  const [mode, setMode] = useState<RestoreMode>('full')
  const [selectedCategories, setSelectedCategories] = useState<Set<Category>>(
    new Set(ALL_CATEGORIES.map((c) => c.key)),
  )

  const dismiss = () => {
    setDismissed(true)
    try { sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* noop */ }
  }

  const shouldShow =
    backupEnabled &&
    ssoJustConnected &&
    ssoStatus === 'connected' &&
    !hasLocal &&
    entries.length > 0 &&
    !dismissed

  if (!shouldShow) return null

  const latestEntry = entries[0]
  const activeProgress = progress

  const toggleCategory = (cat: Category) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
  }

  const handleRestore = () => {
    if (!latestEntry) return
    const cats = mode === 'selective' ? [...selectedCategories] : undefined
    void restoreBackup(latestEntry.id, mode, cats)
    dismiss()
  }

  return (
    <Dialog
      open
      onClose={dismiss}
      title="Bem-vindo de volta"
      size="sm"
    >
      <div className="space-y-4">
        {activeProgress === null ? (
          <>
            <div className="flex items-center gap-3 mb-2">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <CloudDownload className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium">Encontramos um backup</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(latestEntry.createdAt).toLocaleString('pt-BR')}
                </p>
              </div>
            </div>

            {latestEntry.stats && (
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">{latestEntry.stats.sessions} sessões</Badge>
                <Badge variant="outline">{latestEntry.stats.agents} agentes</Badge>
                <Badge variant="outline">{latestEntry.stats.memories} memórias</Badge>
              </div>
            )}

            <SegmentedControl
              value={mode}
              onChange={(v) => setMode(v as RestoreMode)}
              options={RESTORE_OPTIONS}
            />

            {mode === 'full' && (
              <p className="text-xs text-muted-foreground">
                Todos os dados do backup serão restaurados.
              </p>
            )}

            {mode === 'selective' && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Escolha o que restaurar. Dados existentes não serão sobrescritos.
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

            <div className="flex gap-2 pt-2">
              <Button
                onClick={handleRestore}
                className="flex-1 gap-2"
                disabled={mode === 'selective' && selectedCategories.size === 0}
              >
                <HardDrive className="h-4 w-4" />
                Restaurar
              </Button>
              <Button variant="ghost" onClick={dismiss} className="gap-2">
                <SkipForward className="h-4 w-4" />
                Começar do zero
              </Button>
            </div>
          </>
        ) : (
          <BackupProgressOverlay
            phase={activeProgress.phase}
            progress={activeProgress.progress}
            message={activeProgress.message}
          />
        )}
      </div>
    </Dialog>
  )
}
