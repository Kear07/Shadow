'use client';

/**
 * BootstrapWizard — Instalação não-bloqueante de dependências.
 *
 * Aparece como botão flutuante discreto (bottom-right) com progress ring.
 * O chat já está disponível — o usuário pode usar o app normalmente.
 *
 * Estados visuais:
 *   1. Colapsado (default): botão circular com progress ring + texto curto
 *   2. Expandido: painel lateral com detalhes de cada dep + terminal
 *   3. Finalizado: mostra resultado (sucesso/falhas) + botão "Fechar"
 *
 * O usuário pode expandir/colapsar a qualquer momento.
 * Quando tudo termina, o botão muda de visual e só sai com dismiss explícito.
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { Button, IconButton, Spinner } from '@/design-system';
import { cn } from '@/lib/utils';

// ─── Tipos ───────────────────────────────────────────────────────────

interface Dependency {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  version?: string;
  required: boolean;
}

interface DepsResponse {
  dependencies: Dependency[];
  allMet: boolean;
  platform: string;
}

type InstallStatus = 'idle' | 'installing' | 'done' | 'error';

interface InstallState {
  status: InstallStatus;
  output: string[];
  error?: string;
}

// ─── Constantes ──────────────────────────────────────────────────────

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';
const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DISMISSED_KEY = 'bootstrap-wizard-dismissed';

// ─── Helpers (exportados para teste) ─────────────────────────────────

export function computeProgress(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(done / total, 1);
}

export function ringOffset(progress: number): number {
  return RING_CIRCUMFERENCE * (1 - progress);
}

export function readDismissed(): boolean {
  try { return localStorage.getItem(DISMISSED_KEY) === '1'; } catch { return false; }
}

export function persistDismissed(): void {
  try { localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* noop */ }
}

export function shouldRender(loading: boolean, allMet: boolean, dismissed: boolean): boolean {
  return !(loading || allMet || dismissed);
}

/** Resolve terminal line color class by prefix/content */
function terminalLineClass(line: string): string {
  if (line.startsWith('$')) return 'text-terminal-command';
  if (line.startsWith('✓')) return 'text-terminal-success';
  if (line.startsWith('✗') || line.toLowerCase().includes('error')) return 'text-terminal-error';
  return 'text-terminal-comment';
}

/** Resolve status icon for a dependency */
function DepStatusIcon({ isDone, isInstalling, isError }: Readonly<{ isDone: boolean; isInstalling: boolean; isError: boolean }>) {
  if (isDone) return (
    <div className="w-4.5 h-4.5 rounded-full bg-success/15 flex items-center justify-center">
      <CheckIcon className="w-2.5 h-2.5 text-success" />
    </div>
  );
  if (isInstalling) return <SpinnerIcon className="w-3.5 h-3.5 text-primary" />;
  if (isError) return (
    <div className="w-4.5 h-4.5 rounded-full bg-warning/15 flex items-center justify-center">
      <XIcon className="w-2.5 h-2.5 text-warning" />
    </div>
  );
  return <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />;
}

/** Resolve main toggle button visual state */
function resolveToggleButtonClass(allDone: boolean, hasErrors: boolean): string {
  if (allDone && !hasErrors) return 'bg-success/10 border-success/20 hover:bg-success/15';
  if (allDone && hasErrors) return 'bg-warning/10 border-warning/20 hover:bg-warning/15';
  return 'bg-background border-border hover:bg-muted/50';
}

/** Resolve label text for the toggle button */
function resolveToggleLabel(isInstalling: boolean, currentDep: Dependency | undefined, allDone: boolean, hasErrors: boolean): string {
  if (isInstalling && currentDep) return `Instalando ${currentDep.name}…`;
  if (allDone && !hasErrors) return 'Pronto';
  if (allDone && hasErrors) return 'Concluído com falhas';
  return 'Preparando…';
}

/** Resolve label text color */
function resolveToggleLabelColor(allDone: boolean, hasErrors: boolean): string {
  if (allDone && !hasErrors) return 'text-success';
  if (allDone && hasErrors) return 'text-warning';
  return 'text-foreground';
}

/** Renders the progress ring or final status icon in the toggle button */
function ToggleStatusIcon({ isInstalling, allDone, hasErrors, doneCount, totalMissing, offset }: Readonly<{
  isInstalling: boolean; allDone: boolean; hasErrors: boolean;
  doneCount: number; totalMissing: number; offset: number;
}>) {
  if (isInstalling) {
    return (
      <>
        <svg className="absolute inset-0 w-7 h-7 -rotate-90" viewBox="0 0 44 44">
          <circle cx="22" cy="22" r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth="3" className="text-muted-foreground/15" />
          <circle cx="22" cy="22" r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={RING_CIRCUMFERENCE} strokeDashoffset={offset} className="text-primary transition-[transform,opacity] duration-700 ease-out" />
        </svg>
        <span className="text-xs font-bold text-primary tabular-nums">{doneCount}/{totalMissing}</span>
      </>
    );
  }
  if (allDone && !hasErrors) {
    return (
      <div className="w-7 h-7 rounded-full bg-success/20 flex items-center justify-center">
        <CheckIcon className="w-3.5 h-3.5 text-success" />
      </div>
    );
  }
  if (allDone && hasErrors) {
    return (
      <div className="w-7 h-7 rounded-full bg-warning/20 flex items-center justify-center">
        <WarningIcon className="w-3.5 h-3.5 text-warning" />
      </div>
    );
  }
  return (
    <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
      <WrenchIcon className="w-3.5 h-3.5 text-primary" />
    </div>
  );
}

/** Renders the expanded panel header with status icon and title */
function PanelHeader({ allDone, hasErrors, onCollapse }: Readonly<{
  allDone: boolean; hasErrors: boolean; onCollapse: () => void;
}>) {
  let title: string;
  if (!allDone) title = 'Configurando ambiente';
  else if (hasErrors) title = 'Instalação com falhas';
  else title = 'Ambiente pronto';

  return (
    <div className="flex items-center justify-between px-4 py-3 border-b border-border">
      <div className="flex items-center gap-2.5">
        {allDone ? (
          <div className={cn("w-5 h-5 rounded-full flex items-center justify-center", hasErrors ? "bg-warning/20" : "bg-success/20")}>
            {hasErrors ? <WarningIcon className="w-3 h-3 text-warning" /> : <CheckIcon className="w-3 h-3 text-success" />}
          </div>
        ) : (
          <WrenchIcon className="w-4 h-4 text-primary" />
        )}
        <span className="text-sm font-semibold text-foreground">{title}</span>
      </div>
      <IconButton onClick={onCollapse} size="sm" variant="ghost" className="p-1.5 rounded-lg" aria-label="Minimizar painel">
        <ChevronUpIcon className="w-3.5 h-3.5" />
      </IconButton>
    </div>
  );
}

// ─── Dep list item (extracted for complexity) ───────────────────────

function DepListItem({ dep, state, isTerminalOpen, onToggleTerminal, terminalRef }: Readonly<{
  dep: Dependency; state?: InstallState; isTerminalOpen: boolean;
  onToggleTerminal: (id: string) => void;
  terminalRef: React.RefObject<HTMLDivElement | null>;
}>) {
  const isDepInstalling = state?.status === 'installing';
  const isError = state?.status === 'error';
  const isDone = state?.status === 'done' || dep.installed;
  const hasOutput = (state?.output?.length ?? 0) > 0;

  return (
    <div className="border-b border-border/50 last:border-b-0">
      <Button
        variant="ghost"
        type="button"
        onClick={() => { if (hasOutput) onToggleTerminal(dep.id); }}
        className={[
          'w-full flex items-center gap-3 px-4 py-2.5 text-left h-auto rounded-none font-normal',
          hasOutput ? 'cursor-pointer hover:bg-muted/30' : 'cursor-default',
        ].join(' ')}
        aria-expanded={isTerminalOpen}
        tabIndex={hasOutput ? 0 : -1}
      >
        <div className="shrink-0 w-5 flex justify-center">
          <DepStatusIcon isDone={isDone} isInstalling={isDepInstalling} isError={isError} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-foreground">{dep.name}</span>
            {isDone && dep.version && (
              <span className="text-xs font-mono text-muted-foreground/70 bg-muted/60 px-1.5 py-0.5 rounded">{dep.version}</span>
            )}
            {!dep.required && (
              <span className="text-xs text-muted-foreground/50 italic">opcional</span>
            )}
          </div>
          {isError && state?.error && (
            <p className="text-xs text-warning/80 truncate mt-0.5">{state.error}</p>
          )}
        </div>
        {hasOutput && (
          <ChevronDownIcon className={['w-3 h-3 text-muted-foreground/50 transition-transform duration-150', isTerminalOpen ? 'rotate-180' : ''].join(' ')} />
        )}
      </Button>
      {isTerminalOpen && hasOutput && (
        <div
          ref={isDepInstalling ? terminalRef : undefined}
          className="bg-terminal-bg border-t border-border/30 max-h-[160px] overflow-y-auto px-3 py-2 font-mono text-xs leading-relaxed select-text"
        >
          {state!.output.map((line, i) => (
            <div key={`output-line-${i}`} className={terminalLineClass(line)}>{line}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────

/** Read an SSE stream from a dependency install and parse events. */
async function readDepInstallStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  depId: string,
  handleSSELine: (depId: string, event: string, data: string) => { success: boolean; handled: boolean },
): Promise<boolean> {
  const decoder = new TextDecoder();
  let buffer = '';
  let success = false;
  let currentEvent = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('event: ')) {
        currentEvent = line.slice(7);
      } else if (line.startsWith('data: ')) {
        const result = handleSSELine(depId, currentEvent, line.slice(6));
        if (result.success) success = true;
      }
    }
  }

  return success;
}

export function BootstrapWizard() {
  const [deps, setDeps] = useState<Dependency[]>([]);
  const [allMet, setAllMet] = useState(true);
  const [loading, setLoading] = useState(true);
  const [installStates, setInstallStates] = useState<Record<string, InstallState>>({});
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [autoInstallStarted, setAutoInstallStarted] = useState(false);
  const [currentInstallingId, setCurrentInstallingId] = useState('');
  const [doneCount, setDoneCount] = useState(0);
  const [totalMissing, setTotalMissing] = useState(0);
  const [allDone, setAllDone] = useState(false);
  const [hasErrors, setHasErrors] = useState(false);
  const [expandedTerminalId, setExpandedTerminalId] = useState<string | null>(null);
  const terminalRef = useRef<HTMLDivElement>(null);

  // ─── Carregar dependências ──────────────────────────────────────────

  const fetchDeps = useCallback(async () => {
    try {
      const res = await fetch(`${GHOST_URL}/setup/dependencies`);
      if (!res.ok) return;
      const data: DepsResponse = await res.json();
      setDeps(data.dependencies);
      setAllMet(data.allMet);
      const missing = data.dependencies.filter((d) => !d.installed);
      setTotalMissing(missing.length);
    } catch {
      // Silently fail — não bloqueia nada
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDeps();
  }, [fetchDeps]);

  // ─── Instalar dependência (SSE) ────────────────────────────────────

  const handleSSELine = useCallback((depId: string, currentEvent: string, dataStr: string): { success: boolean; handled: boolean } => {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(dataStr);
    } catch {
      return { success: false, handled: false };
    }

    if (currentEvent === 'output') {
      setInstallStates((prev) => ({
        ...prev,
        [depId]: { ...prev[depId], output: [...(prev[depId]?.output || []), data.text as string] },
      }));
      requestAnimationFrame(() => {
        terminalRef.current?.scrollTo({ top: terminalRef.current.scrollHeight, behavior: 'smooth' });
      });
      return { success: false, handled: true };
    }

    if (currentEvent !== 'status') return { success: false, handled: false };

    if (data.status === 'done') {
      setInstallStates((prev) => ({ ...prev, [depId]: { ...prev[depId], status: 'done' } }));
      return { success: true, handled: true };
    }
    if (data.status === 'error') {
      setInstallStates((prev) => ({ ...prev, [depId]: { ...prev[depId], status: 'error', error: data.message as string } }));
      return { success: false, handled: true };
    }

    return { success: false, handled: false };
  }, []);

  const installDep = useCallback(async (dep: Dependency): Promise<boolean> => {
    setCurrentInstallingId(dep.id);
    setInstallStates((prev) => ({
      ...prev,
      [dep.id]: { status: 'installing', output: [] },
    }));

    try {
      const res = await fetch(`${GHOST_URL}/setup/dependencies/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: dep.id }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response body');

      return await readDepInstallStream(reader, dep.id, handleSSELine);
    } catch (e) {
      setInstallStates((prev) => ({
        ...prev,
        [dep.id]: {
          status: 'error',
          output: prev[dep.id]?.output || [],
          error: (e as Error).message,
        },
      }));
      return false;
    }
  }, [handleSSELine]);

  // ─── Auto-install em sequência ─────────────────────────────────────

  useEffect(() => {
    if (loading || allMet || autoInstallStarted || dismissed) return;

    const missing = deps.filter((d) => !d.installed);
    if (missing.length === 0) return;

    setAutoInstallStarted(true);

    const runAll = async () => {
      let completed = 0;
      let errored = false;

      for (const dep of missing) {
        const ok = await installDep(dep);
        if (ok) {
          completed++;
          setDoneCount(completed);
        } else {
          errored = true;
        }
      }

      setCurrentInstallingId('');

      // Re-fetch deps from backend BEFORE marking as done —
      // the backend refreshes PATH after each install, so this
      // re-check should detect the freshly installed binaries.
      await fetchDeps();

      setHasErrors(errored);
      setAllDone(true);

      // Sucesso total → persistir dismissed para não mostrar novamente
      if (!errored) {
        persistDismissed();
      }
    };

    void runAll();
  }, [loading, allMet, deps, autoInstallStarted, dismissed, installDep, fetchDeps]);

  // ─── Não mostrar se tudo ok ou dismissed ───────────────────────────

  if (loading || allMet || dismissed) return null;

  // ─── Derivados ─────────────────────────────────────────────────────

  const isInstalling = !allDone && autoInstallStarted;
  const progress = computeProgress(doneCount, totalMissing);
  const offset = ringOffset(progress);
  const currentDep = deps.find((d) => d.id === currentInstallingId);

  // ─── Render ────────────────────────────────────────────────────────

  return (
    <div data-testid="bootstrap-wizard" className="fixed top-[50px] right-4 z-40 flex flex-col items-end gap-2">

      {/* ─── Botão flutuante (sempre visível) ─── */}
      <Button
        variant="ghost"
        onClick={() => setExpanded(!expanded)}
        data-testid="bootstrap-toggle"
        className={[
          'group flex items-center gap-2.5 rounded-full border shadow-lg cursor-pointer h-auto font-normal',
          'hover:shadow-xl hover:scale-[1.02] active:scale-[0.98]',
          expanded || allDone ? 'pl-2.5 pr-4 py-2' : 'pl-2.5 pr-3.5 py-2',
          resolveToggleButtonClass(allDone, hasErrors),
        ].join(' ')}
        aria-label={expanded ? 'Minimizar setup' : 'Expandir setup'}
      >
        {/* Progress ring / status icon */}
        <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
          <ToggleStatusIcon isInstalling={isInstalling} allDone={allDone} hasErrors={hasErrors} doneCount={doneCount} totalMissing={totalMissing} offset={offset} />
        </div>

        {/* Label text */}
        <span className={[
          'text-xs font-medium whitespace-nowrap transition-colors',
          resolveToggleLabelColor(allDone, hasErrors),
        ].join(' ')}>
          {resolveToggleLabel(isInstalling, currentDep, allDone, hasErrors)}
        </span>

        {/* Expand chevron */}
        <ChevronDownIcon
          className={[
            'w-3 h-3 text-muted-foreground/60 group-hover:text-muted-foreground transition-transform duration-150',
            expanded ? 'rotate-180' : '',
          ].join(' ')}
        />
      </Button>

      {/* ─── Painel expandido ─── */}
      {expanded && (
        <div
          className="w-[380px] rounded-xl border border-border bg-background shadow-2xl overflow-hidden"
          style={{ animation: 'slideDown 200ms ease-out' }}
        >
          {/* Header */}
          <PanelHeader allDone={allDone} hasErrors={hasErrors} onCollapse={() => setExpanded(false)} />

          {/* Progress bar */}
          {isInstalling && (
            <div className="h-0.5 bg-muted">
              <div
                className="h-full bg-primary transition-[width] duration-500 ease-out"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}

          {/* Lista de deps */}
          <div className="max-h-[360px] overflow-y-auto">
            {deps.map((dep) => (
              <DepListItem
                key={dep.id}
                dep={dep}
                state={installStates[dep.id]}
                isTerminalOpen={expandedTerminalId === dep.id}
                onToggleTerminal={(id) => setExpandedTerminalId(expandedTerminalId === id ? null : id)}
                terminalRef={terminalRef}
              />
            ))}
          </div>

          {/* Footer — só aparece quando terminou */}
          {allDone && (
            <div className="px-4 py-3 border-t border-border flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {(() => {
                  if (hasErrors) return `${doneCount}/${totalMissing} instalados — verifique os erros`;
                  if (totalMissing === 1) return "1 dependência instalada";
                  return `${totalMissing} dependências instaladas`;
                })()}
              </span>
              <Button
                size="sm"
                onClick={() => {
                  setDismissed(true);
                  persistDismissed();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer h-auto"
              >
                Fechar
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Animation keyframes */}
      <style jsx>{`
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

// ─── SVG Icons (inline, sem dependência externa) ─────────────────────

function CheckIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function XIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function WrenchIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function WarningIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SpinnerIcon({ className }: Readonly<{ className?: string }>) {
  return <Spinner size={14} className={className} />;
}

function ChevronDownIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronUpIcon({ className }: Readonly<{ className?: string }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M18 15l-6-6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
