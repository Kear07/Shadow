/**
 * Testes de renderização do ProcessingPill com @testing-library/react.
 *
 * Diferente do ProcessingPill.test.ts (source-parsing), estes testes
 * renderizam o componente de verdade no happy-dom e verificam o DOM output.
 *
 * Cenários cobertos:
 * - Label padrão "Processando"
 * - Label customizado via prop
 * - retryInfo: label "Retentando N/M" e classe CSS amber
 * - Quantidade de strings vibrantes
 * - ProcessingStrings isolado
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProcessingPill, ProcessingStrings } from '../ProcessingPill';

describe('ProcessingPill — renderização', () => {
  // ── Label padrão ──

  it('deve renderizar label padrão "Processando" quando sem props', () => {
    render(<ProcessingPill />);
    expect(screen.getByText('Processando')).toBeInTheDocument();
  });

  // ── Label customizado ──

  it('deve renderizar label customizado via prop', () => {
    render(<ProcessingPill label="Analisando código" />);
    expect(screen.getByText('Analisando código')).toBeInTheDocument();
  });

  // ── retryInfo: label de tentativa ──

  it('deve exibir "Retentando 1/4" na primeira tentativa', () => {
    render(<ProcessingPill retryInfo={{ attempt: 1, maxAttempts: 4 }} />);
    expect(screen.getByText('Retentando 1/4')).toBeInTheDocument();
  });

  it('deve exibir "Retentando 2/4" na segunda tentativa', () => {
    render(<ProcessingPill retryInfo={{ attempt: 2, maxAttempts: 4 }} />);
    expect(screen.getByText('Retentando 2/4')).toBeInTheDocument();
  });

  it('deve exibir "Retentando 4/4" na última tentativa', () => {
    render(<ProcessingPill retryInfo={{ attempt: 4, maxAttempts: 4 }} />);
    expect(screen.getByText('Retentando 4/4')).toBeInTheDocument();
  });

  // ── retryInfo: sobrescreve label customizado ──

  it('retryInfo deve ter prioridade sobre label customizado', () => {
    render(<ProcessingPill label="Ignorado" retryInfo={{ attempt: 3, maxAttempts: 4 }} />);
    expect(screen.getByText('Retentando 3/4')).toBeInTheDocument();
    expect(screen.queryByText('Ignorado')).not.toBeInTheDocument();
  });

  // ── Classe CSS amber pra retry ──

  it('deve aplicar classe processing-pill-retry quando retryInfo presente', () => {
    const { container } = render(
      <ProcessingPill retryInfo={{ attempt: 1, maxAttempts: 4 }} />,
    );
    const pill = container.querySelector('.processing-pill');
    expect(pill).toHaveClass('processing-pill-retry');
  });

  it('NÃO deve ter classe processing-pill-retry sem retryInfo', () => {
    const { container } = render(<ProcessingPill />);
    const pill = container.querySelector('.processing-pill');
    expect(pill).not.toHaveClass('processing-pill-retry');
  });

  it('NÃO deve ter classe processing-pill-retry com retryInfo null', () => {
    const { container } = render(<ProcessingPill retryInfo={null} />);
    const pill = container.querySelector('.processing-pill');
    expect(pill).not.toHaveClass('processing-pill-retry');
  });

  // ── Strings vibrantes ──

  it('deve renderizar exatamente 3 strings vibrantes', () => {
    const { container } = render(<ProcessingPill />);
    const strings = container.querySelectorAll('.processing-string');
    expect(strings.length).toBe(3);
  });

  it('cada string deve ter classe processing-string-N (1..3)', () => {
    const { container } = render(<ProcessingPill />);
    for (let i = 1; i <= 3; i++) {
      expect(container.querySelector(`.processing-string-${i}`)).toBeTruthy();
    }
  });

  // ── aria-hidden nas strings ──

  it('container de strings deve ter aria-hidden="true"', () => {
    const { container } = render(<ProcessingPill />);
    const stringsContainer = container.querySelector('.processing-strings');
    expect(stringsContainer).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('ProcessingStrings — renderização isolada', () => {
  it('deve renderizar 3 strings com animação', () => {
    const { container } = render(<ProcessingStrings />);
    const strings = container.querySelectorAll('.processing-string');
    expect(strings.length).toBe(3);
  });

  it('deve aceitar className customizado', () => {
    const { container } = render(<ProcessingStrings className="minha-classe" />);
    const wrapper = container.querySelector('.processing-strings');
    expect(wrapper?.className).toContain('minha-classe');
  });

  it('modo randomize deve manter 3 strings (ordem/delays aleatórios)', () => {
    const { container } = render(<ProcessingStrings randomize />);
    const strings = container.querySelectorAll('.processing-string');
    expect(strings.length).toBe(3);
  });
});
