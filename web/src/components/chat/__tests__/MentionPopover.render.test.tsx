/**
 * Testes de renderização do MentionPopover — popover de autocomplete para @mentions.
 *
 * Cenários cobertos:
 * - Modo top-level: header com instruções de teclado
 * - Modo drill-down (serverContext): breadcrumb "MCP > server > Escolha uma ferramenta"
 * - Estado vazio sem loading: "Nenhum resultado encontrado" / "Nenhuma ferramenta encontrada"
 * - Estado vazio com loading: "Buscando..." / "Buscando ferramentas..."
 * - Loading spinner visível quando loading=true
 * - Renderização de itens de cada tipo (agent, tool, tool-item)
 * - Item selecionado tem data-selected=true
 * - onSelect chamado ao clicar em item (mouseDown)
 * - onHover chamado ao hover em item (mouseEnter)
 * - Ícone ChevronRight exibido apenas em itens tipo "tool" (servidor)
 * - Descrição exibida quando presente, omitida quando ausente
 * - Edge case: lista grande, múltiplos tipos misturados
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// lucide-react — stubs com data-testid
import { MentionPopover, type MentionItem } from '../MentionPopover';

// ─── Helpers ──────────────────────────────────────────────────────

const agentItem: MentionItem = {
  type: 'agent',
  id: 'agent:wolf-123',
  label: 'Wolf',
  description: 'Assistente principal',
  insertValue: '@Wolf',
};

const toolItem: MentionItem = {
  type: 'tool',
  id: 'tool:orchestrator',
  label: 'orchestrator',
  description: 'http://localhost:4080',
  insertValue: '@orchestrator',
};

const toolItemTool: MentionItem = {
  type: 'tool-item',
  id: 'tool-item:orchestrator/create_goal',
  label: 'create_goal',
  description: 'Creates a new goal',
  insertValue: '@orchestrator/create_goal',
};

const agentNoDesc: MentionItem = {
  type: 'agent',
  id: 'agent:silent-456',
  label: 'Silent',
  insertValue: '@Silent',
  // sem description
};

const baseProps = {
  items: [] as MentionItem[],
  selectedIndex: 0,
  loading: false,
  onSelect: vi.fn(),
  onHover: vi.fn(),
};

describe('MentionPopover — renderização', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Header: modo top-level ──

  it('deve exibir header com instruções de teclado no modo top-level', () => {
    render(<MentionPopover {...baseProps} />);
    expect(screen.getByText(/Agentes —/)).toBeInTheDocument();
    expect(screen.getByText('↑↓')).toBeInTheDocument();
    expect(screen.getByText('Enter')).toBeInTheDocument();
    expect(screen.getByText('Esc')).toBeInTheDocument();
  });

  it('NÃO deve exibir breadcrumb no modo top-level', () => {
    render(<MentionPopover {...baseProps} />);
    expect(screen.queryByText('MCP')).not.toBeInTheDocument();
    expect(screen.queryByText('Escolha uma ferramenta')).not.toBeInTheDocument();
  });

  // ── Header: modo drill-down ──

  it('deve exibir breadcrumb no modo drill-down', () => {
    render(<MentionPopover {...baseProps} serverContext="my-server" />);
    expect(screen.getByText('MCP')).toBeInTheDocument();
    expect(screen.getByText('my-server')).toBeInTheDocument();
    expect(screen.getByText('Escolha uma ferramenta')).toBeInTheDocument();
  });

  it('deve exibir "Esc fechar" no header em modo drill-down', () => {
    render(<MentionPopover {...baseProps} serverContext="test-srv" />);
    expect(screen.getByText('Esc fechar')).toBeInTheDocument();
  });

  it('NÃO deve exibir instruções de teclado completas no modo drill-down', () => {
    render(<MentionPopover {...baseProps} serverContext="test-srv" />);
    expect(screen.queryByText(/Agentes/)).not.toBeInTheDocument();
  });

  // ── Loading spinner ──

  it('deve exibir spinner quando loading=true', () => {
    render(<MentionPopover {...baseProps} loading={true} />);
    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
  });

  it('NÃO deve exibir spinner quando loading=false', () => {
    render(<MentionPopover {...baseProps} loading={false} />);
    expect(screen.queryByTestId('icon-loader2')).not.toBeInTheDocument();
  });

  // ── Estado vazio sem loading (top-level) ──

  it('deve exibir "Nenhum agente encontrado" quando sem itens e sem loading (top-level)', () => {
    render(<MentionPopover {...baseProps} items={[]} loading={false} />);
    expect(screen.getByText('Nenhum agente encontrado')).toBeInTheDocument();
  });

  it('deve exibir hint "Crie agentes em Configurações → Agentes" no empty state top-level', () => {
    render(<MentionPopover {...baseProps} items={[]} loading={false} />);
    expect(screen.getByText(/Crie agentes em Configurações/)).toBeInTheDocument();
  });

  it('NÃO deve exibir hint de agentes no empty state drill-down', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[]}
        loading={false}
        serverContext="srv"
      />,
    );
    expect(screen.queryByText(/Crie agentes em Configurações/)).not.toBeInTheDocument();
  });

  // ── Estado vazio sem loading (drill-down) ──

  it('deve exibir "Nenhuma ferramenta encontrada" quando sem itens e sem loading (drill-down)', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[]}
        loading={false}
        serverContext="srv"
      />,
    );
    expect(screen.getByText('Nenhuma ferramenta encontrada')).toBeInTheDocument();
  });

  // ── Estado vazio com loading (top-level) ──

  it('deve exibir "Buscando..." quando sem itens e loading (top-level)', () => {
    render(<MentionPopover {...baseProps} items={[]} loading={true} />);
    expect(screen.getByText('Buscando...')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum resultado encontrado')).not.toBeInTheDocument();
  });

  // ── Estado vazio com loading (drill-down) ──

  it('deve exibir "Buscando ferramentas..." quando sem itens e loading (drill-down)', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[]}
        loading={true}
        serverContext="srv"
      />,
    );
    expect(screen.getByText('Buscando ferramentas...')).toBeInTheDocument();
  });

  // ── Renderização de itens ──

  it('deve renderizar item tipo "tool" com ícone Plug e label de tipo', () => {
    render(<MentionPopover {...baseProps} items={[toolItem]} />);
    expect(screen.getByText('orchestrator')).toBeInTheDocument();
    expect(screen.getByText('Servidor MCP')).toBeInTheDocument();
    expect(screen.getByTestId('icon-plug')).toBeInTheDocument();
  });

  it('deve renderizar item tipo "tool-item" com ícone Wrench', () => {
    render(<MentionPopover {...baseProps} items={[toolItemTool]} />);
    expect(screen.getByText('create_goal')).toBeInTheDocument();
    expect(screen.getByText('Ferramenta')).toBeInTheDocument();
    expect(screen.getByTestId('icon-wrench')).toBeInTheDocument();
  });

  it('deve renderizar item tipo "agent" com ícone Bot', () => {
    render(<MentionPopover {...baseProps} items={[agentItem]} />);
    expect(screen.getByText('Wolf')).toBeInTheDocument();
    expect(screen.getByText('Agente')).toBeInTheDocument();
    expect(screen.getByTestId('icon-bot')).toBeInTheDocument();
  });

  // ── Descrição ──

  it('deve exibir descrição quando item tem description', () => {
    render(<MentionPopover {...baseProps} items={[toolItem]} />);
    expect(screen.getByText('http://localhost:4080')).toBeInTheDocument();
  });

  it('NÃO deve exibir descrição quando item não tem description', () => {
    render(<MentionPopover {...baseProps} items={[agentNoDesc]} />);
    // agentNoDesc não tem description
    const buttons = screen.getAllByRole('option');
    expect(buttons.length).toBe(1);
    // Verifica que não há parágrafo de descrição extra
    expect(screen.queryByText('undefined')).not.toBeInTheDocument();
  });

  // ── ChevronRight (drill-down indicator) ──

  it('deve exibir ChevronRight apenas para items tipo "tool"', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, toolItemTool, agentItem]}
      />,
    );
    const chevrons = screen.getAllByTestId('icon-chevron-right');
    // Apenas o do item tool (na lista)
    expect(chevrons.length).toBe(1);
  });

  it('NÃO deve exibir ChevronRight para items tipo "agent"', () => {
    render(<MentionPopover {...baseProps} items={[agentItem]} />);
    expect(screen.queryByTestId('icon-chevron-right')).not.toBeInTheDocument();
  });

  // ── Seleção (data-selected) ──

  it('deve marcar item selecionado com data-selected=true', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, agentItem]}
        selectedIndex={1}
      />,
    );
    const buttons = screen.getAllByRole('option');
    expect(buttons[0].getAttribute('data-selected')).toBe('false');
    expect(buttons[1].getAttribute('data-selected')).toBe('true');
  });

  it('deve marcar primeiro item como selecionado quando selectedIndex=0', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, agentItem]}
        selectedIndex={0}
      />,
    );
    const buttons = screen.getAllByRole('option');
    expect(buttons[0].getAttribute('data-selected')).toBe('true');
    expect(buttons[1].getAttribute('data-selected')).toBe('false');
  });

  // ── Callbacks ──

  it('deve chamar onSelect com item ao mouseDown', () => {
    const onSelect = vi.fn();
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, agentItem]}
        onSelect={onSelect}
      />,
    );
    fireEvent.mouseDown(screen.getAllByRole('option')[0]);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(toolItem);
  });

  it('deve chamar onSelect com item correto ao clicar no segundo item', () => {
    const onSelect = vi.fn();
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, agentItem]}
        onSelect={onSelect}
      />,
    );
    fireEvent.mouseDown(screen.getAllByRole('option')[1]);
    expect(onSelect).toHaveBeenCalledWith(agentItem);
  });

  it('deve chamar onHover com índice ao mouseEnter', () => {
    const onHover = vi.fn();
    render(
      <MentionPopover
        {...baseProps}
        items={[toolItem, agentItem]}
        onHover={onHover}
      />,
    );
    fireEvent.mouseEnter(screen.getAllByRole('option')[1]);
    expect(onHover).toHaveBeenCalledTimes(1);
    expect(onHover).toHaveBeenCalledWith(1);
  });

  it('deve prevenir default no mouseDown (evitar blur do textarea)', () => {
    render(<MentionPopover {...baseProps} items={[toolItem]} />);
    const button = screen.getByRole('option');
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
    button.dispatchEvent(event);
    expect(preventDefaultSpy).toHaveBeenCalled();
  });

  // ── Lista com múltiplos tipos ──

  it('deve renderizar lista mista com todos os tipos', () => {
    const items = [agentItem, toolItem, toolItemTool];
    render(<MentionPopover {...baseProps} items={items} />);
    const buttons = screen.getAllByRole('option');
    expect(buttons.length).toBe(3);
    expect(screen.getByText('Wolf')).toBeInTheDocument();
    expect(screen.getByText('orchestrator')).toBeInTheDocument();
    expect(screen.getByText('create_goal')).toBeInTheDocument();
  });

  // ── data-mention-popover attribute ──

  it('deve ter atributo data-mention-popover no container', () => {
    const { container } = render(<MentionPopover {...baseProps} />);
    const popover = container.querySelector('[data-mention-popover]');
    expect(popover).toBeInTheDocument();
  });

  // ── Drill-down header com ChevronRight icons ──

  it('deve exibir ChevronRight no breadcrumb do header em modo drill-down', () => {
    render(
      <MentionPopover
        {...baseProps}
        items={[]}
        loading={false}
        serverContext="my-server"
      />,
    );
    // No drill-down header há 2 ChevronRight (MCP > server > Escolha...)
    const chevrons = screen.getAllByTestId('icon-chevron-right');
    expect(chevrons.length).toBe(2);
  });

  // ── Estado vazio NÃO aparece quando há itens ──

  it('NÃO deve exibir mensagem vazia quando há itens', () => {
    render(<MentionPopover {...baseProps} items={[toolItem]} loading={false} />);
    expect(screen.queryByText('Nenhum resultado encontrado')).not.toBeInTheDocument();
    expect(screen.queryByText('Buscando...')).not.toBeInTheDocument();
  });

  // ── Loading + itens existentes ──

  it('deve exibir spinner e itens simultaneamente quando loading=true e há itens', () => {
    render(<MentionPopover {...baseProps} items={[toolItem]} loading={true} />);
    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
    expect(screen.getByText('orchestrator')).toBeInTheDocument();
    expect(screen.queryByText('Buscando...')).not.toBeInTheDocument();
  });
});
