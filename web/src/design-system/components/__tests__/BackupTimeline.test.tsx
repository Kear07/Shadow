/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { BackupTimeline, BackupProgressOverlay } from '../BackupTimeline'
import type { BackupEntry } from '../BackupTimeline'

// ── Helpers ──────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<BackupEntry> = {}): BackupEntry {
  return {
    id: 'e1',
    name: 'backup.tar.gz',
    size: 1048576,
    createdAt: '2026-04-06T10:30:00Z',
    day: '2026-04-06',
    ...overrides,
  }
}

function makeEntryWithStats(overrides: Partial<BackupEntry> = {}): BackupEntry {
  return makeEntry({
    stats: { sessions: 5, messages: 100, agents: 3, memories: 12 },
    ...overrides,
  })
}

// ── BackupTimeline ───────────────────────────────────────────────────────

describe('BackupTimeline', () => {
  it('renderiza estado vazio com ícone e mensagem', () => {
    render(
      <BackupTimeline entries={[]} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByText('Nenhum backup encontrado')).toBeInTheDocument()
  })

  it('renderiza skeleton quando isLoading=true', () => {
    const { container } = render(
      <BackupTimeline
        entries={[]}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
        isLoading
      />,
    )
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBe(3)
  })

  it('renderiza entries agrupadas por dia', () => {
    const entries = [
      makeEntry({ id: 'e1', day: '2026-04-06', createdAt: '2026-04-06T10:00:00Z' }),
      makeEntry({ id: 'e2', day: '2026-04-05', createdAt: '2026-04-05T08:00:00Z' }),
    ]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    // Mais recente deve ter badge
    expect(screen.getByText('Mais recente')).toBeInTheDocument()
  })

  it('mostra stats badges quando entry tem stats', () => {
    const entries = [makeEntryWithStats()]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByText('5 sessões')).toBeInTheDocument()
    expect(screen.getByText('3 agentes')).toBeInTheDocument()
    expect(screen.getByText('12 memórias')).toBeInTheDocument()
  })

  it('não mostra stats quando entry não tem stats', () => {
    const entries = [makeEntry()]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.queryByText(/sessões/)).toBeNull()
  })

  it('chama onRestore ao clicar no botão de restaurar', () => {
    const onRestore = vi.fn()
    const entry = makeEntry()
    render(
      <BackupTimeline entries={[entry]} onRestore={onRestore} onDelete={vi.fn()} />,
    )
    // Botão de restaurar é o primeiro botão ghost dentro do entry card
    const buttons = screen.getAllByRole('button')
    fireEvent.click(buttons[0])
    expect(onRestore).toHaveBeenCalledWith(entry)
  })

  it('chama onDelete ao clicar no botão de excluir', () => {
    const onDelete = vi.fn()
    const entry = makeEntry()
    render(
      <BackupTimeline entries={[entry]} onRestore={vi.fn()} onDelete={onDelete} />,
    )
    const buttons = screen.getAllByRole('button')
    fireEvent.click(buttons[1])
    expect(onDelete).toHaveBeenCalledWith(entry)
  })

  it('formata tamanho corretamente (1 MB)', () => {
    const entries = [makeEntry({ size: 1048576 })]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByText('1 MB')).toBeInTheDocument()
  })

  it('formata tamanho 0 B', () => {
    const entries = [makeEntry({ size: 0 })]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByText('0 B')).toBeInTheDocument()
  })

  it('usa day do entry quando presente, fallback pro createdAt', () => {
    const entries = [
      makeEntry({ id: 'a', day: '', createdAt: '2026-04-06T12:00:00Z' }),
    ]
    render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    // Se day está vazio, faz slice de createdAt → 2026-04-06
    expect(screen.getByText('Mais recente')).toBeInTheDocument()
  })

  it('aplica className customizado', () => {
    const { container } = render(
      <BackupTimeline
        entries={[]}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
        className="custom-class"
      />,
    )
    expect(container.firstElementChild?.classList.contains('custom-class')).toBe(true)
  })

  it('aplica className no skeleton loading', () => {
    const { container } = render(
      <BackupTimeline
        entries={[]}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
        isLoading
        className="loading-class"
      />,
    )
    expect(container.firstElementChild?.classList.contains('loading-class')).toBe(true)
  })

  it('renderiza múltiplos dias com connector line entre eles', () => {
    const entries = [
      makeEntry({ id: 'e1', day: '2026-04-06' }),
      makeEntry({ id: 'e2', day: '2026-04-05' }),
      makeEntry({ id: 'e3', day: '2026-04-04' }),
    ]
    const { container } = render(
      <BackupTimeline entries={entries} onRestore={vi.fn()} onDelete={vi.fn()} />,
    )
    // Deve ter connectors entre dias (w-px divs)
    const connectors = container.querySelectorAll('.w-px')
    expect(connectors.length).toBe(2) // entre dia 1-2 e 2-3, não após o último
  })
})

// ── BackupProgressOverlay ────────────────────────────────────────────────

describe('BackupProgressOverlay', () => {
  it('renderiza fase de upload com barra de progresso', () => {
    const { container } = render(
      <BackupProgressOverlay
        phase="uploading"
        progress={0.5}
        message="Enviando dados..."
      />,
    )
    expect(screen.getByText('Enviando para o Drive')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText('Enviando dados...')).toBeInTheDocument()
    // Barra de progresso deve existir
    const progressBar = container.querySelector('[style*="width: 50%"]')
    expect(progressBar).toBeTruthy()
  })

  it('renderiza fase done sem barra de progresso e com ícone de sucesso', () => {
    const { container } = render(
      <BackupProgressOverlay
        phase="done"
        progress={1}
        message="Backup concluído"
      />,
    )
    expect(screen.getByText('Concluído')).toBeInTheDocument()
    expect(screen.getByText('Backup concluído')).toBeInTheDocument()
    // Sem porcentagem na fase done
    expect(screen.queryByText('100%')).toBeNull()
    // Sem barra de progresso
    const bar = container.querySelector('.bg-primary')
    expect(bar).toBeNull()
  })

  it('renderiza fase error com estilo destructive', () => {
    const { container } = render(
      <BackupProgressOverlay
        phase="error"
        progress={0}
        message="Falha no upload"
      />,
    )
    expect(screen.getByText('Erro')).toBeInTheDocument()
    expect(screen.getByText('Falha no upload')).toBeInTheDocument()
    // Sem porcentagem
    expect(screen.queryByText('0%')).toBeNull()
    // Container com estilo destructive
    expect(container.firstElementChild?.classList.contains('border-destructive/30')).toBe(true)
  })

  it('usa phase label do mapa ou fallback pro nome da fase', () => {
    render(
      <BackupProgressOverlay
        phase="unknown_phase"
        progress={0.2}
        message="teste"
      />,
    )
    // Phase desconhecida faz fallback pro nome cru
    expect(screen.getByText('unknown_phase')).toBeInTheDocument()
  })

  it('aplica className customizado', () => {
    const { container } = render(
      <BackupProgressOverlay
        phase="exporting"
        progress={0.1}
        message="msg"
        className="my-class"
      />,
    )
    expect(container.firstElementChild?.classList.contains('my-class')).toBe(true)
  })

  it('renderiza fase exporting corretamente', () => {
    render(
      <BackupProgressOverlay
        phase="exporting"
        progress={0.25}
        message="Exportando banco de dados..."
      />,
    )
    expect(screen.getByText('Exportando dados')).toBeInTheDocument()
    expect(screen.getByText('25%')).toBeInTheDocument()
  })

  it('renderiza fase restoring corretamente', () => {
    render(
      <BackupProgressOverlay
        phase="restoring"
        progress={0.7}
        message="Restaurando sessões..."
      />,
    )
    expect(screen.getByText('Restaurando')).toBeInTheDocument()
    expect(screen.getByText('70%')).toBeInTheDocument()
  })
})
