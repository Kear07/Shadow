/**
 * StepPipeline — Premium vertical workflow visualization.
 *
 * Inspired by Vercel Workflow (clean negative space), Ant Design Steps
 * (dot timeline with fill-progressive connectors), and Magic UI
 * (animated beam particle on active connectors).
 *
 * Architecture: Composition pattern with slot-based layout.
 *   <StepPipeline>
 *     <StepNode>
 *       <StepNodeContent icon={...} trailing={...}>
 *         ...children
 *       </StepNodeContent>
 *     </StepNode>
 *   </StepPipeline>
 *
 * Visual signature:
 * - Timeline rail on the left (dot + line + arrow) — always visible
 * - Step cards float to the right of the rail
 * - Connector fills progressively (gradient) as steps complete
 * - Active step: breathing glow + shimmer beam on connector
 * - Done step: check pop + green filled line
 * - Failed step: shake + red accent
 * - Staggered entrance with spring easing
 */

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// ─── Types ────────────────────────────────────────────────────────

export type StepNodeStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

// ─── Status config ────────────────────────────────────────────────

const STATUS_CONFIG: Record<StepNodeStatus, {
  dotColor: string;
  dotBg: string;
  iconColor: string;
  cardBorder: string;
  cardBg: string;
  label: string;
  lineColor: string;
}> = {
  pending: {
    dotColor: 'border-muted-foreground/25',
    dotBg: '',
    iconColor: 'text-muted-foreground/50',
    cardBorder: 'border-border hover:border-muted-foreground/30',
    cardBg: '',
    label: 'Pendente',
    lineColor: 'bg-border',
  },
  running: {
    dotColor: 'border-primary',
    dotBg: 'bg-primary',
    iconColor: 'text-primary',
    cardBorder: 'border-primary/40',
    cardBg: 'bg-primary/[0.03]',
    label: 'Executando',
    lineColor: 'bg-primary/40',
  },
  done: {
    dotColor: 'border-success',
    dotBg: 'bg-success',
    iconColor: 'text-success',
    cardBorder: 'border-success/25',
    cardBg: 'bg-success/[0.03]',
    label: 'Concluído',
    lineColor: 'bg-success/50',
  },
  failed: {
    dotColor: 'border-destructive',
    dotBg: 'bg-destructive',
    iconColor: 'text-destructive',
    cardBorder: 'border-destructive/25',
    cardBg: 'bg-destructive/[0.03]',
    label: 'Falhou',
    lineColor: 'bg-destructive/30',
  },
  skipped: {
    dotColor: 'border-muted-foreground/15',
    dotBg: '',
    iconColor: 'text-muted-foreground/35',
    cardBorder: 'border-border/40',
    cardBg: 'opacity-50',
    label: 'Pulado',
    lineColor: 'bg-border/40',
  },
};

export function getStepStatusConfig(status: StepNodeStatus) {
  return STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
}

// ─── StepPipeline ─────────────────────────────────────────────────

interface StepPipelineProps {
  children: ReactNode;
  className?: string;
}

export function StepPipeline({ children, className }: Readonly<StepPipelineProps>) {
  return (
    <div className={cn('relative', className)}>
      {children}
    </div>
  );
}

// ─── StepConnector ────────────────────────────────────────────────

interface StepConnectorProps {
  fromStatus: StepNodeStatus;
  toStatus: StepNodeStatus;
  animated?: boolean;
  reverse?: boolean;
  className?: string;
}

/** Resolve rail line color class based on connector state */
function resolveRailColor(reverse: boolean, showShimmer: boolean, fromDone: boolean, toFailed: boolean): string {
  if (reverse) return 'bg-warning/60';
  if (showShimmer) return 'wf-connector-shimmer';
  if (fromDone) return STATUS_CONFIG.done.lineColor;
  if (toFailed) return STATUS_CONFIG.failed.lineColor;
  return STATUS_CONFIG.pending.lineColor;
}

/** Resolve chevron color class based on connector state */
function resolveChevronColor(reverse: boolean, fromDone: boolean, toActive: boolean): string {
  if (reverse) return 'text-warning/60 rotate-180 bottom-auto top-[-1px]';
  if (fromDone) return 'text-success/50';
  if (toActive) return 'text-primary/40';
  return 'text-muted-foreground/15';
}

export function StepConnector({
  fromStatus,
  toStatus,
  animated,
  reverse,
  className,
}: Readonly<StepConnectorProps>) {
  const fromDone = fromStatus === 'done';
  const toActive = toStatus === 'running';
  const toFailed = toStatus === 'failed';
  const showShimmer = animated && toActive && !reverse;

  return (
    <div className={cn('relative ml-[15px] h-7', className)} aria-hidden>
      {/* Rail line */}
      <div className={cn(
        'absolute left-0 top-0 bottom-0 w-[2px] rounded-full transition-all duration-700',
        resolveRailColor(!!reverse, !!showShimmer, fromDone, toFailed),
      )} />

      {/* Chevron arrow */}
      <svg
        className={cn(
          'absolute left-[-3px] bottom-[-1px] w-2 h-[6px] transition-colors duration-500',
          resolveChevronColor(!!reverse, fromDone, toActive),
        )}
        viewBox="0 0 8 6"
        fill="currentColor"
      >
        <path d="M4 6L0 0h8z" />
      </svg>

      {/* Beam particle — forward */}
      {showShimmer && (
        <div className="absolute left-[-1px] w-1 h-1 rounded-full bg-primary shadow-[0_0_8px_2px] shadow-primary/60 wf-animate-travel" />
      )}

      {/* Beam particle — reverse */}
      {animated && reverse && (
        <div className="absolute left-[-1px] w-1 h-1 rounded-full bg-warning shadow-[0_0_8px_2px] shadow-warning/60 wf-animate-travel-up" />
      )}
    </div>
  );
}

// ─── StepNode ─────────────────────────────────────────────────────

interface StepNodeProps {
  status: StepNodeStatus;
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
  animationDelay?: number;
  className?: string;
}

export function StepNode({
  status,
  selected,
  onClick,
  children,
  animationDelay = 0,
  className,
}: Readonly<StepNodeProps>) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  const isActive = status === 'running';
  const isDone = status === 'done';
  const isFailed = status === 'failed';

  return (
    <div
      className="flex gap-3 wf-animate-stagger-in"
      style={{ animationDelay: `${animationDelay}ms` }}
    >
      {/* ── Timeline dot ── */}
      <div className="flex flex-col items-center shrink-0 pt-4">
        <div className="relative">
          {/* Outer ring / filled dot */}
          <div className={cn(
            'h-[14px] w-[14px] rounded-full border-2 transition-all duration-500',
            config.dotColor,
            (isDone || isActive || isFailed) && config.dotBg,
          )}>
            {/* Inner icon for done — mounts on status change → triggers check-pop */}
            {isDone && (
              <svg className="h-full w-full text-white p-px wf-animate-check-pop" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6.5L5 8.5L9 4" />
              </svg>
            )}
            {/* Inner X for failed */}
            {isFailed && (
              <svg className="h-full w-full text-white p-px" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M3.5 3.5L8.5 8.5M8.5 3.5L3.5 8.5" />
              </svg>
            )}
          </div>

          {/* Active pulse ring — mounts only when running → triggers ping */}
          {isActive && (
            <>
              <div className="absolute inset-[-3px] rounded-full border border-primary/20 wf-animate-ping-slow" />
              <div className="absolute inset-[-1px] rounded-full border border-primary/30" />
            </>
          )}

          {/* Pending inner dot */}
          {status === 'pending' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="h-1 w-1 rounded-full bg-muted-foreground/20" />
            </div>
          )}

          {/* Skipped dash */}
          {status === 'skipped' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="h-px w-2 bg-muted-foreground/25" />
            </div>
          )}
        </div>
      </div>

      {/* ── Step card ── */}
      <div
        key={`card-${status}`}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onClick={onClick}
        onKeyDown={onClick ? (e) => { if (e.key === 'Enter') onClick(); } : undefined}
        className={cn(
          'flex-1 min-w-0 flex flex-col rounded-xl border',
          'transition-all duration-300 ease-out',
          config.cardBorder,
          config.cardBg,
          onClick && 'cursor-pointer',
          selected && 'ring-1 ring-primary/25 border-primary/35',
          isActive && 'wf-active-glow',
          isFailed && 'wf-animate-shake',
          className,
        )}
      >
        {/* Active accent line */}
        {isActive && (
          <div className="h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent mx-3" />
        )}
        {children}
      </div>
    </div>
  );
}

// ─── StepNodeIcon ─────────────────────────────────────────────────

interface StepNodeIconProps {
  status: StepNodeStatus;
  className?: string;
}

export function StepNodeIcon({ status, className }: Readonly<StepNodeIconProps>) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  const base = cn('shrink-0', className);

  switch (status) {
    case 'running':
      return (
        <div className={cn('relative', base)}>
          <svg className={cn('h-5 w-5 wf-animate-spin', config.iconColor)} viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.5" opacity="0.15" />
            <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </div>
      );
    case 'done':
      return (
        <svg className={cn('h-5 w-5 wf-animate-check-pop', config.iconColor, base)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" className="fill-success/8" strokeWidth="1.5" />
          <path d="m9 12 2 2 4-4" strokeWidth="2.5" />
        </svg>
      );
    case 'failed':
      return (
        <svg className={cn('h-5 w-5 wf-animate-shake', config.iconColor, base)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" className="fill-destructive/8" strokeWidth="1.5" />
          <path d="m15 9-6 6M9 9l6 6" strokeWidth="2.5" />
        </svg>
      );
    case 'skipped':
      return <div className={cn('h-5 w-5 rounded-full border-2 border-dashed', config.dotColor, base)} />;
    default:
      return (
        <div className={cn('h-5 w-5 rounded-full border-2 flex items-center justify-center', config.dotColor, base)}>
          <div className="h-1.5 w-1.5 rounded-full bg-muted-foreground/20" />
        </div>
      );
  }
}

// ─── StepNodeContent ──────────────────────────────────────────────

interface StepNodeContentProps {
  icon: ReactNode;
  children: ReactNode;
  trailing?: ReactNode;
  className?: string;
}

export function StepNodeContent({ icon, children, trailing, className }: Readonly<StepNodeContentProps>) {
  return (
    <div className={cn('flex items-start gap-3 p-4', className)}>
      <div className="mt-0.5 shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">{children}</div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

// ─── MiniPipeline helpers ────────────────────────────────────────

/** Resolve connector color for MiniPipeline */
function miniConnectorColor(status: StepNodeStatus): string {
  if (status === 'done') return 'bg-success/40';
  if (status === 'running') return 'bg-primary/30';
  if (status === 'failed') return 'bg-destructive/25';
  return 'bg-border/60';
}

/** Resolve dot color for MiniPipeline */
function miniDotColor(status: StepNodeStatus): string {
  if (status === 'done') return 'bg-success';
  if (status === 'running') return 'bg-primary shadow-[0_0_8px_2px] shadow-primary/40';
  if (status === 'failed') return 'bg-destructive';
  if (status === 'skipped') return 'bg-muted-foreground/20';
  return 'bg-muted-foreground/15';
}

// ─── MiniPipeline ─────────────────────────────────────────────────

interface MiniPipelineProps {
  steps: Array<{ status: StepNodeStatus; label: string }>;
  currentIndex: number;
  className?: string;
}

export function MiniPipeline({ steps, currentIndex, className }: Readonly<MiniPipelineProps>) {
  return (
    <div className={cn('flex items-center', className)}>
      {steps.map((step, i) => {
        const isCurrent = i === currentIndex;
        const isRunning = step.status === 'running';
        const isPast = step.status === 'done' || isRunning || step.status === 'failed';

        return (
          <div key={`step-${i}`} className="flex items-center">
            {/* Connector */}
            {i > 0 && (
              <div className={cn(
                'h-px transition-all duration-500 ease-out',
                isPast ? 'w-5' : 'w-4',
                miniConnectorColor(step.status),
              )} />
            )}

            {/* Dot */}
            <div className="relative group/dot">
              <div className={cn(
                'rounded-full transition-all duration-300 ease-out',
                isCurrent ? 'h-2.5 w-2.5' : 'h-[7px] w-[7px]',
                miniDotColor(step.status),
                isRunning && 'wf-animate-pulse',
              )} />

              {/* Tooltip */}
              <span className={cn(
                'absolute -top-7 left-1/2 -translate-x-1/2 z-10',
                'text-[10px] leading-tight text-muted-foreground whitespace-nowrap',
                'opacity-0 group-hover/dot:opacity-100 transition-opacity duration-150',
                'pointer-events-none bg-background px-1.5 py-0.5 rounded',
                'border border-border shadow-sm',
              )}>
                {step.label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
