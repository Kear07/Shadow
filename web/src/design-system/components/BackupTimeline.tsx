import { cn } from '@/lib/utils'
import { CheckCircle, Clock, CloudOff, Download, Trash2 } from 'lucide-react'
import { Badge } from './Badge'
import { Button } from './Button'
import { Tooltip } from './Tooltip'

// ─── Types ─────────────────────────────────────────────────────────────────

export interface BackupEntry {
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

interface BackupTimelineProps {
  readonly entries: BackupEntry[]
  readonly onRestore: (entry: BackupEntry) => void
  readonly onDelete: (entry: BackupEntry) => void
  readonly isLoading?: boolean
  readonly className?: string
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${Number.parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function formatRelativeDay(day: string): string {
  const today = new Date()
  const target = new Date(day + 'T00:00:00')
  const diffDays = Math.floor(
    (today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24),
  )

  if (diffDays === 0) return 'Hoje'
  if (diffDays === 1) return 'Ontem'
  return `${diffDays} dias atrás`
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr)
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

// ─── BackupTimeline ────────────────────────────────────────────────────────

/**
 * Visual timeline of recent backups — rolling 4 days.
 * Each day is a timeline node with status and actions.
 */
export function BackupTimeline({
  entries,
  onRestore,
  onDelete,
  isLoading,
  className,
}: BackupTimelineProps) {
  if (isLoading) {
    return (
      <div className={cn('space-y-3', className)}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-16 rounded-lg bg-muted/50 animate-pulse"
          />
        ))}
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-2 py-8 text-muted-foreground',
          className,
        )}
      >
        <CloudOff className="h-8 w-8 opacity-50" />
        <p className="text-sm">Nenhum backup encontrado</p>
      </div>
    )
  }

  // Group by day, newest first.
  const byDay = new Map<string, BackupEntry[]>()
  for (const e of entries) {
    const day = e.day || e.createdAt.slice(0, 10)
    const list = byDay.get(day) ?? []
    list.push(e)
    byDay.set(day, list)
  }

  const days = [...byDay.keys()].sort((a, b) => b.localeCompare(a))

  return (
    <div className={cn('space-y-1', className)}>
      {days.map((day, idx) => {
        const dayEntries = byDay.get(day)!
        const entry = dayEntries[0] // último do dia (backend já aplica retenção)
        const isFirst = idx === 0

        return (
          <div key={day} className="flex items-start gap-3">
            {/* Timeline connector */}
            <div className="flex flex-col items-center pt-1">
              <div
                className={cn(
                  'h-3 w-3 rounded-full border-2 transition-colors',
                  isFirst
                    ? 'border-success bg-success/20'
                    : 'border-muted-foreground/40 bg-muted',
                )}
              />
              {idx < days.length - 1 && (
                <div className="w-px flex-1 min-h-[2rem] bg-border" />
              )}
            </div>

            {/* Entry card */}
            <div
              className={cn(
                'flex-1 rounded-lg border px-3 py-2 mb-1 transition-colors',
                isFirst
                  ? 'border-success/30 bg-success/5'
                  : 'border-border bg-card',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-medium text-foreground truncate">
                    {formatRelativeDay(day)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatTime(entry.createdAt)}
                  </span>
                  {isFirst && (
                    <Badge variant="success" className="text-[10px] px-1.5 py-0">
                      Mais recente
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-xs text-muted-foreground mr-1">
                    {formatBytes(entry.size)}
                  </span>
                  <Tooltip content="Restaurar este backup">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRestore(entry)}
                      className="h-9 w-9 p-0"
                    >
                      <Download className="h-[22px] w-[22px]" />
                    </Button>
                  </Tooltip>
                  <Tooltip content="Excluir">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onDelete(entry)}
                      className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-[22px] w-[22px]" />
                    </Button>
                  </Tooltip>
                </div>
              </div>

              {/* Stats row */}
              {entry.stats && (
                <div className="flex gap-3 mt-1 text-xs text-muted-foreground">
                  <span>{entry.stats.sessions} sessões</span>
                  <span>{entry.stats.agents} agentes</span>
                  <span>{entry.stats.memories} memórias</span>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── BackupProgressOverlay ─────────────────────────────────────────────────

interface BackupProgressOverlayProps {
  readonly phase: string
  readonly progress: number
  readonly message: string
  readonly className?: string
}

const phaseLabels: Record<string, string> = {
  exporting: 'Exportando dados',
  compressing: 'Comprimindo',
  uploading: 'Enviando para o Drive',
  downloading: 'Baixando do Drive',
  restoring: 'Restaurando',
  cleaning: 'Limpando backups antigos',
  done: 'Concluído',
  error: 'Erro',
}

/**
 * Progress overlay during backup/restore.
 * Shows current phase, progress bar, and message.
 */
export function BackupProgressOverlay({
  phase,
  progress,
  message,
  className,
}: BackupProgressOverlayProps) {
  const isDone = phase === 'done'
  const isError = phase === 'error'
  const pct = Math.round(progress * 100)

  return (
    <div
      className={cn(
        'rounded-lg border p-4 space-y-3',
        isDone && 'border-success/30 bg-success/5',
        isError && 'border-destructive/30 bg-destructive/5',
        !isDone && !isError && 'border-primary/30 bg-primary/5',
        className,
      )}
    >
      <div className="flex items-center gap-2">
        {(() => {
          if (isDone) return <CheckCircle className="h-4 w-4 text-success" />
          if (isError) return <CloudOff className="h-4 w-4 text-destructive" />
          return <Clock className="h-4 w-4 text-primary animate-pulse" />
        })()}
        <span className="text-sm font-medium">
          {phaseLabels[phase] ?? phase}
        </span>
        {!isDone && !isError && (
          <span className="text-xs text-muted-foreground ml-auto">{pct}%</span>
        )}
      </div>

      {!isDone && !isError && (
        <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      <p className="text-xs text-muted-foreground">{message}</p>
    </div>
  )
}
