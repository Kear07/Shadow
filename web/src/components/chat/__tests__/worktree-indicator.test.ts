/**
 * Testes para a lógica de renderização do indicador de worktree no DirectorySelector e ContextBar.
 *
 * Como o ambiente é node (sem jsdom), validamos a lógica condicional
 * via análise do código-fonte — verificando que os componentes de ícone e labels
 * corretos são usados com base no estado isWorktree.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

// ─── DirectorySelector ──────────────────────────────────────────────────────

const DIRECTORY_SELECTOR_PATH = path.resolve(__dirname, '../DirectorySelector.tsx');
const directorySelectorSource = fs.readFileSync(DIRECTORY_SELECTOR_PATH, 'utf-8');

describe('DirectorySelector — indicador de worktree', () => {
  it('importa GitFork e GitBranch de lucide-react', () => {
    expect(directorySelectorSource).toContain('GitFork');
    expect(directorySelectorSource).toContain('GitBranch');
    expect(directorySelectorSource).toMatch(/from\s+["']lucide-react["']/);
  });

  it('lê isWorktree da store de chat', () => {
    expect(directorySelectorSource).toMatch(/useChatStore\(\(s\)\s*=>\s*s\.isWorktree\)/);
  });

  it('renderiza GitFork condicionalmente quando isWorktree é true', () => {
    // Verifica ternário: isWorktree ? <GitFork> : <GitBranch>
    expect(directorySelectorSource).toMatch(/isWorktree\s{0,3}\?\s{0,3}[\s\S]{0,50}<GitFork/);
    expect(directorySelectorSource).toMatch(/<GitBranch/);
  });

  it('passa isWorktree como terceiro argumento para setWorkingDirectory (caminho Electron)', () => {
    // setWorkingDirectory(selected, branch, selectedIsWorktree)
    expect(directorySelectorSource).toMatch(/setWorkingDirectory\(selected,\s*branch,\s*selectedIsWorktree\)/);
  });

  it('chama getGitInfo e desestrutura isWorktree do resultado', () => {
    expect(directorySelectorSource).toMatch(/api\.getGitInfo\(selected\)/);
    expect(directorySelectorSource).toMatch(/selectedIsWorktree\s*=\s*info\.isWorktree/);
  });
});

// ─── ContextBar ─────────────────────────────────────────────────────────────

const CONTEXT_BAR_PATH = path.resolve(__dirname, '../chat-panel/ContextBar.tsx');
const contextBarSource = fs.readFileSync(CONTEXT_BAR_PATH, 'utf-8');

describe('ContextBar — indicador de worktree', () => {
  it('importa GitFork e GitBranch de lucide-react', () => {
    expect(contextBarSource).toContain('GitFork');
    expect(contextBarSource).toContain('GitBranch');
  });

  it('lê isWorktree da store de chat', () => {
    expect(contextBarSource).toMatch(/useChatStore\(\(s\)\s*=>\s*s\.isWorktree\)/);
  });

  it('renderiza ícone GitFork condicionalmente quando isWorktree é true', () => {
    expect(contextBarSource).toMatch(/isWorktree\s{0,3}\?\s{0,3}[\s\S]{0,50}<GitFork/);
  });

  it('renderiza label "worktree" quando isWorktree é true', () => {
    expect(contextBarSource).toContain('>worktree<');
  });

  it('label worktree aparece após a verificação de gitBranch', () => {
    // O texto "worktree" e o condicional isWorktree devem ambos
    // aparecer após a verificação de gitBranch no código-fonte
    const gitBranchIdx = contextBarSource.indexOf('{gitBranch && (');
    const worktreeIdx = contextBarSource.indexOf('>worktree<');
    expect(gitBranchIdx).toBeGreaterThan(-1);
    expect(worktreeIdx).toBeGreaterThan(gitBranchIdx);
  });
});
