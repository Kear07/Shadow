/**
 * SettingsRow — testes de renderização e interação.
 *
 * Cenários cobertos:
 * - Modo toggle: label + checked + onChange
 * - Modo com ícone: icon + toggle + click na row
 * - Modo com children (sem toggle)
 * - Description opcional
 * - Disabled toggle
 * - Keyboard interaction (Enter, Space)
 * - Aria attributes (role, aria-checked, aria-label)
 * - className customizada
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

import { SettingsRow } from '../components/SettingsRow';

const MockIcon = ({ className }: { className?: string }) => (
  <svg data-testid="mock-icon" className={className} />
);

describe('SettingsRow — modo toggle básico', () => {
  it('deve renderizar label', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Ativar feature" checked={false} onChange={onChange} />);

    expect(screen.getByText('Ativar feature')).toBeInTheDocument();
  });

  it('deve renderizar toggle com checked=true', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Feature ativa" checked={true} onChange={onChange} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeChecked();
  });

  it('deve renderizar toggle com checked=false', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Feature inativa" checked={false} onChange={onChange} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeChecked();
  });

  it('deve chamar onChange ao clicar no toggle', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Toggle test" checked={false} onChange={onChange} />);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('deve chamar onChange com false quando checked=true', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Toggle test" checked={true} onChange={onChange} />);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('SettingsRow — description', () => {
  it('deve renderizar description quando fornecida', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Com descrição"
        description="Texto auxiliar"
        checked={false}
        onChange={onChange}
      />,
    );

    expect(screen.getByText('Texto auxiliar')).toBeInTheDocument();
  });

  it('não deve renderizar description quando não fornecida', () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Sem descrição" checked={false} onChange={onChange} />);

    const label = screen.getByText('Sem descrição');
    expect(label.parentElement?.querySelectorAll('.text-muted-foreground')).toHaveLength(0);
  });
});

describe('SettingsRow — modo com ícone (interativo)', () => {
  it('deve renderizar ícone', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Com ícone"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );

    expect(screen.getByTestId('mock-icon')).toBeInTheDocument();
  });

  it('deve ter role="switch" e aria-checked quando tem ícone + toggle', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Switch row"
        icon={MockIcon}
        checked={true}
        onChange={onChange}
      />,
    );

    const row = screen.getByRole('switch');
    expect(row).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-checked', 'true');
    expect(row).toHaveAttribute('aria-label', 'Switch row');
  });

  it('deve chamar onChange ao clicar na row inteira', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Click row"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('deve chamar onChange ao pressionar Enter', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Enter row"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );

    fireEvent.keyDown(screen.getByRole('switch'), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('deve chamar onChange ao pressionar Space', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Space row"
        icon={MockIcon}
        checked={true}
        onChange={onChange}
      />,
    );

    fireEvent.keyDown(screen.getByRole('switch'), { key: ' ' });
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('não deve chamar onChange ao pressionar tecla aleatória', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Other key"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );

    fireEvent.keyDown(screen.getByRole('switch'), { key: 'a' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('deve ter tabIndex=0 para navegação por teclado', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Tabindex row"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('switch')).toHaveAttribute('tabindex', '0');
  });
});

describe('SettingsRow — modo sem toggle (children)', () => {
  it('deve renderizar children quando não tem toggle', () => {
    render(
      <SettingsRow label="Com children">
        <select data-testid="custom-select">
          <option>A</option>
          <option>B</option>
        </select>
      </SettingsRow>,
    );

    expect(screen.getByTestId('custom-select')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('não deve ter role="switch" sem ícone', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow label="Sem ícone" checked={false} onChange={onChange} />,
    );

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('não deve renderizar children quando tem toggle', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow label="Toggle + children" checked={false} onChange={onChange}>
        <span data-testid="hidden-child">Não deve aparecer</span>
      </SettingsRow>,
    );

    expect(screen.queryByTestId('hidden-child')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });
});

describe('SettingsRow — disabled', () => {
  it('deve desabilitar toggle quando disabled=true', () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Disabled"
        checked={false}
        onChange={onChange}
        disabled={true}
      />,
    );

    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});

describe('SettingsRow — className customizada', () => {
  it('deve aplicar className na row', () => {
    const onChange = vi.fn();
    const { container } = render(
      <SettingsRow
        label="Custom class"
        checked={false}
        onChange={onChange}
        className="custom-test-class"
      />,
    );

    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toContain('custom-test-class');
  });
});

describe('SettingsRow — sem children e sem toggle', () => {
  it('deve renderizar apenas label sem toggle nem children', () => {
    render(<SettingsRow label="Apenas label" />);

    expect(screen.getByText('Apenas label')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
