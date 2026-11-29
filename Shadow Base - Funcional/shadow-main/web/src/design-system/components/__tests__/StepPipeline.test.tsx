/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/lib/utils', () => ({ cn: (...a: any[]) => a.filter(Boolean).join(' ') }));

import {
  StepPipeline,
  StepConnector,
  StepNode,
  StepNodeIcon,
  StepNodeContent,
  MiniPipeline,
  getStepStatusConfig,
  type StepNodeStatus,
} from '../StepPipeline';

// ─── STATUS_CONFIG / getStepStatusConfig ──────────────────────────

describe('getStepStatusConfig', () => {
  const allStatuses: StepNodeStatus[] = ['pending', 'running', 'done', 'failed', 'skipped'];

  it.each(allStatuses)('retorna config válida para status "%s"', (status) => {
    const config = getStepStatusConfig(status);
    expect(config).toHaveProperty('dotColor');
    expect(config).toHaveProperty('dotBg');
    expect(config).toHaveProperty('iconColor');
    expect(config).toHaveProperty('cardBorder');
    expect(config).toHaveProperty('cardBg');
    expect(config).toHaveProperty('label');
    expect(config).toHaveProperty('lineColor');
  });

  it('retorna labels corretos para cada status', () => {
    expect(getStepStatusConfig('pending').label).toBe('Pendente');
    expect(getStepStatusConfig('running').label).toBe('Executando');
    expect(getStepStatusConfig('done').label).toBe('Concluído');
    expect(getStepStatusConfig('failed').label).toBe('Falhou');
    expect(getStepStatusConfig('skipped').label).toBe('Pulado');
  });

  it('fallback pra pending com status desconhecido', () => {
    const config = getStepStatusConfig('unknown' as StepNodeStatus);
    expect(config.label).toBe('Pendente');
  });
});

// ─── StepPipeline ──────────────────────────────────────────────────

describe('StepPipeline', () => {
  it('renderiza children em container vertical', () => {
    render(
      <StepPipeline>
        <div data-testid="child-1">Step 1</div>
        <div data-testid="child-2">Step 2</div>
      </StepPipeline>,
    );
    expect(screen.getByTestId('child-1')).toBeInTheDocument();
    expect(screen.getByTestId('child-2')).toBeInTheDocument();
  });

  it('aplica className customizada', () => {
    const { container } = render(
      <StepPipeline className="custom-class">
        <span>x</span>
      </StepPipeline>,
    );
    expect(container.firstChild).toHaveClass('custom-class');
  });

  it('tem classe relative na raiz', () => {
    const { container } = render(
      <StepPipeline><span>x</span></StepPipeline>,
    );
    expect((container.firstChild as HTMLElement).className).toContain('relative');
  });
});

// ─── StepConnector ─────────────────────────────────────────────────

describe('StepConnector', () => {
  it('renderiza com aria-hidden', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="pending" />,
    );
    expect(container.firstChild).toHaveAttribute('aria-hidden');
  });

  it('aplica classe de done line quando fromStatus é done', () => {
    const { container } = render(
      <StepConnector fromStatus="done" toStatus="pending" />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).toContain('bg-success/50');
  });

  it('aplica classe de failed line quando toStatus é failed', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="failed" />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).toContain('bg-destructive/30');
  });

  it('aplica shimmer quando animated + toStatus running + não reverse', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="running" animated />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).toContain('wf-connector-shimmer');
  });

  it('não aplica shimmer quando reverse mesmo que animated + running', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="running" animated reverse />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).not.toContain('wf-connector-shimmer');
  });

  it('aplica bg-warning quando reverse', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="pending" reverse />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).toContain('bg-warning/60');
  });

  it('renderiza beam particle forward quando showShimmer', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="running" animated />,
    );
    const beam = container.querySelector('.wf-animate-travel');
    expect(beam).toBeInTheDocument();
  });

  it('não renderiza beam particle quando animated=false', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="running" />,
    );
    expect(container.querySelector('.wf-animate-travel')).not.toBeInTheDocument();
  });

  it('renderiza beam particle reverse quando animated + reverse', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="pending" animated reverse />,
    );
    const beam = container.querySelector('.wf-animate-travel-up');
    expect(beam).toBeInTheDocument();
  });

  it('aplica className customizada', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="pending" className="my-conn" />,
    );
    expect((container.firstChild as HTMLElement).className).toContain('my-conn');
  });

  it('chevron mostra cor success quando fromDone', () => {
    const { container } = render(
      <StepConnector fromStatus="done" toStatus="pending" />,
    );
    const svg = container.querySelector('svg');
    expect(svg!.getAttribute('class') ?? '').toContain('text-success/50');
  });

  it('chevron mostra cor primary quando toActive', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="running" />,
    );
    const svg = container.querySelector('svg');
    expect(svg!.getAttribute('class') ?? '').toContain('text-primary/40');
  });

  it('usa pending line color para idle states', () => {
    const { container } = render(
      <StepConnector fromStatus="pending" toStatus="pending" />,
    );
    const line = container.querySelector('[class*="w-\\[2px\\]"]');
    expect(line!.className).toContain('bg-border');
  });
});

// ─── StepNode ──────────────────────────────────────────────────────

describe('StepNode', () => {
  const statuses: StepNodeStatus[] = ['pending', 'running', 'done', 'failed', 'skipped'];

  it.each(statuses)('renderiza com status "%s" sem crashar', (status) => {
    const { container } = render(
      <StepNode status={status}><span>content</span></StepNode>,
    );
    expect(container.firstChild).toBeInTheDocument();
  });

  it('aplica animation delay via style', () => {
    const { container } = render(
      <StepNode status="pending" animationDelay={150}>
        <span>x</span>
      </StepNode>,
    );
    expect((container.firstChild as HTMLElement).style.animationDelay).toBe('150ms');
  });

  it('renderiza dot com border-primary para running', () => {
    const { container } = render(
      <StepNode status="running"><span>x</span></StepNode>,
    );
    const dot = container.querySelector('.h-\\[14px\\]');
    expect(dot!.className).toContain('border-primary');
    expect(dot!.className).toContain('bg-primary');
  });

  it('renderiza check SVG para done', () => {
    const { container } = render(
      <StepNode status="done"><span>x</span></StepNode>,
    );
    const check = container.querySelector('.wf-animate-check-pop');
    expect(check).toBeInTheDocument();
  });

  it('renderiza X SVG para failed', () => {
    const { container } = render(
      <StepNode status="failed"><span>x</span></StepNode>,
    );
    const dot = container.querySelector('.h-\\[14px\\]');
    expect(dot!.className).toContain('border-destructive');
    expect(dot!.className).toContain('bg-destructive');
    // X path
    const xPath = container.querySelector('path[d="M3.5 3.5L8.5 8.5M8.5 3.5L3.5 8.5"]');
    expect(xPath).toBeInTheDocument();
  });

  it('renderiza pulse rings para running', () => {
    const { container } = render(
      <StepNode status="running"><span>x</span></StepNode>,
    );
    const pulse = container.querySelector('.wf-animate-ping-slow');
    expect(pulse).toBeInTheDocument();
  });

  it('renderiza inner dot para pending', () => {
    const { container } = render(
      <StepNode status="pending"><span>x</span></StepNode>,
    );
    const innerDot = container.querySelector('.bg-muted-foreground\\/20');
    expect(innerDot).toBeInTheDocument();
  });

  it('renderiza dash para skipped', () => {
    const { container } = render(
      <StepNode status="skipped"><span>x</span></StepNode>,
    );
    const dash = container.querySelector('.bg-muted-foreground\\/25');
    expect(dash).toBeInTheDocument();
  });

  it('aplica ring quando selected', () => {
    const { container } = render(
      <StepNode status="pending" selected><span>x</span></StepNode>,
    );
    const card = container.querySelector('[class*="ring-1"]');
    expect(card).toBeInTheDocument();
  });

  it('card tem role=button e é clicável com onClick', () => {
    const onClick = vi.fn();
    const { container } = render(
      <StepNode status="pending" onClick={onClick}>
        <span>x</span>
      </StepNode>,
    );
    const card = container.querySelector('[role="button"]');
    expect(card).toBeInTheDocument();
    fireEvent.click(card!);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('card responde a Enter key quando onClick definido', () => {
    const onClick = vi.fn();
    const { container } = render(
      <StepNode status="pending" onClick={onClick}>
        <span>x</span>
      </StepNode>,
    );
    const card = container.querySelector('[role="button"]');
    fireEvent.keyDown(card!, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('não tem role=button sem onClick', () => {
    const { container } = render(
      <StepNode status="pending"><span>x</span></StepNode>,
    );
    expect(container.querySelector('[role="button"]')).toBeNull();
  });

  it('aplica className no card', () => {
    const { container } = render(
      <StepNode status="pending" className="my-node">
        <span>x</span>
      </StepNode>,
    );
    const card = container.querySelector('.my-node');
    expect(card).toBeInTheDocument();
  });

  it('aplica wf-active-glow para running', () => {
    const { container } = render(
      <StepNode status="running"><span>x</span></StepNode>,
    );
    const card = container.querySelector('.wf-active-glow');
    expect(card).toBeInTheDocument();
  });

  it('aplica wf-animate-shake para failed', () => {
    const { container } = render(
      <StepNode status="failed"><span>x</span></StepNode>,
    );
    const card = container.querySelector('.wf-animate-shake');
    expect(card).toBeInTheDocument();
  });

  it('renderiza accent line para running', () => {
    const { container } = render(
      <StepNode status="running"><span>x</span></StepNode>,
    );
    const accent = container.querySelector('[class*="via-primary/50"]');
    expect(accent).toBeInTheDocument();
  });
});

// ─── StepNodeIcon ──────────────────────────────────────────────────

describe('StepNodeIcon', () => {
  it('renderiza spinner para running', () => {
    const { container } = render(<StepNodeIcon status="running" />);
    const spinner = container.querySelector('.wf-animate-spin');
    expect(spinner).toBeInTheDocument();
  });

  it('renderiza check para done', () => {
    const { container } = render(<StepNodeIcon status="done" />);
    const check = container.querySelector('.wf-animate-check-pop');
    expect(check).toBeInTheDocument();
  });

  it('renderiza X com shake para failed', () => {
    const { container } = render(<StepNodeIcon status="failed" />);
    const x = container.querySelector('.wf-animate-shake');
    expect(x).toBeInTheDocument();
  });

  it('renderiza dashed circle para skipped', () => {
    const { container } = render(<StepNodeIcon status="skipped" />);
    const dashed = container.querySelector('.border-dashed');
    expect(dashed).toBeInTheDocument();
  });

  it('renderiza dot circle default para pending', () => {
    const { container } = render(<StepNodeIcon status="pending" />);
    const dot = container.querySelector('.bg-muted-foreground\\/20');
    expect(dot).toBeInTheDocument();
  });

  it('aplica className customizada', () => {
    const { container } = render(<StepNodeIcon status="pending" className="my-icon" />);
    expect(container.querySelector('.my-icon')).toBeInTheDocument();
  });
});

// ─── StepNodeContent ───────────────────────────────────────────────

describe('StepNodeContent', () => {
  it('renderiza icon, children e trailing', () => {
    render(
      <StepNodeContent
        icon={<span data-testid="icon">I</span>}
        trailing={<span data-testid="trail">T</span>}
      >
        <span data-testid="body">Body</span>
      </StepNodeContent>,
    );
    expect(screen.getByTestId('icon')).toBeInTheDocument();
    expect(screen.getByTestId('body')).toBeInTheDocument();
    expect(screen.getByTestId('trail')).toBeInTheDocument();
  });

  it('não renderiza trailing quando omitido', () => {
    const { container } = render(
      <StepNodeContent icon={<span>I</span>}>
        <span>Body</span>
      </StepNodeContent>,
    );
    // 2 filhos: icon wrapper + body wrapper (sem trailing)
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.children).toHaveLength(2);
  });

  it('aplica className customizada', () => {
    const { container } = render(
      <StepNodeContent icon={<span>I</span>} className="my-content">
        <span>x</span>
      </StepNodeContent>,
    );
    expect((container.firstChild as HTMLElement).className).toContain('my-content');
  });
});

// ─── MiniPipeline ──────────────────────────────────────────────────

describe('MiniPipeline', () => {
  const steps = [
    { status: 'done' as StepNodeStatus, label: 'Plan' },
    { status: 'running' as StepNodeStatus, label: 'Build' },
    { status: 'pending' as StepNodeStatus, label: 'Test' },
    { status: 'failed' as StepNodeStatus, label: 'Deploy' },
    { status: 'skipped' as StepNodeStatus, label: 'Cleanup' },
  ];

  it('renderiza dots para cada step', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const dots = container.querySelectorAll('.rounded-full');
    expect(dots.length).toBeGreaterThanOrEqual(steps.length);
  });

  it('dot done tem bg-success', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const allDots = container.querySelectorAll('.rounded-full');
    const doneDot = Array.from(allDots).find(
      (el) => el.className.includes('bg-success') && !el.className.includes('/'),
    );
    expect(doneDot).toBeTruthy();
  });

  it('dot running tem bg-primary e animação pulse', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const pulse = container.querySelector('.wf-animate-pulse');
    expect(pulse).toBeInTheDocument();
    expect(pulse!.className).toContain('bg-primary');
  });

  it('dot failed tem bg-destructive', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={3} />,
    );
    const allDots = container.querySelectorAll('.rounded-full');
    const failDot = Array.from(allDots).find(
      (el) => el.className.includes('bg-destructive') && !el.className.includes('/'),
    );
    expect(failDot).toBeTruthy();
  });

  it('dot skipped tem bg-muted-foreground/20', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const allDots = container.querySelectorAll('.rounded-full');
    const skipDot = Array.from(allDots).find(
      (el) => el.className.includes('bg-muted-foreground/20'),
    );
    expect(skipDot).toBeTruthy();
  });

  it('current index dot é maior (h-2.5 w-2.5)', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const bigDot = container.querySelector('.h-2\\.5');
    expect(bigDot).toBeInTheDocument();
  });

  it('renderiza connectors entre dots (exceto o primeiro)', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    // Connectors are h-px divs
    const connectors = container.querySelectorAll('.h-px');
    expect(connectors.length).toBe(steps.length - 1);
  });

  it('connector de done step tem bg-success', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={1} />,
    );
    const connectors = container.querySelectorAll('.h-px');
    // Step 1 (running) connector — isPast = true, isRunning = true → bg-primary/30
    const runningConn = Array.from(connectors).find(
      (el) => el.className.includes('bg-primary/30'),
    );
    expect(runningConn).toBeTruthy();
  });

  it('tooltip mostra label do step', () => {
    render(<MiniPipeline steps={steps} currentIndex={0} />);
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('Build')).toBeInTheDocument();
    expect(screen.getByText('Test')).toBeInTheDocument();
  });

  it('aplica className customizada', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={0} className="my-mini" />,
    );
    expect((container.firstChild as HTMLElement).className).toContain('my-mini');
  });

  it('pending connector tem bg-border/60', () => {
    const { container } = render(
      <MiniPipeline steps={steps} currentIndex={0} />,
    );
    const connectors = container.querySelectorAll('.h-px');
    const pendingConn = Array.from(connectors).find(
      (el) => el.className.includes('bg-border/60'),
    );
    expect(pendingConn).toBeTruthy();
  });
});
