'use client'

import { cn } from '@/lib/utils'
import { useState, useRef, useCallback, useMemo, type ReactNode } from 'react'
import { Popover, PopoverTrigger, PopoverContent } from './Popover'
import { useSkillsStore } from '@/store/skillsStore'

/* ── Types ──────────────────────────────────────────────────────────── */

export interface AgentInfo {
  name: string
  role?: string
  avatar?: string | null
  emoji?: string
  skills?: string[]
  tone?: string
  behavior?: string
  memoryPolicy?: 'full' | 'recent' | 'none'
  createdAt?: number
  updatedAt?: number
  lastInteraction?: number
}

interface AvatarInfoPopoverProps {
  agent: AgentInfo
  children: ReactNode
  delay?: number
  className?: string
}

/* ── Helpers ─────────────────────────────────────────────────────────── */

const TONE_LABELS: Record<string, string> = {
  formal: 'Formal',
  profissional: 'Profissional',
  equilibrado: 'Equilibrado',
  casual: 'Casual',
  brincalhao: 'Brincalhão',
}

const MEMORY_LABELS: Record<string, { label: string; color: string }> = {
  full: { label: 'Completa', color: 'text-success' },
  recent: { label: 'Recente', color: 'text-warning' },
  none: { label: 'Desativada', color: 'text-muted-foreground' },
}

function formatDate(ts?: number): string | null {
  if (!ts) return null
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function formatRelative(ts?: number): string | null {
  if (!ts) return null
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'agora'
  if (mins < 60) return `${mins}min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  return formatDate(ts)
}

function truncateBehavior(text?: string, maxLen = 120): string | null {
  if (!text) return null
  const clean = text.replaceAll(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen).trim() + '…'
}

/* ── Skill name resolver ─────────────────────────────────────────────── */

function useResolvedSkills(slugs?: string[]): string[] {
  const skills = useSkillsStore((s) => s.skills)
  return useMemo(() => {
    if (!slugs?.length) return []
    return slugs.map((slug) => {
      const found = skills.find((s) => s.slug === slug)
      return found?.name || slug
    })
  }, [slugs, skills])
}

/* ── InfoRow ─────────────────────────────────────────────────────────── */

function InfoRow({ label, value, className }: Readonly<{ label: string; value: ReactNode; className?: string }>) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground/60 shrink-0">{label}</span>
      <span className={cn('text-foreground/80 truncate text-right', className)}>{value}</span>
    </div>
  )
}

/* ── Component ──────────────────────────────────────────────────────── */

export function AvatarInfoPopover({
  agent,
  children,
  delay = 300,
  className,
}: Readonly<AvatarInfoPopoverProps>) {
  const [open, setOpen] = useState(false)
  const enterTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const handleEnter = useCallback(() => {
    clearTimeout(leaveTimer.current)
    enterTimer.current = setTimeout(() => setOpen(true), delay)
  }, [delay])

  const handleLeave = useCallback(() => {
    clearTimeout(enterTimer.current)
    leaveTimer.current = setTimeout(() => setOpen(false), 100)
  }, [])

  const skillNames = useResolvedSkills(agent.skills)
  const hasSkills = skillNames.length > 0
  const behaviorSummary = truncateBehavior(agent.behavior)
  const memory = agent.memoryPolicy ? MEMORY_LABELS[agent.memoryPolicy] : null
  const created = formatDate(agent.createdAt)
  const lastActive = formatRelative(agent.lastInteraction)
  const hasMeta = agent.tone || memory || created

  return (
    <Popover placement="top" open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div
          className={cn('inline-flex', className)}
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
        >
          {children}
        </div>
      </PopoverTrigger>
      <PopoverContent width="sm" className="p-0">
        <div
          onMouseEnter={() => clearTimeout(leaveTimer.current)}
          onMouseLeave={handleLeave}
        >

        {/* ── Header: avatar + name + role ── */}
        <div className="flex items-start gap-2.5 px-3 pt-3 pb-2">
          {agent.avatar && (
            <img
              src={agent.avatar}
              alt={agent.name}
              className="h-9 w-9 rounded-full object-cover shrink-0 mt-0.5"
              referrerPolicy="no-referrer"
            />
          )}
          {!agent.avatar && agent.emoji && (
            <span className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-lg shrink-0 mt-0.5">
              {agent.emoji}
            </span>
          )}
          {!agent.avatar && !agent.emoji && (
            <span className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-xs text-muted-foreground shrink-0 mt-0.5">
              AI
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-semibold text-foreground truncate leading-tight">
                {agent.name}
              </p>
              {lastActive && (
                <span className="text-[10px] text-muted-foreground/40 shrink-0">
                  {lastActive}
                </span>
              )}
            </div>
            {agent.role && (
              <p className="text-xs text-muted-foreground leading-snug mt-0.5 line-clamp-2">
                {agent.role}
              </p>
            )}
          </div>
        </div>

        {/* ── Behavior summary ── */}
        {behaviorSummary && (
          <div className="px-3 pb-2">
            <p className="text-xs text-muted-foreground/70 leading-snug italic line-clamp-2">
              &ldquo;{behaviorSummary}&rdquo;
            </p>
          </div>
        )}

        {/* ── Metadata grid ── */}
        {hasMeta && (
          <div className="border-t border-border/40 px-3 py-2 space-y-1">
            {agent.tone && (
              <InfoRow label="Tom" value={TONE_LABELS[agent.tone] ?? agent.tone} />
            )}
            {memory && (
              <InfoRow label="Memória" value={
                <span className={memory.color}>{memory.label}</span>
              } />
            )}
            {created && (
              <InfoRow label="Criado em" value={created} />
            )}
          </div>
        )}

        {/* ── Skills ── */}
        {hasSkills && (
          <div className="border-t border-border/40 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/40 font-medium mb-1.5">
              Skills ({skillNames.length})
            </p>
            <div className="flex flex-wrap gap-1">
              {skillNames.slice(0, 8).map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-primary/8 text-primary/70 leading-none"
                >
                  {name}
                </span>
              ))}
              {skillNames.length > 8 && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-muted text-muted-foreground leading-none">
                  +{skillNames.length - 8}
                </span>
              )}
            </div>
          </div>
        )}

        </div>
      </PopoverContent>
    </Popover>
  )
}
