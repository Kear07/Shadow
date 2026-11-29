import { describe, it, expect } from 'vitest';
import {
  getSlidersByCategory,
  getLevelDescription,
  getLevelLabel,
  hasNonDefaultSliders,
  serializeSliders,
  deserializeSliders,
  parseAgentMetadata,
  buildAgentMetadata,
  SLIDER_DEFINITIONS,
  SLIDER_CATEGORIES,
} from '@/lib/behaviorSliders';
import { DEFAULT_BEHAVIOR_SLIDERS } from '@shadow/shared';

// ─── getSlidersByCategory ────────────────────────────────────────────────────

describe('getSlidersByCategory', () => {
  it('retorna apenas sliders da categoria informada', () => {
    const thinking = getSlidersByCategory('thinking');
    expect(thinking.length).toBeGreaterThan(0);
    expect(thinking.every((s) => s.category === 'thinking')).toBe(true);
  });

  it('retorna sliders distintos para cada categoria', () => {
    for (const cat of SLIDER_CATEGORIES) {
      const sliders = getSlidersByCategory(cat.key);
      expect(sliders.length).toBeGreaterThan(0);
    }
  });

  it('retorna array vazio para categoria desconhecida', () => {
     
    expect(getSlidersByCategory('nonexistent' as any)).toEqual([]);
  });
});

// ─── getLevelDescription ─────────────────────────────────────────────────────

describe('getLevelDescription', () => {
  it('retorna descrição para chave + nível válidos', () => {
    const desc = getLevelDescription('critical_rigor', 1);
    expect(desc).toBeTruthy();
    expect(typeof desc).toBe('string');
  });

  it('retorna string vazia para chave desconhecida', () => {
     
    expect(getLevelDescription('unknown_key' as any, 3)).toBe('');
  });

  it('retorna string vazia para nível fora do range', () => {
    expect(getLevelDescription('critical_rigor', 99)).toBe('');
  });
});

// ─── getLevelLabel ────────────────────────────────────────────────────────────

describe('getLevelLabel', () => {
  it('retorna label para chave + nível válidos', () => {
    const label = getLevelLabel('frankness', 3);
    expect(label).toBe('Direto');
  });

  it('retorna string vazia para chave desconhecida', () => {
     
    expect(getLevelLabel('nope' as any, 1)).toBe('');
  });

  it('retorna string vazia para nível inválido', () => {
    expect(getLevelLabel('frankness', 0)).toBe('');
  });
});

// ─── hasNonDefaultSliders ────────────────────────────────────────────────────

describe('hasNonDefaultSliders', () => {
  it('retorna false quando todos os sliders estão no default', () => {
    expect(hasNonDefaultSliders({ ...DEFAULT_BEHAVIOR_SLIDERS })).toBe(false);
  });

  it('retorna true quando algum slider difere do default', () => {
    const modified = { ...DEFAULT_BEHAVIOR_SLIDERS, critical_rigor: 5 };
    expect(hasNonDefaultSliders(modified)).toBe(true);
  });

  it('retorna true para múltiplos valores não-default', () => {
    const modified = { ...DEFAULT_BEHAVIOR_SLIDERS, frankness: 1, time_horizon: 5 };
    expect(hasNonDefaultSliders(modified)).toBe(true);
  });
});

// ─── serializeSliders ────────────────────────────────────────────────────────

describe('serializeSliders', () => {
  it('retorna objeto vazio quando todos os sliders são default', () => {
    const sparse = serializeSliders({ ...DEFAULT_BEHAVIOR_SLIDERS });
    expect(Object.keys(sparse)).toHaveLength(0);
  });

  it('inclui apenas valores que diferem do default', () => {
    const modified = { ...DEFAULT_BEHAVIOR_SLIDERS, critical_rigor: 5, frankness: 1 };
    const sparse = serializeSliders(modified);
    expect(sparse).toEqual({ critical_rigor: 5, frankness: 1 });
  });

  it('inclui todas as chaves quando nenhuma é default', () => {
    const allCustom = Object.fromEntries(
      Object.keys(DEFAULT_BEHAVIOR_SLIDERS).map((k) => [k, 1]),
    ) as typeof DEFAULT_BEHAVIOR_SLIDERS;
    const sparse = serializeSliders(allCustom);
    expect(Object.keys(sparse).length).toBe(Object.keys(DEFAULT_BEHAVIOR_SLIDERS).length);
  });
});

// ─── deserializeSliders ──────────────────────────────────────────────────────

describe('deserializeSliders', () => {
  it('retorna defaults quando recebe null', () => {
    expect(deserializeSliders(null)).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('retorna defaults quando recebe undefined', () => {
    expect(deserializeSliders()).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('faz merge de valores esparsos sobre os defaults', () => {
    const result = deserializeSliders({ critical_rigor: 5 });
    expect(result.critical_rigor).toBe(5);
    // Demais devem manter o default (3)
    expect(result.frankness).toBe(DEFAULT_BEHAVIOR_SLIDERS.frankness);
    expect(result.time_horizon).toBe(DEFAULT_BEHAVIOR_SLIDERS.time_horizon);
  });

  it('retorna objeto completo com todas as chaves', () => {
    const result = deserializeSliders({});
    expect(Object.keys(result)).toEqual(Object.keys(DEFAULT_BEHAVIOR_SLIDERS));
  });
});

// ─── parseAgentMetadata ──────────────────────────────────────────────────────

describe('parseAgentMetadata', () => {
  it('retorna defaults para metadata undefined', () => {
    const result = parseAgentMetadata();
    expect(result.summary).toBe('');
    expect(result.sliders).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('retorna defaults para metadata vazio', () => {
    const result = parseAgentMetadata('');
    expect(result.summary).toBe('');
    expect(result.sliders).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('retorna defaults para JSON inválido', () => {
    const result = parseAgentMetadata('{broken json!!}');
    expect(result.summary).toBe('');
    expect(result.sliders).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('faz parse de summary + sliders corretamente', () => {
    const meta = JSON.stringify({
      summary: 'A helpful agent',
      sliders: { critical_rigor: 5, frankness: 1 },
    });
    const result = parseAgentMetadata(meta);
    expect(result.summary).toBe('A helpful agent');
    expect(result.sliders.critical_rigor).toBe(5);
    expect(result.sliders.frankness).toBe(1);
    expect(result.sliders.time_horizon).toBe(DEFAULT_BEHAVIOR_SLIDERS.time_horizon);
  });

  it('trata metadata com apenas summary', () => {
    const meta = JSON.stringify({ summary: 'Just summary' });
    const result = parseAgentMetadata(meta);
    expect(result.summary).toBe('Just summary');
    expect(result.sliders).toEqual(DEFAULT_BEHAVIOR_SLIDERS);
  });

  it('trata metadata com apenas sliders', () => {
    const meta = JSON.stringify({ sliders: { analysis_depth: 4 } });
    const result = parseAgentMetadata(meta);
    expect(result.summary).toBe('');
    expect(result.sliders.analysis_depth).toBe(4);
  });
});

// ─── buildAgentMetadata ──────────────────────────────────────────────────────

describe('buildAgentMetadata', () => {
  it('retorna string vazia quando não há dados', () => {
    const result = buildAgentMetadata('', { ...DEFAULT_BEHAVIOR_SLIDERS });
    expect(result).toBe('');
  });

  it('retorna string vazia quando summary é apenas espaços', () => {
    const result = buildAgentMetadata('   ', { ...DEFAULT_BEHAVIOR_SLIDERS });
    expect(result).toBe('');
  });

  it('inclui apenas summary quando sliders são default', () => {
    const result = buildAgentMetadata('My agent summary', { ...DEFAULT_BEHAVIOR_SLIDERS });
    const parsed = JSON.parse(result);
    expect(parsed.summary).toBe('My agent summary');
    expect(parsed.sliders).toBeUndefined();
  });

  it('inclui sliders quando são não-default', () => {
    const sliders = { ...DEFAULT_BEHAVIOR_SLIDERS, critical_rigor: 5 };
    const result = buildAgentMetadata('', sliders);
    const parsed = JSON.parse(result);
    expect(parsed.summary).toBeUndefined();
    expect(parsed.sliders).toEqual({ critical_rigor: 5 });
  });

  it('inclui summary e sliders juntos', () => {
    const sliders = { ...DEFAULT_BEHAVIOR_SLIDERS, frankness: 1 };
    const result = buildAgentMetadata('Test agent', sliders);
    const parsed = JSON.parse(result);
    expect(parsed.summary).toBe('Test agent');
    expect(parsed.sliders).toEqual({ frankness: 1 });
  });

  it('faz round-trip com parseAgentMetadata', () => {
    const sliders = { ...DEFAULT_BEHAVIOR_SLIDERS, analysis_depth: 5, time_horizon: 1 };
    const built = buildAgentMetadata('Round trip test', sliders);
    const parsed = parseAgentMetadata(built);
    expect(parsed.summary).toBe('Round trip test');
    expect(parsed.sliders.analysis_depth).toBe(5);
    expect(parsed.sliders.time_horizon).toBe(1);
    expect(parsed.sliders.frankness).toBe(DEFAULT_BEHAVIOR_SLIDERS.frankness);
  });
});

// ─── Sanidade das constantes ────────────────────────────────────────────────

describe('constantes', () => {
  it('todo slider tem 5 níveis', () => {
    for (const def of SLIDER_DEFINITIONS) {
      expect(def.levels).toHaveLength(5);
    }
  });

  it('níveis são numerados de 1 a 5', () => {
    for (const def of SLIDER_DEFINITIONS) {
      expect(def.levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
    }
  });

  it('toda chave de slider tem valor default', () => {
    for (const def of SLIDER_DEFINITIONS) {
      expect(DEFAULT_BEHAVIOR_SLIDERS[def.key]).toBeDefined();
    }
  });

  it('todas as 4 categorias têm pelo menos 1 slider', () => {
    for (const cat of SLIDER_CATEGORIES) {
      const count = SLIDER_DEFINITIONS.filter((s) => s.category === cat.key).length;
      expect(count).toBeGreaterThan(0);
    }
  });
});
