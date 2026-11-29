/**
 * Testes de renderização do AbortQueueDialog — dialog de cancelamento de fila.
 *
 * AbortQueueDialog é apresentacional com lógica de open/close (click outside, Escape).
 * Cenários cobertos:
 * - Renderiza null quando open=false
 * - Renderiza dialog quando open=true
 * - Exibe contagem da fila (queueCount)
 * - Botão "Pular esta" chama onSkipCurrent + onClose
 * - Botão "Cancelar tudo" chama onAbortAll + onClose
 * - Fecha ao pressionar Escape
 * - Fecha ao clicar fora do dialog
 * - Não fecha ao clicar dentro do dialog
 * - Edge cases: queueCount=0, queueCount grande
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

// lucide-react — stubs com data-testid
import { AbortQueueDialog } from '../AbortQueueDialog';

/** Props base com mocks */
const createBaseProps = () => ({
  open: true,
  queueCount: 3,
  onSkipCurrent: vi.fn(),
  onAbortAll: vi.fn(),
  onClose: vi.fn(),
});

describe('AbortQueueDialog — renderização', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  // ── Visibilidade ──

  it('deve retornar null quando open=false', () => {
    const props = createBaseProps();
    const { container } = render(<AbortQueueDialog {...props} open={false} />);
    expect(container.innerHTML).toBe('');
  });

  it('deve renderizar dialog quando open=true', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    expect(
      screen.getByLabelText('3 mensagens na fila — opções de cancelamento'),
    ).toBeInTheDocument();
  });

  // ── Contagem da fila ──

  it('deve exibir queueCount no header', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} queueCount={5} />);
    expect(screen.getByText('5 na fila')).toBeInTheDocument();
  });

  it('deve exibir queueCount=0', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} queueCount={0} />);
    expect(screen.getByText('0 na fila')).toBeInTheDocument();
  });

  it('deve exibir queueCount grande', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} queueCount={999} />);
    expect(screen.getByText('999 na fila')).toBeInTheDocument();
  });

  // ── Ícones ──

  it('deve renderizar ícone SkipForward no botão "Pular esta"', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    expect(screen.getByTestId('icon-skip-forward')).toBeInTheDocument();
  });

  it('deve renderizar ícone XCircle no botão "Cancelar tudo"', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    expect(screen.getByTestId('icon-x-circle')).toBeInTheDocument();
  });

  // ── Botão "Pular esta" ──

  it('deve exibir botão "Pular esta" com descrição', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    expect(screen.getByText('Pular esta')).toBeInTheDocument();
    expect(screen.getByText('Cancela a atual, continua a fila')).toBeInTheDocument();
  });

  it('deve chamar onSkipCurrent e onClose ao clicar em "Pular esta"', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    fireEvent.click(screen.getByText('Pular esta'));
    expect(props.onSkipCurrent).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // ── Botão "Cancelar tudo" ──

  it('deve exibir botão "Cancelar tudo" com descrição', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    expect(screen.getByText('Cancelar tudo')).toBeInTheDocument();
    expect(screen.getByText('Para tudo e limpa a fila')).toBeInTheDocument();
  });

  it('deve chamar onAbortAll e onClose ao clicar em "Cancelar tudo"', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);
    fireEvent.click(screen.getByText('Cancelar tudo'));
    expect(props.onAbortAll).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // ── Fechar com Escape ──

  it('deve chamar onClose ao pressionar Escape (após delay)', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);

    // Avança o timer de 50ms que registra os event listeners
    act(() => {
      vi.advanceTimersByTime(60);
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('NÃO deve chamar onClose ao pressionar Escape antes do delay', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);

    // Não avança o timer — listeners ainda não registrados
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // ── Fechar ao clicar fora ──

  it('deve chamar onClose ao clicar fora do dialog (após delay)', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);

    act(() => {
      vi.advanceTimersByTime(60);
    });

    fireEvent.mouseDown(document);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('NÃO deve chamar onClose ao clicar dentro do dialog', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} />);

    act(() => {
      vi.advanceTimersByTime(60);
    });

    const dialog = screen.getByLabelText('3 mensagens na fila — opções de cancelamento');
    fireEvent.mouseDown(dialog);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // ── Cleanup de event listeners ──

  it('deve remover event listeners ao fechar (open → false)', () => {
    const props = createBaseProps();
    const { rerender } = render(<AbortQueueDialog {...props} />);

    act(() => {
      vi.advanceTimersByTime(60);
    });

    // Fecha o dialog
    rerender(<AbortQueueDialog {...props} open={false} />);

    // Agora Escape não deve chamar onClose
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // ── Estrutura DOM ──

  it('deve ter 2 botões no dialog', () => {
    const props = createBaseProps();
    const { container } = render(<AbortQueueDialog {...props} />);
    const buttons = container.querySelectorAll('button');
    expect(buttons.length).toBe(2);
  });

  // ── aria-label dinâmico ──

  it('deve usar queueCount no aria-label', () => {
    const props = createBaseProps();
    render(<AbortQueueDialog {...props} queueCount={7} />);
    expect(
      screen.getByLabelText('7 mensagens na fila — opções de cancelamento'),
    ).toBeInTheDocument();
  });

  // ── Transição open=false → open=true ──

  it('deve renderizar ao mudar open de false para true', () => {
    const props = createBaseProps();
    const { rerender } = render(<AbortQueueDialog {...props} open={false} />);
    expect(screen.queryByText('Pular esta')).not.toBeInTheDocument();

    rerender(<AbortQueueDialog {...props} open={true} />);
    expect(screen.getByText('Pular esta')).toBeInTheDocument();
  });
});
