/**
 * @vitest-environment happy-dom
 *
 * Testes do ChatHeader — barra de título com logo, status de conexão e ações.
 * Após sidebar redesign: removidos onToggleSidebar e activityCount (toggle migrou pro L1 icon strip).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// --- Mocks ---

const mockState: Record<string, any> = {
  providerReady: true,
  providerError: null,
};

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: any) => selector(mockState),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, variant, className }: any) => (
    <div data-testid="badge" data-variant={variant} className={className}>{children}</div>
  ),
}));


vi.mock('@/components/plugins/PluginButtons', () => ({
  PluginButtons: () => <div data-testid="plugin-buttons" />,
}));

import { ChatHeader } from '../ChatHeader';

const defaultProps = {
 
  onToggleSearch: vi.fn(),
};

afterEach(cleanup);

describe('ChatHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.providerReady = true;
    mockState.providerError = null;
  });

  it('deve renderizar sem crash', () => {
    const { container } = render(<ChatHeader {...defaultProps} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('deve chamar onToggleSearch ao clicar no botão buscar', () => {
    const onToggleSearch = vi.fn();
    render(<ChatHeader {...defaultProps} onToggleSearch={onToggleSearch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(onToggleSearch).toHaveBeenCalledOnce();
  });

  it('deve mostrar "Offline" quando providerError não é "Aguardando/Conectando"', () => {
    mockState.providerReady = false;
    mockState.providerError = 'Servidor não encontrado';
    render(<ChatHeader {...defaultProps} />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByTestId('icon-wifi-off')).toBeInTheDocument();
  });

  it('deve mostrar "Conectando..." para erro "Aguardando"', () => {
    mockState.providerReady = false;
    mockState.providerError = 'Aguardando autenticação';
    render(<ChatHeader {...defaultProps} />);
    expect(screen.getByText('Conectando...')).toBeInTheDocument();
  });

  it.skip('isMac=true deve ter pl-[96px], isMac=false deve ter px-4 (removed — web-only)', () => {
    const { container, unmount } = render(<ChatHeader {...defaultProps} />);
    expect(container.firstChild).toHaveClass('pl-[96px]');
    unmount();

    const { container: container2 } = render(<ChatHeader {...defaultProps} />);
    expect(container2.firstChild).toHaveClass('px-4');
  });

  it('não mostra badge quando providerReady=true', () => {
    render(<ChatHeader {...defaultProps} />);
    expect(screen.queryByTestId('badge')).not.toBeInTheDocument();
  });
});
