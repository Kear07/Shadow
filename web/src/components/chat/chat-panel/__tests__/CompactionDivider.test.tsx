import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', () => ({
  TextDivider: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <div data-testid="text-divider" className={className}>
      <div className="h-px bg-border/40" />
      <span>{children}</span>
      <div className="h-px bg-border/40" />
    </div>
  ),
}));

import React from 'react';
import { CompactionDivider } from '../CompactionDivider';

afterEach(cleanup);

describe('CompactionDivider', () => {
  it('deve renderizar o TextDivider DS', () => {
    render(<CompactionDivider />);
    expect(screen.getByTestId('text-divider')).toBeTruthy();
  });

  it('deve renderizar texto "Acima foi compactado"', () => {
    render(<CompactionDivider />);
    expect(screen.getByText('Acima foi compactado')).toBeTruthy();
  });

  it('deve usar TextDivider com className de padding', () => {
    render(<CompactionDivider />);
    const divider = screen.getByTestId('text-divider');
    expect(divider.className).toContain('py-3');
    expect(divider.className).toContain('px-4');
  });
});
