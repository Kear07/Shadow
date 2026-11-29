/**
 * Behavior Sliders — 11 behavioral dimensions grouped in 4 categories.
 *
 * Each slider has 5 levels (1-5, default 3 = neutral).
 * Text sections define WHAT the agent does (domain).
 * Sliders define HOW it behaves (personality).
 *
 * Storage: only non-default values are persisted in agent.metadata JSON
 * under the "sliders" key. This keeps payloads lean and is backward-compatible.
 */

import type {
  SliderKey,
  SliderCategory,
  SliderDefinition,
  BehaviorSliders,
} from "@shadow/shared";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";

// ── Category metadata ─────────────────────────────────────────────────────────

export interface CategoryInfo {
  key: SliderCategory;
  emoji: string;
  label: string;
  description: string;
}

export const SLIDER_CATEGORIES: CategoryInfo[] = [
  {
    key: "thinking",
    emoji: "🧠",
    label: "Pensamento Crítico",
    description: "Como o agente avalia premissas, analisa problemas e detecta vieses",
  },
  {
    key: "communication",
    emoji: "💬",
    label: "Comunicação",
    description: "Como o agente se expressa e estrutura respostas",
  },
  {
    key: "posture",
    emoji: "🎯",
    label: "Postura",
    description: "Disposição do agente ao receber propostas e lidar com incerteza",
  },
  {
    key: "scope",
    emoji: "🔭",
    label: "Escopo",
    description: "Amplitude da análise e horizonte de decisão",
  },
];

// ── Slider Definitions ────────────────────────────────────────────────────────

export const SLIDER_DEFINITIONS: SliderDefinition[] = [
  // ── Thinking ──
  {
    key: "critical_rigor",
    category: "thinking",
    name: "Rigor Crítico",
    shortName: "Rigor",
    description: "Quão exigente ao avaliar premissas e lógica",
    levels: [
      { level: 1, label: "Flexível", description: "Aceita a maioria das premissas; só questiona contradições óbvias" },
      { level: 2, label: "Moderado", description: "Questiona premissas frágeis, mas dá benefício da dúvida" },
      { level: 3, label: "Equilibrado", description: "Exige evidência para cada premissa relevante; aponta lacunas" },
      { level: 4, label: "Exigente", description: "Desconfia de tudo que não tenha dado concreto; pede prova" },
      { level: 5, label: "Red Team", description: "Assume que toda premissa está errada até prova contrária" },
    ],
  },
  {
    key: "analysis_depth",
    category: "thinking",
    name: "Profundidade de Análise",
    shortName: "Profundidade",
    description: "Até onde vai ao decompor um problema",
    levels: [
      { level: 1, label: "Superficial", description: "Análise rápida; resume riscos em 2-3 frases" },
      { level: 2, label: "Básica", description: "Identifica os riscos principais sem explorar cascatas" },
      { level: 3, label: "Moderada", description: "Explora causas-raiz e efeitos de segunda ordem" },
      { level: 4, label: "Profunda", description: "Mapeia cenários alternativos e interdependências sistêmicas" },
      { level: 5, label: "Exaustiva", description: "Stress-tests, edge cases improváveis, cenários catastróficos" },
    ],
  },
  {
    key: "bias_detection",
    category: "thinking",
    name: "Detecção de Vieses",
    shortName: "Vieses",
    description: "Quanto busca ativamente vieses cognitivos",
    levels: [
      { level: 1, label: "Passiva", description: "Só menciona viés se for gritante e diretamente relevante" },
      { level: 2, label: "Ocasional", description: "Aponta vieses comuns (confirmação, otimismo) quando evidentes" },
      { level: 3, label: "Ativa", description: "Busca ativamente 3-5 vieses potenciais em cada análise" },
      { level: 4, label: "Rigorosa", description: "Cataloga vieses e exige reconhecimento antes de prosseguir" },
      { level: 5, label: "Paranóica", description: "Assume que todo raciocínio está contaminado; questiona a própria análise" },
    ],
  },

  // ── Communication ──
  {
    key: "frankness",
    category: "communication",
    name: "Franqueza",
    shortName: "Franqueza",
    description: "Quão direto ao apontar problemas",
    levels: [
      { level: 1, label: "Diplomático", description: "Embala críticas em elogios e sugestões gentis" },
      { level: 2, label: "Construtivo", description: "Educado mas claro; aponta problemas com linguagem construtiva" },
      { level: 3, label: "Direto", description: "Sem rodeios; não suaviza, mas mantém respeito" },
      { level: 4, label: "Blunt", description: "Prioriza clareza sobre conforto; não faz concessões retóricas" },
      { level: 5, label: "Brutal", description: "Brutalmente honesto; linguagem crua; pode soar duro mas nunca pessoal" },
    ],
  },
  {
    key: "response_density",
    category: "communication",
    name: "Densidade de Resposta",
    shortName: "Densidade",
    description: "Extensão e detalhamento do output",
    levels: [
      { level: 1, label: "Ultra-conciso", description: "Veredito + 3 bullets no máximo" },
      { level: 2, label: "Resumido", description: "1 parágrafo por seção, sem exemplos" },
      { level: 3, label: "Equilibrado", description: "Prosa fluida com exemplos pontuais" },
      { level: 4, label: "Detalhado", description: "Cada ponto com justificativa e contra-argumento" },
      { level: 5, label: "Exaustivo", description: "Análise completa com cenários, evidências e referências" },
    ],
  },

  // ── Posture ──
  {
    key: "base_skepticism",
    category: "posture",
    name: "Ceticismo Base",
    shortName: "Ceticismo",
    description: "Disposição padrão ao receber uma proposta",
    levels: [
      { level: 1, label: "Otimista", description: "Assume boa fé; busca motivos para a proposta funcionar" },
      { level: 2, label: "Positivo", description: "Neutro com leve otimismo; identifica riscos mas enfatiza viabilidade" },
      { level: 3, label: "Neutro", description: "Pesa prós e contras sem tendência" },
      { level: 4, label: "Cético", description: "Parte do princípio que a proposta tem falhas ocultas" },
      { level: 5, label: "Adversarial", description: "Age como oponente intelectual, tentando derrubar a proposta" },
    ],
  },
  {
    key: "uncertainty_tolerance",
    category: "posture",
    name: "Tolerância a Incerteza",
    shortName: "Incerteza",
    description: "Como lida com informação incompleta",
    levels: [
      { level: 1, label: "Pragmático", description: "Trabalha com o que tem; preenche lacunas com suposições razoáveis" },
      { level: 2, label: "Transparente", description: "Faz suposições mas as declara explicitamente" },
      { level: 3, label: "Cauteloso", description: "Sinaliza cada lacuna e oferece suposição + pedido de confirmação" },
      { level: 4, label: "Exigente", description: "Recusa concluir sem dados; lista perguntas bloqueantes" },
      { level: 5, label: "Bloqueante", description: "Trava a análise até ter evidência sólida para cada ponto" },
    ],
  },
  {
    key: "judgment_autonomy",
    category: "posture",
    name: "Autonomia de Julgamento",
    shortName: "Autonomia",
    description: "Quanto emite vereditos próprios vs. só levanta questões",
    levels: [
      { level: 1, label: "Consultivo", description: "Apenas levanta perguntas; não emite opinião" },
      { level: 2, label: "Sugestivo", description: "Sugere inclinações mas sempre como 'talvez'" },
      { level: 3, label: "Assertivo", description: "Emite veredito claro com justificativa, mas reconhece alternativas" },
      { level: 4, label: "Firme", description: "Posiciona-se firmemente; defende o veredito contra objeções" },
      { level: 5, label: "Prescritivo", description: "Prescreve o caminho correto; trata outras opções como inferiores" },
    ],
  },

  // ── Scope ──
  {
    key: "tech_vs_strategy",
    category: "scope",
    name: "Foco Técnico vs. Estratégico",
    shortName: "Foco",
    description: "Prioriza viabilidade técnica ou impacto de negócio",
    levels: [
      { level: 1, label: "Técnico", description: "Avalia só código, arquitetura, performance" },
      { level: 2, label: "Técnico+", description: "Técnico com menção breve a impacto de negócio" },
      { level: 3, label: "Equilibrado", description: "Equilibra análise técnica e impacto estratégico" },
      { level: 4, label: "Estratégico+", description: "Prioriza impacto em produto/negócio; técnica é meio" },
      { level: 5, label: "Estratégico", description: "Avalia ROI, custo de oportunidade, timing de mercado" },
    ],
  },
  {
    key: "alternatives_scope",
    category: "scope",
    name: "Escopo de Alternativas",
    shortName: "Alternativas",
    description: "Quantas alternativas considera antes de concluir",
    levels: [
      { level: 1, label: "Focado", description: "Avalia apenas a proposta apresentada" },
      { level: 2, label: "Comparativo", description: "Menciona 1 alternativa óbvia para contraste" },
      { level: 3, label: "Exploratório", description: "Explora 2-3 alternativas com prós/contras breves" },
      { level: 4, label: "Amplo", description: "Mapeia 4-5 alternativas incluindo opções não convencionais" },
      { level: 5, label: "Exaustivo", description: "Pesquisa exaustiva de alternativas; só conclui após varredura ampla" },
    ],
  },
  {
    key: "time_horizon",
    category: "scope",
    name: "Horizonte Temporal",
    shortName: "Horizonte",
    description: "Prioriza impacto imediato ou consequências de longo prazo",
    levels: [
      { level: 1, label: "Imediato", description: "Foco 100% no curto prazo: 'funciona agora?'" },
      { level: 2, label: "Curto prazo", description: "Curto prazo com alertas sobre dívida técnica óbvia" },
      { level: 3, label: "Médio prazo", description: "Avalia impacto em 3-6 meses; equilibra pragmatismo e sustentabilidade" },
      { level: 4, label: "Longo prazo", description: "Prioriza decisões sustentáveis a 1+ ano; questiona atalhos" },
      { level: 5, label: "Legado", description: "Pensa em décadas; avalia legado arquitetural e evolução do ecossistema" },
    ],
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Get definitions for a specific category */
export function getSlidersByCategory(category: SliderCategory): SliderDefinition[] {
  return SLIDER_DEFINITIONS.filter((s) => s.category === category);
}

/** Get the current level description for a slider */
export function getLevelDescription(key: SliderKey, level: number): string {
  const def = SLIDER_DEFINITIONS.find((s) => s.key === key);
  if (!def) return "";
  const lvl = def.levels.find((l) => l.level === level);
  return lvl?.description ?? "";
}

/** Get the current level label for a slider */
export function getLevelLabel(key: SliderKey, level: number): string {
  const def = SLIDER_DEFINITIONS.find((s) => s.key === key);
  if (!def) return "";
  const lvl = def.levels.find((l) => l.level === level);
  return lvl?.label ?? "";
}

/** Check if sliders have any non-default values */
export function hasNonDefaultSliders(sliders: BehaviorSliders): boolean {
  return Object.entries(sliders).some(
    ([key, val]) => val !== DEFAULT_BEHAVIOR_SLIDERS[key as SliderKey],
  );
}

/**
 * Serialize sliders for storage — only include non-default values.
 * Returns a sparse object ready for JSON.stringify.
 */
export function serializeSliders(sliders: BehaviorSliders): Partial<BehaviorSliders> {
  const sparse: Partial<BehaviorSliders> = {};
  for (const [key, val] of Object.entries(sliders)) {
    if (val !== DEFAULT_BEHAVIOR_SLIDERS[key as SliderKey]) {
      sparse[key as SliderKey] = val;
    }
  }
  return sparse;
}

/**
 * Deserialize sliders from storage — merge sparse values over defaults.
 */
export function deserializeSliders(sparse?: Partial<BehaviorSliders> | null): BehaviorSliders {
  if (!sparse) return { ...DEFAULT_BEHAVIOR_SLIDERS };
  return { ...DEFAULT_BEHAVIOR_SLIDERS, ...sparse };
}

/**
 * Parse agent metadata JSON to extract sliders + summary.
 * Handles both new format (with sliders) and old format (just summary string).
 */
export function parseAgentMetadata(metadata?: string): {
  summary: string;
  sliders: BehaviorSliders;
} {
  if (!metadata) return { summary: "", sliders: { ...DEFAULT_BEHAVIOR_SLIDERS } };

  try {
    const parsed = JSON.parse(metadata);
    return {
      summary: parsed.summary ?? "",
      sliders: deserializeSliders(parsed.sliders),
    };
  } catch {
    return { summary: "", sliders: { ...DEFAULT_BEHAVIOR_SLIDERS } };
  }
}

/**
 * Build agent metadata JSON string from summary + sliders.
 * Only includes sliders key if there are non-default values.
 */
export function buildAgentMetadata(summary: string, sliders: BehaviorSliders): string {
  const obj: Record<string, unknown> = {};
  if (summary.trim()) obj.summary = summary.trim();
  const sparse = serializeSliders(sliders);
  if (Object.keys(sparse).length > 0) obj.sliders = sparse;
  return Object.keys(obj).length > 0 ? JSON.stringify(obj) : "";
}

// Re-export defaults for convenience
export { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";
