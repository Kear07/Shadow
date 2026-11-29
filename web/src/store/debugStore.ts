import { create } from 'zustand'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DebugEventKind =
  | 'sse'        // raw SSE event from backend
  | 'stream'     // streaming text/reasoning delta
  | 'tool'       // tool call start/update/result
  | 'error'      // any error (session, model, tool)
  | 'lifecycle'  // session busy/idle/created/compacted/context
  | 'info'       // informational (message.updated, etc.)

export interface DebugEvent {
  id: number
  ts: number        // Date.now()
  kind: DebugEventKind
  type: string      // original SSE event type
  summary: string   // one-line description
  payload?: unknown  // full event data
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_EVENTS = 500

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

interface DebugState {
  open: boolean
  events: DebugEvent[]
  nextId: number
  filter: DebugEventKind | 'all'
  autoScroll: boolean
  expandedIds: Set<number>

  toggle: () => void
  setFilter: (f: DebugEventKind | 'all') => void
  setAutoScroll: (v: boolean) => void
  toggleExpanded: (id: number) => void
  push: (kind: DebugEventKind, type: string, summary: string, payload?: unknown) => void
  clear: () => void
}

export const useDebugStore = create<DebugState>((set, get) => ({
  open: false,
  events: [],
  nextId: 1,
  filter: 'all',
  autoScroll: true,
  expandedIds: new Set(),

  toggle: () => set(s => ({ open: !s.open })),

  setFilter: (f) => set({ filter: f }),

  setAutoScroll: (v) => set({ autoScroll: v }),

  toggleExpanded: (id) => set(s => {
    const next = new Set(s.expandedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return { expandedIds: next }
  }),

  push: (kind, type, summary, payload) => {
    const s = get()
    const now = Date.now()

    // Deduplicate: if the last event has the same type+summary within 100ms,
    // it's a duplicate from another SSE client — skip it.
    if (s.events.length > 0) {
      const last = s.events[s.events.length - 1]
      if (last.type === type && last.summary === summary && now - last.ts < 100) {
        return
      }
    }

    const evt: DebugEvent = {
      id: s.nextId,
      ts: now,
      kind,
      type,
      summary,
      payload,
    }
    const events = [...s.events, evt]
    // Trim old events
    if (events.length > MAX_EVENTS) {
      events.splice(0, events.length - MAX_EVENTS)
      // Prune expandedIds for evicted events
      const retained = new Set(events.map(e => e.id))
      const pruned = new Set<number>()
      s.expandedIds.forEach(id => { if (retained.has(id)) pruned.add(id) })
      set({ events, nextId: s.nextId + 1, expandedIds: pruned })
    } else {
      set({ events, nextId: s.nextId + 1 })
    }
  },

  clear: () => set({ events: [], expandedIds: new Set() }),
}))

// ---------------------------------------------------------------------------
// Helper: classify SSE event into DebugEventKind + summary
// ---------------------------------------------------------------------------

function truncatePreview(text: string, max = 80): string {
  return text.length > max ? text.slice(0, max) + '…' : text
}


/** Safely convert unknown values to string for debug display */
function str(val: unknown, fallback = '?'): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

function classifyPartUpdated(
  properties: Record<string, unknown>,
): { kind: DebugEventKind; summary: string } {
  const part = properties.part as any
  if (!part) return { kind: 'sse', summary: 'part updated (no part)' }

  switch (part.type) {
    case 'text': {
      const delta = properties.delta as string || ''
      return { kind: 'stream', summary: `text: ${truncatePreview(delta) || '(empty delta)'}` }
    }
    case 'reasoning': {
      const delta = properties.delta as string || ''
      return { kind: 'stream', summary: `reasoning: ${truncatePreview(delta) || '(empty delta)'}` }
    }
    case 'tool': {
      const name = part.toolName || part.tool || '?'
      const state = part.state || part.status || '?'
      const errMsg = part.error ? ` — ERROR: ${part.error}` : ''
      return { kind: 'tool', summary: `tool ${name} → ${state}${errMsg}` }
    }
    case 'step-start':
      return { kind: 'lifecycle', summary: `step-start (iteration)` }
    case 'step-finish': {
      const reason = part.reason || part.finishReason || '?'
      return { kind: 'lifecycle', summary: `step-finish (reason: ${reason})` }
    }
    case 'subtask':
      return { kind: 'lifecycle', summary: `subtask: ${part.title || '?'}` }
    case 'file':
      return { kind: 'info', summary: `file: ${part.path || '?'}` }
    default:
      return { kind: 'sse', summary: `part.type=${part.type}` }
  }
}

function classifyFlagsUpdated(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  const flags = properties.flags
  let count: number | '?' = '?'
  if (flags && typeof flags === 'object' && !Array.isArray(flags)) {
    count = Object.keys(flags).length
  } else if (Array.isArray(flags)) {
    count = flags.length
  }
  return { kind: 'info', summary: `flags updated (${count} flags)` }
}

/** Classify message.updated events */
function classifyMessageUpdated(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  const info = properties.info as any
  if (info?.error) {
    return { kind: 'error', summary: `message error: ${info.error}` }
  }
  const finish = info?.finish || info?.finishReason || ''
  const pid = info?.providerId || ''
  const providerTag = pid ? ` [${pid}]` : ''
  return { kind: 'info', summary: `message.updated (finish: ${finish || 'n/a'})${providerTag}` }
}

function classifySessionCreated(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  const info = properties.info as any
  return { kind: 'lifecycle', summary: `session created: ${info?.title || info?.id || '?'}` }
}

function classifySessionCompacted(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  return { kind: 'lifecycle', summary: `compacted ${str(properties.originalTokens, '?')} → ${str(properties.newTokens, '?')} tokens` }
}

function classifySessionContext(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  return { kind: 'info', summary: `context: ${str(properties.estimatedTokens, '?')}/${str(properties.contextLimit, '?')} tokens` }
}

function classifyToolError(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  const toolName = str(properties.tool, '?')
  const errMsg = str(properties.error, 'unknown error')
  const argsLen = str(properties.argsLen, '?')
  const argsTail = properties.argsTail || ''
  const tailPreview = typeof argsTail === 'string' && argsTail.length > 0
    ? ` args: "${truncatePreview(argsTail, 80)}"`
    : ''
  return { kind: 'error', summary: `🔴 TOOL ERROR: ${toolName} — ${errMsg} (argsLen=${argsLen})${tailPreview}` }
}

function routeEmojiMap(route: string): string {
  if (route === 'sdk') return '🔌'
  return '🌐'
}

function classifyProviderRoute(properties: Record<string, unknown>): { kind: DebugEventKind; summary: string } {
  const route = str(properties.route, '?')
  const pid = str(properties.providerID, '?')
  const mid = str(properties.modelID, '?')
  const pname = str(properties.providerName, '')
  const variant = str(properties.variant, '')
  const routeEmoji = routeEmojiMap(route)
  const variantTag = variant ? ` [${variant}]` : ''
  return { kind: 'lifecycle', summary: `${routeEmoji} route: ${route} → ${pid}/${mid}${variantTag} (${pname})` }
}

type SSEClassifier = (properties: Record<string, unknown>) => { kind: DebugEventKind; summary: string }

const SSE_CLASSIFIERS: Record<string, SSEClassifier> = {
  'message.part.updated': classifyPartUpdated,
  'message.updated': classifyMessageUpdated,
  'session.busy': () => ({ kind: 'lifecycle', summary: 'session busy' }),
  'session.idle': () => ({ kind: 'lifecycle', summary: 'session idle' }),
  'session.created': classifySessionCreated,
  'session.compacted': classifySessionCompacted,
  'session.context': classifySessionContext,
  'error': (p) => ({ kind: 'error', summary: `error: ${str(p.error, JSON.stringify(p))}` }),
  'session.error': (p) => ({ kind: 'error', summary: `session.error: ${str(p.error, JSON.stringify(p))}` }),
  'permission.asked': () => ({ kind: 'info', summary: 'permission asked' }),
  'question.asked': () => ({ kind: 'info', summary: 'question asked' }),
  'delegate.proposed': () => ({ kind: 'info', summary: 'delegate proposed' }),
  'delegate.accepted': () => ({ kind: 'info', summary: 'delegate accepted — new session created' }),
  'question.replied': () => ({ kind: 'info', summary: 'question.replied' }),
  'question.rejected': () => ({ kind: 'info', summary: 'question.rejected' }),
  'plan.created': () => ({ kind: 'info', summary: 'plan.created' }),
  'plan.updated': () => ({ kind: 'info', summary: 'plan.updated' }),
  'plan.deleted': () => ({ kind: 'info', summary: 'plan.deleted' }),
  'todo.updated': () => ({ kind: 'info', summary: 'todo updated' }),
  'flags.updated': classifyFlagsUpdated,
  'debug.http': () => ({ kind: 'sse', summary: 'debug.http capture' }),
  'debug.tool_error': classifyToolError,
  'debug.provider_route': classifyProviderRoute,
}

export function classifySSEEvent(
  type: string,
  properties: Record<string, unknown>,
): { kind: DebugEventKind; summary: string } {
  const classifier = SSE_CLASSIFIERS[type]
  if (classifier) return classifier(properties)
  return { kind: 'sse', summary: `${type}` }
}
