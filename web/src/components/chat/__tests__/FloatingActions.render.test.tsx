/**
 * Testes de renderização do FloatingActions — toolbar flutuante de ações da bolha.
 *
 * FloatingActions é puramente presentacional (sem stores, sem hooks internos).
 * Cenários cobertos:
 * - Botão de copy com estado copied/não-copied
 * - Botão reply opcional (só aparece quando onReply fornecido)
 * - Botão regenerate opcional (só aparece quando onRegenerate fornecido)
 * - Botão delete opcional (só aparece quando onDelete fornecido)
 * - Estado confirmingDelete: esconde delete, mostra texto "Deletar?" + confirm/cancel
 * - Callbacks chamados corretamente
 * - Visibilidade condicional via classes CSS
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// lucide-react — stubs mínimos: preserva o original e sobrescreve apenas os ícones usados
vi.mock('lucide-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('lucide-react')>();
  return {
    ...actual,
    Copy:      () => <svg data-testid="icon-copy" />,
    Check:     () => <svg data-testid="icon-check" />,
    Reply:     () => <svg data-testid="icon-reply" />,
    RefreshCw: () => <svg data-testid="icon-refresh-cw" />,
    Split:     () => <svg data-testid="icon-split" />,
    Trash2:    () => <svg data-testid="icon-trash2" />,
    X:         () => <svg data-testid="icon-x" />,
  };
});

import { FloatingActions } from '../FloatingActions';

/** Props mínimas obrigatórias */
const baseProps = {
  confirmingDelete: false,
  onCopy: vi.fn(),
  copied: false,
  onConfirmDelete: vi.fn(),
  onCancelDelete: vi.fn(),
};

describe('FloatingActions — renderização', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Copy button ──

  it('deve renderizar botão de copiar com ícone Copy quando não copiado', () => {
    render(<FloatingActions {...baseProps} />);
    expect(screen.getByTitle('Copiar mensagem')).toBeInTheDocument();
    expect(screen.getByTestId('icon-copy')).toBeInTheDocument();
  });

  it('deve renderizar ícone Check quando copied=true', () => {
    render(<FloatingActions {...baseProps} copied={true} />);
    expect(screen.getByTitle('Copiado!')).toBeInTheDocument();
    expect(screen.getByTestId('icon-check')).toBeInTheDocument();
    expect(screen.queryByTestId('icon-copy')).not.toBeInTheDocument();
  });

  it('deve chamar onCopy ao clicar no botão copiar', () => {
    const onCopy = vi.fn();
    render(<FloatingActions {...baseProps} onCopy={onCopy} />);
    fireEvent.click(screen.getByTitle('Copiar mensagem'));
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  // ── Reply button (opcional) ──

  it('NÃO deve renderizar botão reply quando onReply não fornecido', () => {
    render(<FloatingActions {...baseProps} />);
    expect(screen.queryByTitle('Responder')).not.toBeInTheDocument();
  });

  it('deve renderizar botão reply quando onReply fornecido', () => {
    render(<FloatingActions {...baseProps} onReply={vi.fn()} />);
    expect(screen.getByTitle('Responder')).toBeInTheDocument();
    expect(screen.getByTestId('icon-reply')).toBeInTheDocument();
  });

  it('deve chamar onReply ao clicar', () => {
    const onReply = vi.fn();
    render(<FloatingActions {...baseProps} onReply={onReply} />);
    fireEvent.click(screen.getByTitle('Responder'));
    expect(onReply).toHaveBeenCalledTimes(1);
  });

  // ── Regenerate button (opcional) ──

  it('NÃO deve renderizar botão regenerate quando onRegenerate não fornecido', () => {
    render(<FloatingActions {...baseProps} />);
    expect(screen.queryByTitle('Regenerar resposta')).not.toBeInTheDocument();
  });

  it('deve renderizar botão regenerate quando onRegenerate fornecido', () => {
    render(<FloatingActions {...baseProps} onRegenerate={vi.fn()} />);
    expect(screen.getByTitle('Regenerar resposta')).toBeInTheDocument();
    expect(screen.getByTestId('icon-refresh-cw')).toBeInTheDocument();
  });

  it('deve chamar onRegenerate ao clicar', () => {
    const onRegenerate = vi.fn();
    render(<FloatingActions {...baseProps} onRegenerate={onRegenerate} />);
    fireEvent.click(screen.getByTitle('Regenerar resposta'));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  // ── Delete button (opcional) ──

  it('NÃO deve renderizar botão delete quando onDelete não fornecido', () => {
    render(<FloatingActions {...baseProps} />);
    expect(screen.queryByTitle('Deletar mensagem')).not.toBeInTheDocument();
  });

  it('deve renderizar botão delete quando onDelete fornecido', () => {
    render(<FloatingActions {...baseProps} onDelete={vi.fn()} />);
    expect(screen.getByTitle('Deletar mensagem')).toBeInTheDocument();
    expect(screen.getByTestId('icon-trash2')).toBeInTheDocument();
  });

  it('deve chamar onDelete ao clicar', () => {
    const onDelete = vi.fn();
    render(<FloatingActions {...baseProps} onDelete={onDelete} />);
    fireEvent.click(screen.getByTitle('Deletar mensagem'));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  // ── Confirming delete state ──

  it('deve esconder botão delete e mostrar "Deletar?" quando confirmingDelete=true', () => {
    render(
      <FloatingActions
        {...baseProps}
        confirmingDelete={true}
        onDelete={vi.fn()}
      />,
    );
    // Botão delete some
    expect(screen.queryByTitle('Deletar mensagem')).not.toBeInTheDocument();
    // Texto de confirmação aparece
    expect(screen.getByText('Deletar?')).toBeInTheDocument();
    // Botões confirm e cancel aparecem
    expect(screen.getByTitle('Confirmar')).toBeInTheDocument();
    expect(screen.getByTitle('Cancelar')).toBeInTheDocument();
  });

  it('deve chamar onConfirmDelete ao clicar em Confirmar', () => {
    const onConfirmDelete = vi.fn();
    render(
      <FloatingActions
        {...baseProps}
        confirmingDelete={true}
        onConfirmDelete={onConfirmDelete}
      />,
    );
    fireEvent.click(screen.getByTitle('Confirmar'));
    expect(onConfirmDelete).toHaveBeenCalledTimes(1);
  });

  it('deve chamar onCancelDelete ao clicar em Cancelar', () => {
    const onCancelDelete = vi.fn();
    render(
      <FloatingActions
        {...baseProps}
        confirmingDelete={true}
        onCancelDelete={onCancelDelete}
      />,
    );
    fireEvent.click(screen.getByTitle('Cancelar'));
    expect(onCancelDelete).toHaveBeenCalledTimes(1);
  });

  // ── Visibilidade CSS ──

  it('deve ter opacity-0 quando confirmingDelete=false (visível só no hover)', () => {
    const { container } = render(<FloatingActions {...baseProps} />);
    const wrapper = container.firstElementChild;
    expect(wrapper?.className).toContain('opacity-0');
    expect(wrapper?.className).toContain('group-hover/bubble:opacity-100');
  });

  it('deve ter opacity-100 quando confirmingDelete=true (sempre visível)', () => {
    const { container } = render(
      <FloatingActions {...baseProps} confirmingDelete={true} />,
    );
    const wrapper = container.firstElementChild;
    expect(wrapper?.className).toContain('opacity-100');
    expect(wrapper?.className).not.toContain('opacity-0');
  });

  // ── Classe CSS semântica (usada pelo globals.css pra reset de cor em light mode) ──

  it('deve ter classe floating-actions no wrapper', () => {
    const { container } = render(<FloatingActions {...baseProps} />);
    const wrapper = container.firstElementChild;
    expect(wrapper?.className).toContain('floating-actions');
  });

  // ── Todos os botões presentes (assistant completo) ──

  it('deve renderizar todos os botões quando todas as props fornecidas', () => {
    render(
      <FloatingActions
        {...baseProps}
        onReply={vi.fn()}
        onRegenerate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByTitle('Copiar mensagem')).toBeInTheDocument();
    expect(screen.getByTitle('Responder')).toBeInTheDocument();
    expect(screen.getByTitle('Regenerar resposta')).toBeInTheDocument();
    expect(screen.getByTitle('Deletar mensagem')).toBeInTheDocument();
  });

  // ── Mínimo (user bubble — só copy) ──

  it('deve renderizar apenas copy quando nenhum handler opcional fornecido', () => {
    const { container } = render(<FloatingActions {...baseProps} />);
    const buttons = container.querySelectorAll('button');
    // Apenas 1 botão: copy
    expect(buttons.length).toBe(1);
    expect(screen.getByTitle('Copiar mensagem')).toBeInTheDocument();
  });

  // ── Fork button (optional) ──

  it('NÃO deve renderizar botão fork quando onFork não fornecido', () => {
    render(<FloatingActions {...baseProps} />);
    expect(screen.queryByTitle('Derivar conversa a partir daqui')).not.toBeInTheDocument();
  });

  it('deve renderizar botão fork quando onFork fornecido', () => {
    render(<FloatingActions {...baseProps} onFork={vi.fn()} />);
    expect(screen.getByTitle('Derivar conversa a partir daqui')).toBeInTheDocument();
    expect(screen.getByTestId('icon-split')).toBeInTheDocument();
  });

  it('deve chamar onFork ao clicar', () => {
    const onFork = vi.fn();
    render(<FloatingActions {...baseProps} onFork={onFork} />);
    fireEvent.click(screen.getByTestId('msg-fork-btn'));
    expect(onFork).toHaveBeenCalledTimes(1);
  });

  it('deve renderizar fork e regenerate juntos quando ambos fornecidos', () => {
    render(
      <FloatingActions
        {...baseProps}
        onFork={vi.fn()}
        onRegenerate={vi.fn()}
      />,
    );
    expect(screen.getByTitle('Derivar conversa a partir daqui')).toBeInTheDocument();
    expect(screen.getByTitle('Regenerar resposta')).toBeInTheDocument();
    expect(screen.getByTestId('icon-split')).toBeInTheDocument();
    expect(screen.getByTestId('icon-refresh-cw')).toBeInTheDocument();
  });
});
