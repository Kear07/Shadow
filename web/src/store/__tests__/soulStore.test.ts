import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { silenceConsole } from "@/__tests__/suppress-console";

// Mock localStorage for persist middleware
let storage: Record<string, string>;

beforeEach(() => {
  // Silencia warnings do zustand persist (storage indisponível em node)
  silenceConsole('error', 'warn');

  storage = {};
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => storage[key] ?? null),
    setItem: vi.fn((key: string, value: string) => { storage[key] = value; }),
    removeItem: vi.fn((key: string) => { delete storage[key]; }),
    clear: vi.fn(() => { storage = {}; }),
    get length() { return Object.keys(storage).length; },
    key: vi.fn((i: number) => Object.keys(storage)[i] ?? null),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

import { useSoulStore } from '@/store/soulStore';

/** Helper — reset store to defaults between tests */
function resetStore() {
  useSoulStore.getState().resetToDefaults();
}

describe('soulStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // ─── Estado inicial ──────────────────────────────────────────────

  describe('estado inicial', () => {
    it('tem agentName "Shadow" por padrão', () => {
      expect(useSoulStore.getState().agentName).toBe('Shadow');
    });

    it('tem customPrompt vazio por padrão', () => {
      expect(useSoulStore.getState().customPrompt).toBe('');
    });

    it('tem autoEvolve true por padrão', () => {
      expect(useSoulStore.getState().autoEvolve).toBe(true);
    });

    it('tem traits padrão (não vazio)', () => {
      const { traits } = useSoulStore.getState();
      expect(traits.length).toBeGreaterThan(0);
    });

    it('tem preferences padrão (não vazio)', () => {
      const { preferences } = useSoulStore.getState();
      expect(preferences.length).toBeGreaterThan(0);
    });

    it('traits padrão incluem trait-helpful', () => {
      const { traits } = useSoulStore.getState();
      expect(traits.some((t) => t.id === 'trait-helpful')).toBe(true);
    });
  });

  // ─── addTrait / removeTrait ──────────────────────────────────────

  describe('addTrait', () => {
    it('adiciona um novo trait', () => {
      const before = useSoulStore.getState().traits.length;
      useSoulStore.getState().addTrait({
        category: 'personality',
        label: 'Test Trait',
        value: 'Just a test',
        confidence: 80,
        source: 'user',
      });
      const after = useSoulStore.getState().traits;
      expect(after.length).toBe(before + 1);
      const added = after[after.length - 1];
      expect(added.label).toBe('Test Trait');
      expect(added.id).toBeTruthy();
      expect(added.createdAt).toBeTruthy();
      expect(added.updatedAt).toBeTruthy();
    });
  });

  describe('removeTrait', () => {
    it('remove um trait por id', () => {
      const before = useSoulStore.getState().traits.length;
      useSoulStore.getState().removeTrait('trait-helpful');
      const after = useSoulStore.getState().traits;
      expect(after.length).toBe(before - 1);
      expect(after.some((t) => t.id === 'trait-helpful')).toBe(false);
    });

    it('não altera nada se id não existir', () => {
      const before = useSoulStore.getState().traits.length;
      useSoulStore.getState().removeTrait('non-existent');
      expect(useSoulStore.getState().traits.length).toBe(before);
    });
  });

  // ─── updateTrait / setTraitConfidence ────────────────────────────

  describe('updateTrait', () => {
    it('atualiza label de um trait existente', () => {
      useSoulStore.getState().updateTrait('trait-helpful', { label: 'Super Prestativo' });
      const updated = useSoulStore.getState().traits.find((t) => t.id === 'trait-helpful');
      expect(updated?.label).toBe('Super Prestativo');
    });

    it('não altera traits que não correspondem ao id', () => {
      const directBefore = useSoulStore.getState().traits.find((t) => t.id === 'trait-direct');
      useSoulStore.getState().updateTrait('trait-helpful', { label: 'Changed' });
      const directAfter = useSoulStore.getState().traits.find((t) => t.id === 'trait-direct');
      expect(directAfter?.label).toBe(directBefore?.label);
    });
  });

  describe('setTraitConfidence', () => {
    it('atualiza confidence de um trait', () => {
      useSoulStore.getState().setTraitConfidence('trait-helpful', 50);
      const t = useSoulStore.getState().traits.find((t) => t.id === 'trait-helpful');
      expect(t?.confidence).toBe(50);
    });

    it('clamp em 0 (mínimo)', () => {
      useSoulStore.getState().setTraitConfidence('trait-helpful', -10);
      const t = useSoulStore.getState().traits.find((t) => t.id === 'trait-helpful');
      expect(t?.confidence).toBe(0);
    });

    it('clamp em 100 (máximo)', () => {
      useSoulStore.getState().setTraitConfidence('trait-helpful', 200);
      const t = useSoulStore.getState().traits.find((t) => t.id === 'trait-helpful');
      expect(t?.confidence).toBe(100);
    });
  });

  // ─── addPreference / removePreference ────────────────────────────

  describe('addPreference', () => {
    it('adiciona uma nova preference', () => {
      const before = useSoulStore.getState().preferences.length;
      useSoulStore.getState().addPreference({
        key: 'test_key',
        value: 'test_value',
        category: 'workflow',
      });
      const after = useSoulStore.getState().preferences;
      expect(after.length).toBe(before + 1);
      const added = after[after.length - 1];
      expect(added.key).toBe('test_key');
      expect(added.value).toBe('test_value');
      expect(added.id).toBeTruthy();
    });
  });

  describe('removePreference', () => {
    it('remove uma preference por id', () => {
      const before = useSoulStore.getState().preferences.length;
      useSoulStore.getState().removePreference('pref-conventional');
      const after = useSoulStore.getState().preferences;
      expect(after.length).toBe(before - 1);
      expect(after.some((p) => p.id === 'pref-conventional')).toBe(false);
    });

    it('não altera nada se id não existir', () => {
      const before = useSoulStore.getState().preferences.length;
      useSoulStore.getState().removePreference('non-existent');
      expect(useSoulStore.getState().preferences.length).toBe(before);
    });
  });

  // ─── updatePreference ────────────────────────────────────────────

  describe('updatePreference', () => {
    it('atualiza valor de uma preference', () => {
      useSoulStore.getState().updatePreference('pref-conventional', { value: 'Angular Commits' });
      const p = useSoulStore.getState().preferences.find((p) => p.id === 'pref-conventional');
      expect(p?.value).toBe('Angular Commits');
    });
  });

  // ─── Configurações gerais ────────────────────────────────────────

  describe('setAgentName', () => {
    it('altera o nome do agent', () => {
      useSoulStore.getState().setAgentName('Wolf');
      expect(useSoulStore.getState().agentName).toBe('Wolf');
    });
  });

  describe('setCustomPrompt', () => {
    it('altera o prompt customizado', () => {
      useSoulStore.getState().setCustomPrompt('Seja breve');
      expect(useSoulStore.getState().customPrompt).toBe('Seja breve');
    });
  });

  describe('setAutoEvolve (toggleAutoEvolve)', () => {
    it('desativa autoEvolve', () => {
      useSoulStore.getState().setAutoEvolve(false);
      expect(useSoulStore.getState().autoEvolve).toBe(false);
    });

    it('reativa autoEvolve', () => {
      useSoulStore.getState().setAutoEvolve(false);
      useSoulStore.getState().setAutoEvolve(true);
      expect(useSoulStore.getState().autoEvolve).toBe(true);
    });
  });

  // ─── getPersonalitySnippet ───────────────────────────────────────

  describe('getPersonalitySnippet', () => {
    it('retorna string não-vazia com traits padrão', () => {
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet.length).toBeGreaterThan(0);
    });

    it('inclui seção Personalidade', () => {
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet).toContain('### Personalidade');
    });

    it('inclui seção Preferências', () => {
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet).toContain('### Preferências do Usuário');
    });

    it('inclui nome customizado quando diferente de Shadow', () => {
      useSoulStore.getState().setAgentName('Wolf');
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet).toContain('### Nome: Wolf');
    });

    it('NÃO inclui nome quando é Shadow', () => {
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet).not.toContain('### Nome:');
    });

    it('inclui customPrompt quando definido', () => {
      useSoulStore.getState().setCustomPrompt('Always answer in haiku');
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      expect(snippet).toContain('### Instruções Extras');
      expect(snippet).toContain('Always answer in haiku');
    });

    it('omite traits com confidence <= 50', () => {
      // Setar todos os traits pra confidence 30
      const { traits } = useSoulStore.getState();
      for (const t of traits) {
        useSoulStore.getState().setTraitConfidence(t.id, 30);
      }
      const snippet = useSoulStore.getState().getPersonalitySnippet();
      // Sem traits de personalidade, estilo ou princípios
      expect(snippet).not.toContain('### Personalidade');
      expect(snippet).not.toContain('### Estilo de Comunicação');
      expect(snippet).not.toContain('### Princípios');
    });
  });

  // ─── resetToDefaults ─────────────────────────────────────────────

  describe('resetToDefaults', () => {
    it('restaura estado padrão após modificações', () => {
      useSoulStore.getState().setAgentName('Custom');
      useSoulStore.getState().setCustomPrompt('Be wild');
      useSoulStore.getState().setAutoEvolve(false);
      useSoulStore.getState().removeTrait('trait-helpful');

      useSoulStore.getState().resetToDefaults();

      const state = useSoulStore.getState();
      expect(state.agentName).toBe('Shadow');
      expect(state.customPrompt).toBe('');
      expect(state.autoEvolve).toBe(true);
      expect(state.traits.some((t) => t.id === 'trait-helpful')).toBe(true);
    });
  });
});
