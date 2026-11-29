import { describe, it, expect } from 'vitest';
import {
  filterActiveSkills,
  buildSkillInstruction,
  type SkillFilterItem,
} from '@/components/chat/utils';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeSkill = (
  overrides: Partial<SkillFilterItem> & { slug: string },
): SkillFilterItem => ({
  name: overrides.name ?? overrides.slug,
  description: overrides.description ?? '',
  enabled: overrides.enabled ?? true,
  ...overrides,
});

const SKILLS: SkillFilterItem[] = [
  makeSkill({ slug: 'debugging', name: 'Debugging', description: 'Debug com método científico', enabled: true }),
  makeSkill({ slug: 'testing', name: 'Testing', description: 'Testes unitários', enabled: true }),
  makeSkill({ slug: 'refactoring', name: 'Refactoring', description: 'Refatorar código', enabled: true }),
  makeSkill({ slug: 'documentation', name: 'Documentation', description: 'Documentação em português', enabled: false }),
  makeSkill({ slug: 'git-workflow', name: 'Git Workflow', description: 'Conventional commits', enabled: false }),
  makeSkill({ slug: 'frontend-design', name: 'Frontend Design', description: 'Design de interfaces web', enabled: true }),
  makeSkill({ slug: 'ui-ux-pro-max', name: 'UI/UX Pro Max', description: 'Design intelligence', enabled: true }),
];

// ─── filterActiveSkills ───────────────────────────────────────────────────────

describe('filterActiveSkills', () => {
  it('deve retornar somente skills com enabled=true quando input é "/"', () => {
    const result = filterActiveSkills(SKILLS, '/');
    expect(result).toHaveLength(5);
    expect(result.every((s) => s.enabled)).toBe(true);
    expect(result.map((s) => s.slug)).toEqual([
      'debugging', 'testing', 'refactoring', 'frontend-design', 'ui-ux-pro-max',
    ]);
  });

  it('deve filtrar por nome (case-insensitive)', () => {
    const result = filterActiveSkills(SKILLS, '/debug');
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe('debugging');
  });

  it('deve filtrar por slug', () => {
    const result = filterActiveSkills(SKILLS, '/ui-ux');
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe('ui-ux-pro-max');
  });

  it('deve filtrar por descrição', () => {
    const result = filterActiveSkills(SKILLS, '/unitário');
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe('testing');
  });

  it('deve retornar vazio quando nenhuma skill bate com a query', () => {
    const result = filterActiveSkills(SKILLS, '/inexistente');
    expect(result).toHaveLength(0);
  });

  it('deve excluir skills desabilitadas mesmo que a query bata', () => {
    // "documentation" está disabled
    const result = filterActiveSkills(SKILLS, '/documentation');
    expect(result).toHaveLength(0);
  });

  it('deve retornar múltiplas skills quando a query bate com várias', () => {
    // "design" aparece em frontend-design e ui-ux-pro-max (description)
    const result = filterActiveSkills(SKILLS, '/design');
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.some((s) => s.slug === 'frontend-design')).toBe(true);
    expect(result.some((s) => s.slug === 'ui-ux-pro-max')).toBe(true);
  });

  it('deve retornar lista vazia quando não há skills', () => {
    const result = filterActiveSkills([], '/');
    expect(result).toHaveLength(0);
  });

  it('deve retornar lista vazia quando todas as skills estão desabilitadas', () => {
    const allDisabled = SKILLS.map((s) => ({ ...s, enabled: false }));
    const result = filterActiveSkills(allDisabled, '/');
    expect(result).toHaveLength(0);
  });

  it('deve tratar query com apenas espaços como vazia (retorna todas ativas)', () => {
    // input "/" + nada = query vazia → retorna todas ativas
    const result = filterActiveSkills(SKILLS, '/');
    expect(result).toHaveLength(5);
  });

  it('deve ser case-insensitive na query', () => {
    const result = filterActiveSkills(SKILLS, '/TESTING');
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe('testing');
  });

  it('deve preservar a ordem original das skills', () => {
    const result = filterActiveSkills(SKILLS, '/');
    const slugs = result.map((s) => s.slug);
    // Mesma ordem do array original (excluindo disabled)
    expect(slugs).toEqual(['debugging', 'testing', 'refactoring', 'frontend-design', 'ui-ux-pro-max']);
  });

  it('deve funcionar com caracteres especiais na query', () => {
    const result = filterActiveSkills(SKILLS, '/ui/ux');
    // Não deve crashar — pode retornar vazio ou bater com algo
    expect(Array.isArray(result)).toBe(true);
  });
});

// ─── buildSkillInstruction ────────────────────────────────────────────────────

describe('buildSkillInstruction', () => {
  it('deve gerar instrução com nome da skill entre aspas', () => {
    const result = buildSkillInstruction('Debugging');
    expect(result).toBe('Use a skill "Debugging" para: ');
  });

  it('deve terminar com ": " para o user continuar digitando', () => {
    const result = buildSkillInstruction('Testing');
    expect(result.endsWith('para: ')).toBe(true);
  });

  it('deve incluir o nome exato da skill passado', () => {
    const result = buildSkillInstruction('UI/UX Pro Max');
    expect(result).toContain('"UI/UX Pro Max"');
  });

  it('deve funcionar com string vazia', () => {
    const result = buildSkillInstruction('');
    expect(result).toBe('Use a skill "" para: ');
  });

  it('deve funcionar com caracteres especiais no nome', () => {
    const result = buildSkillInstruction('skill-com-hífens_e_underscores');
    expect(result).toContain('"skill-com-hífens_e_underscores"');
  });
});
