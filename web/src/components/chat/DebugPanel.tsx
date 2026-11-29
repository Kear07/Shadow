'use client'

import { useEffect, useRef, useState, useCallback, memo, useMemo } from 'react'
import { useDebugStore, type DebugEvent, type DebugEventKind } from '@/store/debugStore'
import { Button, IconButton, Input, Pressable } from '@/design-system'

// ---------------------------------------------------------------------------
// Color map
// ---------------------------------------------------------------------------

const KIND_COLORS: Record<DebugEventKind, string> = {
  sse: 'text-muted-foreground',
  stream: 'text-info',
  tool: 'text-warning',
  error: 'text-destructive',
  lifecycle: 'text-success',
  info: 'text-purple',
}

const KIND_BG: Record<DebugEventKind, string> = {
  sse: 'bg-muted',
  stream: 'bg-info/10',
  tool: 'bg-warning/10',
  error: 'bg-destructive/20',
  lifecycle: 'bg-success/10',
  info: 'bg-purple/10',
}

const KIND_LABELS: Record<DebugEventKind | 'all', string> = {
  all: 'All',
  sse: 'SSE',
  stream: 'Stream',
  tool: 'Tool',
  error: 'Error',
  lifecycle: 'Lifecycle',
  info: 'Info',
}

// ---------------------------------------------------------------------------
// Timestamp formatter
// ---------------------------------------------------------------------------

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const h = d.getHours().toString().padStart(2, '0')
  const m = d.getMinutes().toString().padStart(2, '0')
  const s = d.getSeconds().toString().padStart(2, '0')
  const ms = d.getMilliseconds().toString().padStart(3, '0')
  return `${h}:${m}:${s}.${ms}`
}

// ---------------------------------------------------------------------------
// Single event row (memoized)
// ---------------------------------------------------------------------------

const EventRow = memo(function EventRow({
  evt,
  isExpanded,
  onToggle,
}: {
  evt: DebugEvent
  isExpanded: boolean
  onToggle: () => void
}) {
  const hasPayload = evt.payload !== undefined && evt.payload !== null

  return (
    <Pressable
      className={`px-2 py-0.5 border-b border-foreground/5 hover:bg-foreground/5 cursor-pointer select-text ${KIND_BG[evt.kind]}`}
      onClick={hasPayload ? onToggle : undefined}
    >
      {/* Main line */}
      <div className="flex items-start gap-2 text-xs leading-tight">
        <span className="text-muted-foreground/70 shrink-0 w-[76px]">
          {fmtTime(evt.ts)}
        </span>
        <span
          className={`shrink-0 w-[64px] font-semibold uppercase text-xs ${KIND_COLORS[evt.kind]}`}
        >
          {evt.kind}
        </span>
        <span className="text-foreground break-all flex-1">{evt.summary}</span>
        {hasPayload && (
          <span className="text-muted-foreground/50 shrink-0 text-xs">
            {isExpanded ? '▼' : '▶'}
          </span>
        )}
      </div>

      {/* Expanded payload */}
      {isExpanded && hasPayload && (
        <pre className="mt-1 ml-[142px] text-xs leading-snug text-muted-foreground whitespace-pre-wrap break-all max-h-[200px] overflow-auto">
          {typeof evt.payload === 'string'
            ? evt.payload
            : JSON.stringify(evt.payload, null, 2)}
        </pre>
      )}
    </Pressable>
  )
})

// ---------------------------------------------------------------------------
// Filter bar
// ---------------------------------------------------------------------------

const FILTER_KINDS: (DebugEventKind | 'all')[] = [
  'all',
  'error',
  'tool',
  'stream',
  'lifecycle',
  'info',
  'sse',
]

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function DebugPanel() {
  const open = useDebugStore(s => s.open)
  const events = useDebugStore(s => s.events)
  const filter = useDebugStore(s => s.filter)
  const autoScroll = useDebugStore(s => s.autoScroll)
  const expandedIds = useDebugStore(s => s.expandedIds)
  const setFilter = useDebugStore((s) => s.setFilter)
  const setAutoScroll = useDebugStore((s) => s.setAutoScroll)
  const toggleExpanded = useDebugStore((s) => s.toggleExpanded)
  const clear = useDebugStore((s) => s.clear)
  const toggle = useDebugStore((s) => s.toggle)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')

  // Filter events
  const filtered = useMemo(() => {
    let list = events
    if (filter !== 'all') list = list.filter(e => e.kind === filter)
    if (search) {
      const q = search.toLowerCase()
      list = list.filter(
        e =>
          e.summary.toLowerCase().includes(q) ||
          e.type.toLowerCase().includes(q),
      )
    }
    return list
  }, [events, filter, search])

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [filtered.length, autoScroll])

  // Detect manual scroll-up to disable auto-scroll
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    if (isAtBottom !== autoScroll) {
      setAutoScroll(isAtBottom)
    }
  }, [autoScroll, setAutoScroll])

  if (!open) return null

  const errorCount = events.filter(e => e.kind === 'error').length

  return (
    <div
      className="fixed left-0 right-0 z-50 flex flex-col overflow-hidden border-b border-foreground/10 shadow-2xl"
      style={{
        top: '38px', // below titlebar
        maxHeight: 'calc(50vh)',
        backgroundColor: 'rgba(15, 15, 20, 0.98)',
      }}
    >
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-foreground/10 shrink-0">
        {/* Title */}
        <span className="text-xs font-bold text-foreground mr-2">
          🐺 DEBUG
        </span>

        {/* Filters */}
        <div className="flex items-center gap-0.5">
          {FILTER_KINDS.map(k => (
            <Button
              key={k}
              variant="ghost"
              size="sm"
              onClick={() => setFilter(k)}
              className={`px-1.5 py-0.5 h-auto rounded text-xs font-medium ${
                filter === k
                  ? 'bg-foreground/15 text-foreground'
                  : 'text-muted-foreground/70 hover:text-foreground hover:bg-foreground/5'
              } ${k === 'error' && errorCount > 0 ? 'text-destructive' : ''}`}
            >
              {KIND_LABELS[k]}
              {k === 'error' && errorCount > 0 && (
                <span className="ml-0.5 text-destructive">({errorCount})</span>
              )}
            </Button>
          ))}
        </div>

        {/* Busca */}
        <Input
          type="text"
          placeholder="Filter…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          variant="ghost"
          className="ml-2 px-2 py-0.5 text-xs bg-foreground/5 border border-foreground/10 rounded text-foreground placeholder:text-muted-foreground/50 focus:border-foreground/20 w-[120px] h-auto"
        />

        {/* Spacer */}
        <div className="flex-1" />

        {/* Event count */}
        <span className="text-xs text-muted-foreground/50">
          {filtered.length}/{events.length} events
        </span>

        {/* Indicador auto-scroll */}
        <IconButton
          onClick={() => setAutoScroll(!autoScroll)}
          size="xs"
          variant="ghost"
          className={`px-1.5 py-0.5 rounded text-xs w-auto ${
            autoScroll
              ? 'text-success bg-success/10'
              : 'text-muted-foreground/70 hover:text-foreground'
          }`}
          title="Auto-scroll"
        >
          ↓
        </IconButton>

        {/* Limpar */}
        <Button
          variant="ghost"
          size="sm"
          onClick={clear}
          className="px-1.5 py-0.5 h-auto rounded text-xs text-muted-foreground/70 hover:text-foreground hover:bg-foreground/5"
          title="Clear"
        >
          Clear
        </Button>

        {/* Fechar */}
        <IconButton
          onClick={toggle}
          size="xs"
          variant="ghost"
          className="px-1.5 py-0.5 rounded text-xs text-muted-foreground/70 hover:text-foreground hover:bg-foreground/5 w-auto"
          title="Close (⌘D)"
        >
          ✕
        </IconButton>
      </div>

      {/* Event list */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden font-mono"
      >
        {filtered.length === 0 ? (
          <div className="flex items-center justify-center h-20 text-muted-foreground/50 text-xs">
            {events.length === 0
              ? 'Waiting for events…'
              : 'No events match filter'}
          </div>
        ) : (
          filtered.map(evt => (
            <EventRow
              key={evt.id}
              evt={evt}
              isExpanded={expandedIds.has(evt.id)}
              onToggle={() => toggleExpanded(evt.id)}
            />
          ))
        )}
      </div>
    </div>
  )
}
