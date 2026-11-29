import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, cleanup, within } from '@testing-library/react';
import { PendingCompressionDialog } from '@/components/chat/PendingCompressionDialog';

// happy-dom does not auto-cleanup between tests
afterEach(cleanup);

describe('PendingCompressionDialog', () => {
    function makeProps(overrides: Partial<Parameters<typeof PendingCompressionDialog>[0]> = {}) {
        return {
            open: true as boolean,
            pendingCount: 2,
            onWait: vi.fn(),
            onSendWithout: vi.fn(),
            onClose: vi.fn(),
            ...overrides,
        };
    }

    it('não deve renderizar quando open=false', () => {
        const { container } = render(
            <PendingCompressionDialog {...makeProps({ open: false })} />,
        );
        expect(container.firstChild).toBeNull();
    });

    it('deve renderizar com contagem correta (plural)', () => {
        const { container } = render(
            <PendingCompressionDialog {...makeProps()} />,
        );
        const dialog = within(container);
        expect(dialog.getByText('2 imagens comprimindo')).toBeInTheDocument();
    });

    it('deve renderizar com contagem correta (singular)', () => {
        const { container } = render(
            <PendingCompressionDialog {...makeProps({ pendingCount: 1 })} />,
        );
        const dialog = within(container);
        expect(dialog.getByText('1 imagem comprimindo')).toBeInTheDocument();
    });

    it('deve chamar onWait ao clicar em "Aguardar"', () => {
        const props = makeProps();
        const { container } = render(
            <PendingCompressionDialog {...props} />,
        );
        const dialog = within(container);
        fireEvent.click(dialog.getByText('Aguardar'));
        expect(props.onWait).toHaveBeenCalledTimes(1);
    });

    it('deve chamar onSendWithout e onClose ao clicar em "Enviar sem as imagens"', () => {
        const props = makeProps();
        const { container } = render(
            <PendingCompressionDialog {...props} />,
        );
        const dialog = within(container);
        fireEvent.click(dialog.getByText('Enviar sem as imagens'));
        expect(props.onSendWithout).toHaveBeenCalledTimes(1);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('deve chamar onClose ao clicar em "Cancelar"', () => {
        const props = makeProps();
        const { container } = render(
            <PendingCompressionDialog {...props} />,
        );
        const dialog = within(container);
        fireEvent.click(dialog.getByText('Cancelar'));
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('deve renderizar 3 botões de ação', () => {
        const { container } = render(
            <PendingCompressionDialog {...makeProps()} />,
        );
        const dialog = within(container);
        const buttons = dialog.getAllByRole('button');
        expect(buttons).toHaveLength(3);
    });
});

describe('PendingCompressionDialog — event listeners (Escape e click outside)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        cleanup();
    });

    function makeProps(overrides: Partial<Parameters<typeof PendingCompressionDialog>[0]> = {}) {
        return {
            open: true as boolean,
            pendingCount: 1,
            onWait: vi.fn(),
            onSendWithout: vi.fn(),
            onClose: vi.fn(),
            ...overrides,
        };
    }

    it('deve fechar ao pressionar Escape após debounce', () => {
        const props = makeProps();
        render(<PendingCompressionDialog {...props} />);

        // Advance past the 50ms setTimeout that registers event listeners
        vi.advanceTimersByTime(60);

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('deve fechar ao clicar fora do dialog após debounce', () => {
        const props = makeProps();
        render(
            <div>
                <div data-testid="outside">outside</div>
                <PendingCompressionDialog {...props} />
            </div>,
        );

        // Advance past the 50ms setTimeout
        vi.advanceTimersByTime(60);

        // Click outside the dialog
        fireEvent.mouseDown(document.body);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('não deve registrar listeners antes do debounce de 50ms', () => {
        const props = makeProps();
        render(<PendingCompressionDialog {...props} />);

        // Don't advance timers — listeners not yet registered
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(props.onClose).not.toHaveBeenCalled();
    });

    it('deve limpar listeners ao fechar (open=false)', () => {
        const props = makeProps();
        const { rerender } = render(<PendingCompressionDialog {...props} />);

        vi.advanceTimersByTime(60);

        // Close the dialog
        rerender(<PendingCompressionDialog {...makeProps({ open: false, onClose: props.onClose })} />);

        // Escape should no longer trigger onClose
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(props.onClose).not.toHaveBeenCalled();
    });
});
