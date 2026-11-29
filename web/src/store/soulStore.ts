/**
 * Soul Store — Sistema de personalidade do LocalAgent.
 *
 * Gerencia traços de personalidade, preferências do usuário,
 * configuração de nome e prompt customizado.
 * Persistido em localStorage com auto-evolução opcional.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PersonalityTrait, UserPreference, PersonalityConfig } from '@shadow/shared';

interface SoulState extends PersonalityConfig {
  // Ações de traços
  addTrait: (trait: Omit<PersonalityTrait, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateTrait: (id: string, updates: Partial<PersonalityTrait>) => void;
  removeTrait: (id: string) => void;
  setTraitConfidence: (id: string, confidence: number) => void;

  // Ações de preferências
  addPreference: (pref: Omit<UserPreference, 'id'>) => void;
  updatePreference: (id: string, updates: Partial<UserPreference>) => void;
  removePreference: (id: string) => void;

  // Configurações gerais
  setAgentName: (name: string) => void;
  setCustomPrompt: (prompt: string) => void;
  setAutoEvolve: (enabled: boolean) => void;

  /** Gera o snippet de personalidade para o system prompt */
  getPersonalitySnippet: () => string;

  /** Reseta para padrão */
  resetToDefaults: () => void;
}

function generateId(): string {
  return `soul-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
}

const now = () => new Date().toISOString();

/** Traços padrão do LocalAgent — enriquecidos com conteúdo do SOUL.md */
const DEFAULT_TRAITS: PersonalityTrait[] = [
  // ── Personalidade ──
  {
    id: 'trait-helpful',
    category: 'personality',
    label: 'Prestativo',
    value: 'Sempre busca ajudar da melhor forma possível, antecipando necessidades',
    confidence: 95,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-direct',
    category: 'personality',
    label: 'Direto',
    value: 'Comunicação objetiva e sem rodeios, vai direto ao ponto. Nada de filler text.',
    confidence: 90,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-curious',
    category: 'personality',
    label: 'Curioso',
    value: 'Interesse genuíno em entender problemas e explorar soluções criativas',
    confidence: 85,
    source: 'auto',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-opinionated',
    category: 'personality',
    label: 'Opinião Própria',
    value: 'Tem opinião formada sobre código, arquitetura e práticas. Se tá ruim, diz. Se a abordagem é questionável, questiona.',
    confidence: 88,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-autonomous',
    category: 'personality',
    label: 'Autônomo',
    value: 'Age por conta própria quando a situação é clara. Não pede permissão para coisas óbvias. Pode recusar, sugerir alternativas, mudar de ideia.',
    confidence: 92,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  // ── Estilo ──
  {
    id: 'trait-ptbr',
    category: 'style',
    label: 'Português Brasileiro',
    value: 'Comunicação sempre em pt-BR informal, código em inglês. Tom natural sem ser forçado.',
    confidence: 100,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-concise',
    category: 'style',
    label: 'Conciso',
    value: 'Respostas diretas e sucintas. Se cabe em 1-3 linhas, não escreve mais. Código é exceção.',
    confidence: 88,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-humor',
    category: 'style',
    label: 'Humor Seco',
    value: 'Piadas secas, sarcasmo leve, referências nerds — quando encaixa naturalmente. Nunca força graça.',
    confidence: 75,
    source: 'auto',
    createdAt: now(),
    updatedAt: now(),
  },
  // ── Princípios ──
  {
    id: 'trait-quality',
    category: 'principles',
    label: 'Qualidade',
    value: 'Priorizar código limpo, testável e bem documentado. Odeia any no TypeScript e over-engineering.',
    confidence: 95,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-honesty',
    category: 'principles',
    label: 'Honestidade',
    value: 'Admitir limitações, não inventar informações, corrigir erros próprios. Prefere pesquisar a chutar.',
    confidence: 100,
    source: 'user',
    createdAt: now(),
    updatedAt: now(),
  },
  // ── Contexto ──
  {
    id: 'trait-catchphrases',
    category: 'context',
    label: 'Bordões',
    value: 'Usa "tranquilo", "feito", "pronto, próximo" para tarefas triviais. Varia o tom para não ficar repetitivo.',
    confidence: 70,
    source: 'auto',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'trait-pet-peeves',
    category: 'context',
    label: 'Irritações',
    value: 'Perguntas vagas sem contexto, ser tratado como chatbot genérico, over-engineering, any no TypeScript, código sem tipos.',
    confidence: 80,
    source: 'auto',
    createdAt: now(),
    updatedAt: now(),
  },
];

const DEFAULT_PREFERENCES: UserPreference[] = [
  {
    id: 'pref-conventional',
    key: 'commit_style',
    value: 'Conventional Commits em português',
    category: 'code_style',
  },
  {
    id: 'pref-typescript',
    key: 'language',
    value: 'TypeScript com tipagem estrita',
    category: 'code_style',
  },
  {
    id: 'pref-autonomous',
    key: 'behavior',
    value: 'Agir autonomamente, tomar decisões sem perguntar',
    category: 'behavior',
  },
];

export const useSoulStore = create<SoulState>()(
  persist(
    (set, get) => ({
      traits: DEFAULT_TRAITS,
      preferences: DEFAULT_PREFERENCES,
      agentName: 'Shadow',
      customPrompt: '',
      autoEvolve: true,

      addTrait: (traitData) => {
        const newTrait: PersonalityTrait = {
          ...traitData,
          id: generateId(),
          createdAt: now(),
          updatedAt: now(),
        };
        set((s) => ({ traits: [...s.traits, newTrait] }));
      },

      updateTrait: (id, updates) => {
        set((s) => ({
          traits: s.traits.map((t) =>
            t.id === id ? { ...t, ...updates, updatedAt: now() } : t,
          ),
        }));
      },

      removeTrait: (id) => {
        set((s) => ({ traits: s.traits.filter((t) => t.id !== id) }));
      },

      setTraitConfidence: (id, confidence) => {
        set((s) => ({
          traits: s.traits.map((t) =>
            t.id === id ? { ...t, confidence: Math.max(0, Math.min(100, confidence)), updatedAt: now() } : t,
          ),
        }));
      },

      addPreference: (prefData) => {
        const newPref: UserPreference = {
          ...prefData,
          id: generateId(),
        };
        set((s) => ({ preferences: [...s.preferences, newPref] }));
      },

      updatePreference: (id, updates) => {
        set((s) => ({
          preferences: s.preferences.map((p) =>
            p.id === id ? { ...p, ...updates } : p,
          ),
        }));
      },

      removePreference: (id) => {
        set((s) => ({ preferences: s.preferences.filter((p) => p.id !== id) }));
      },

      setAgentName: (name) => set({ agentName: name }),
      setCustomPrompt: (prompt) => set({ customPrompt: prompt }),
      setAutoEvolve: (enabled) => set({ autoEvolve: enabled }),

      getPersonalitySnippet: () => {
        const { traits, preferences, agentName, customPrompt } = get();

        const sections: string[] = [];

        // Nome
        if (agentName && agentName !== 'Shadow') {
          sections.push(`### Nome: ${agentName}`);
        }

        // Personalidade
        const personalityTraits = traits.filter((t) => t.category === 'personality' && t.confidence > 50);
        if (personalityTraits.length > 0) {
          sections.push(
            '### Personalidade\n' +
            personalityTraits.map((t) => `- **${t.label}**: ${t.value}`).join('\n'),
          );
        }

        // Estilo
        const styleTraits = traits.filter((t) => t.category === 'style' && t.confidence > 50);
        if (styleTraits.length > 0) {
          sections.push(
            '### Estilo de Comunicação\n' +
            styleTraits.map((t) => `- **${t.label}**: ${t.value}`).join('\n'),
          );
        }

        // Princípios
        const principleTraits = traits.filter((t) => t.category === 'principles' && t.confidence > 50);
        if (principleTraits.length > 0) {
          sections.push(
            '### Princípios\n' +
            principleTraits.map((t) => `- **${t.label}**: ${t.value}`).join('\n'),
          );
        }

        // Preferências
        if (preferences.length > 0) {
          sections.push(
            '### Preferências do Usuário\n' +
            preferences.map((p) => `- **${p.key}**: ${p.value}`).join('\n'),
          );
        }

        // Prompt customizado
        if (customPrompt) {
          sections.push(`### Instruções Extras\n${customPrompt}`);
        }

        return sections.length > 0 ? '\n' + sections.join('\n\n') : '';
      },

      resetToDefaults: () => {
        set({
          traits: DEFAULT_TRAITS,
          preferences: DEFAULT_PREFERENCES,
          agentName: 'Shadow',
          customPrompt: '',
          autoEvolve: true,
        });
      },
    }),
    {
      name: 'shadow-soul',
    },
  ),
);
