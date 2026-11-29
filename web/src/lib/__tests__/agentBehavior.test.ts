import { describe, it, expect } from 'vitest';
import {
  parseBehavior,
  serializeBehavior,
  hasAnySectionContent,
  EMPTY_SECTIONS,
  BEHAVIOR_SECTIONS,
} from '@/lib/agentBehavior';

// ─── parseBehavior ───────────────────────────────────────────────────────────

describe('parseBehavior', () => {
  it('retorna seções vazias para string vazia', () => {
    expect(parseBehavior('')).toEqual(EMPTY_SECTIONS);
  });

  it('retorna seções vazias para string só com espaços', () => {
    expect(parseBehavior('   \n  \n  ')).toEqual(EMPTY_SECTIONS);
  });

  it('coloca tudo em objetivo quando não há headers ##', () => {
    const md = 'Ajude com CI/CD e Terraform';
    const result = parseBehavior(md);
    expect(result.objetivo).toBe('Ajude com CI/CD e Terraform');
    expect(result.especialidades).toBe('');
    expect(result.limites).toBe('');
  });

  it('faz parse do formato padrão com 3 seções', () => {
    const md = `## Objetivo
Ajudar com DevOps

## Especialidades
Kubernetes, Terraform, Docker

## Limites
Nunca sugerir ClickOps`;

    const result = parseBehavior(md);
    expect(result.objetivo).toBe('Ajudar com DevOps');
    expect(result.especialidades).toBe('Kubernetes, Terraform, Docker');
    expect(result.limites).toBe('Nunca sugerir ClickOps');
  });

  it('trata preâmbulo antes do primeiro header', () => {
    const md = `Contexto geral aqui

## Especialidades
Python, Go`;

    const result = parseBehavior(md);
    expect(result.objetivo).toBe('Contexto geral aqui');
    expect(result.especialidades).toBe('Python, Go');
  });

  it('faz merge do header legado "Autonomia" em limites', () => {
    const md = `## Limites
Não faz deploy

## Autonomia
Perguntar antes de mudar prod`;

    const result = parseBehavior(md);
    expect(result.limites).toContain('Não faz deploy');
    expect(result.limites).toContain('Perguntar antes de mudar prod');
  });

  it('faz merge do header legado "Estilo de resposta" em objetivo', () => {
    const md = `## Objetivo
Ajudar com código

## Estilo de resposta
Responder sempre com exemplos`;

    const result = parseBehavior(md);
    expect(result.objetivo).toContain('Ajudar com código');
    expect(result.objetivo).toContain('Responder sempre com exemplos');
  });

  it('mapeia alias "Como agir" para especialidades', () => {
    const md = `## Como agir
Sempre revisar antes de sugerir`;

    const result = parseBehavior(md);
    expect(result.especialidades).toBe('Sempre revisar antes de sugerir');
  });

  it('mapeia alias "Evitar" para limites', () => {
    const md = `## Evitar
Respostas genéricas`;

    const result = parseBehavior(md);
    expect(result.limites).toBe('Respostas genéricas');
  });

  it('adiciona headers desconhecidos em objetivo como fallback', () => {
    const md = `## CustomHeader
Some custom content`;

    const result = parseBehavior(md);
    expect(result.objetivo).toContain('**CustomHeader**');
    expect(result.objetivo).toContain('Some custom content');
  });

  it('faz merge de múltiplas seções para a mesma chave', () => {
    const md = `## Prioridades
Foco em segurança

## Como agir
Verificar CVEs sempre`;

    const result = parseBehavior(md);
    // Both alias to especialidades
    expect(result.especialidades).toContain('Foco em segurança');
    expect(result.especialidades).toContain('Verificar CVEs sempre');
  });

  it('trata headers case-insensitive', () => {
    const md = `## OBJETIVO
Tudo maiúsculo

## especialidades
Tudo minúsculo`;

    const result = parseBehavior(md);
    expect(result.objetivo).toBe('Tudo maiúsculo');
    expect(result.especialidades).toBe('Tudo minúsculo');
  });

  it('ignora seções vazias', () => {
    const md = `## Objetivo
Real content

## Especialidades

## Limites
Has content`;

    const result = parseBehavior(md);
    expect(result.objetivo).toBe('Real content');
    expect(result.especialidades).toBe('');
    expect(result.limites).toBe('Has content');
  });
});

// ─── serializeBehavior ───────────────────────────────────────────────────────

describe('serializeBehavior', () => {
  it('retorna string vazia para seções vazias', () => {
    expect(serializeBehavior({ ...EMPTY_SECTIONS })).toBe('');
  });

  it('serializa uma única seção', () => {
    const result = serializeBehavior({
      objetivo: 'Help with code',
      especialidades: '',
      limites: '',
    });
    expect(result).toBe('## Objetivo\nHelp with code');
  });

  it('serializa todas as seções na ordem correta', () => {
    const sections = {
      objetivo: 'Goal here',
      especialidades: 'Skills here',
      limites: 'Limits here',
    };
    const result = serializeBehavior(sections);
    const lines = result.split('\n');
    const headers = lines.filter((l) => l.startsWith('## '));
    expect(headers).toEqual(['## Objetivo', '## Especialidades', '## Limites']);
  });

  it('omite seções com apenas espaços em branco', () => {
    const sections = {
      objetivo: 'Has content',
      especialidades: '   ',
      limites: 'Also content',
    };
    const result = serializeBehavior(sections);
    expect(result).not.toContain('## Especialidades');
    expect(result).toContain('## Objetivo');
    expect(result).toContain('## Limites');
  });

  it('separa seções com quebra de linha dupla', () => {
    const sections = {
      objetivo: 'Goal',
      especialidades: 'Skills',
      limites: '',
    };
    const result = serializeBehavior(sections);
    expect(result).toBe('## Objetivo\nGoal\n\n## Especialidades\nSkills');
  });
});

// ─── parse → serialize idempotência ─────────────────────────────────────────

describe('parse → serialize round-trip', () => {
  it('é idempotente para markdown padrão com 3 seções', () => {
    const original = `## Objetivo\nGoal\n\n## Especialidades\nSkills\n\n## Limites\nLimits`;
    const parsed = parseBehavior(original);
    const reserialized = serializeBehavior(parsed);
    expect(reserialized).toBe(original);
  });

  it('normaliza headers legados no round-trip', () => {
    const legacy = `## Autonomia\nAsk before deploying\n\n## Evitar\nNo ClickOps`;
    const parsed = parseBehavior(legacy);
    // Autonomia → limites, Evitar → limites (merged)
    expect(parsed.limites).toContain('Ask before deploying');
    expect(parsed.limites).toContain('No ClickOps');
    // After serialize, only canonical headers remain
    const reserialized = serializeBehavior(parsed);
    expect(reserialized).not.toContain('## Autonomia');
    expect(reserialized).not.toContain('## Evitar');
    expect(reserialized).toContain('## Limites');
  });

  it('adiciona headers ao serializar markdown sem headers', () => {
    const plain = 'Just plain text without headers';
    const parsed = parseBehavior(plain);
    expect(parsed.objetivo).toBe(plain);
    const reserialized = serializeBehavior(parsed);
    expect(reserialized).toBe('## Objetivo\nJust plain text without headers');
  });
});

// ─── hasAnySectionContent ────────────────────────────────────────────────────

describe('hasAnySectionContent', () => {
  it('retorna false para seções vazias', () => {
    expect(hasAnySectionContent({ ...EMPTY_SECTIONS })).toBe(false);
  });

  it('retorna false para seções com apenas espaços', () => {
    expect(hasAnySectionContent({ objetivo: '  ', especialidades: '\n', limites: '\t' })).toBe(
      false,
    );
  });

  it('retorna true quando qualquer seção tem conteúdo', () => {
    expect(hasAnySectionContent({ objetivo: 'has content', especialidades: '', limites: '' })).toBe(
      true,
    );
  });

  it('retorna true quando todas as seções têm conteúdo', () => {
    expect(hasAnySectionContent({ objetivo: 'a', especialidades: 'b', limites: 'c' })).toBe(true);
  });
});

// ─── Sanidade das constantes ────────────────────────────────────────────────

describe('constantes', () => {
  it('BEHAVIOR_SECTIONS tem 3 entradas', () => {
    expect(BEHAVIOR_SECTIONS).toHaveLength(3);
  });

  it('chaves das seções correspondem à interface BehaviorSections', () => {
    const keys = BEHAVIOR_SECTIONS.map((s) => s.key);
    expect(keys).toEqual(['objetivo', 'especialidades', 'limites']);
  });

  it('EMPTY_SECTIONS tem todas as chaves como strings vazias', () => {
    for (const config of BEHAVIOR_SECTIONS) {
      expect(EMPTY_SECTIONS[config.key as keyof typeof EMPTY_SECTIONS]).toBe('');
    }
  });
});
