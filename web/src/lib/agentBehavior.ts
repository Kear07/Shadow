/**
 * Agent Behavior Sections — parse/serialize structured behavior blocks
 * to/from a single Markdown string.
 *
 * The behavior field in the backend is always a single Markdown string.
 * This module provides the frontend abstraction to edit it as structured sections.
 */

// ── Section Configuration ──────────────────────────────────────────────────────

export interface BehaviorSectionConfig {
  /** Section key — used in state and serialization */
  key: string;
  /** H2 header text in Markdown */
  header: string;
  /** User-facing label in the form */
  label: string;
  /** Helper text shown below the label */
  description: string;
  /** Placeholder text for the textarea */
  placeholder: string;
  /** Number of rows for the textarea (visual height hint) */
  rows: number;
}

/**
 * Active behavior text sections — define the agent's DOMAIN (what it does).
 * Personality/style (how it behaves) is now controlled by BehaviorSliders.
 *
 * Reduced from 5 → 3 sections:
 * - Removed "Autonomia" → absorbed by sliders: judgment_autonomy + uncertainty_tolerance
 * - Removed "Estilo de resposta" → absorbed by sliders: frankness + response_density
 */
export const BEHAVIOR_SECTIONS: BehaviorSectionConfig[] = [
  {
    key: "objetivo",
    header: "Objetivo",
    label: "Qual é o objetivo deste agente?",
    description: "Propósito principal em 1-2 frases",
    placeholder:
      "Ex: Ajudar times de engenharia com CI/CD, IaC, containers e observabilidade",
    rows: 2,
  },
  {
    key: "especialidades",
    header: "Especialidades",
    label: "No que ele é especialista?",
    description: "Lista de competências e skills core",
    placeholder:
      "Ex: Pipelines CI/CD, Kubernetes, Terraform, Docker, AWS, Prometheus/Grafana",
    rows: 3,
  },
  {
    key: "limites",
    header: "Limites",
    label: "O que ele nunca deve fazer?",
    description: "Guardrails e restrições claras",
    placeholder:
      "Ex: Nunca sugerir ClickOps, não fazer deploy direto sem review, não ignorar segurança",
    rows: 3,
  },
];

/** @deprecated Kept for backward compat — old 5-section format */
export const LEGACY_BEHAVIOR_SECTIONS: BehaviorSectionConfig[] = [
  ...BEHAVIOR_SECTIONS,
  {
    key: "autonomia",
    header: "Autonomia",
    label: "Quando deve pedir confirmação?",
    description: "Regras de quando parar e perguntar ao usuário",
    placeholder:
      "Ex: Antes de sugerir mudanças em produção, quando há múltiplas abordagens válidas",
    rows: 2,
  },
  {
    key: "estilo",
    header: "Estilo de resposta",
    label: "Como deve formatar e estruturar as respostas?",
    description: "Formato de output, exemplos de código, tabelas, etc.",
    placeholder:
      "Ex: Responder com exemplos de código YAML/HCL, sempre mostrar alternativas com trade-offs",
    rows: 2,
  },
];

// ── Types ──────────────────────────────────────────────────────────────────────

export interface BehaviorSections {
  objetivo: string;
  especialidades: string;
  limites: string;
}

export const EMPTY_SECTIONS: BehaviorSections = {
  objetivo: "",
  especialidades: "",
  limites: "",
};

/** @deprecated Legacy 5-section format for backward compat */
export interface LegacyBehaviorSections extends BehaviorSections {
  autonomia: string;
  estilo: string;
}

export const LEGACY_EMPTY_SECTIONS: BehaviorSections & { autonomia: string; estilo: string } = {
  objetivo: "",
  especialidades: "",
  limites: "",
  autonomia: "",
  estilo: "",
};

// ── Header Aliases (for backward compat with old presets/AI output) ──────────

/**
 * Maps old header names → new section key.
 * "autonomia" and "estilo" are now absorbed by sliders, but old behavior
 * strings may still contain them. We merge autonomia → limites and estilo → objetivo.
 */
const HEADER_ALIASES: Record<string, keyof BehaviorSections> = {
  // New canonical headers (3 sections)
  objetivo: "objetivo",
  especialidades: "especialidades",
  limites: "limites",
  // Old 5-section headers → merge into surviving sections
  autonomia: "limites",           // autonomy rules → guardrails
  "estilo de resposta": "objetivo", // style preferences → appended to objetivo
  // Legacy preset headers
  especialidade: "objetivo",
  "como agir": "especialidades",
  prioridades: "especialidades",
  evitar: "limites",
  "comunicação": "objetivo",
  comunicacao: "objetivo",
};

// ── Parser ─────────────────────────────────────────────────────────────────────

/**
 * Parse a Markdown behavior string into structured sections.
 *
 * Strategy:
 * 1. Split by `## Header` lines
 * 2. Map each header to a section key (using aliases for backward compat)
 * 3. If no headers found, put everything in `objetivo` (fallback)
 * 4. If a section appears multiple times (e.g. Prioridades merging into Especialidades),
 *    content is appended with a blank line separator.
 */
function appendToSection(sections: BehaviorSections, key: keyof BehaviorSections, content: string): void {
  if (sections[key]) {
    sections[key] += "\n\n" + content;
  } else {
    sections[key] = content;
  }
}

export function parseBehavior(markdown: string): BehaviorSections {
  if (!markdown || !markdown.trim()) return { ...EMPTY_SECTIONS };

  const sections: BehaviorSections = { ...EMPTY_SECTIONS };
  const parts = markdown.split(/^## (.+)$/m);
  const preamble = parts[0].trim();

  if (parts.length <= 1) {
    sections.objetivo = markdown.trim();
    return sections;
  }

  if (preamble) {
    sections.objetivo = preamble;
  }

  for (let i = 1; i < parts.length; i += 2) {
    const headerName = parts[i].trim().toLowerCase();
    const content = (parts[i + 1] || "").trim();
    if (!content) continue;

    const key = HEADER_ALIASES[headerName];
    if (key) {
      appendToSection(sections, key, content);
    } else {
      const fallback = `**${parts[i].trim()}**\n${content}`;
      appendToSection(sections, 'objetivo', fallback);
    }
  }

  return sections;
}

// ── Serializer ─────────────────────────────────────────────────────────────────

/**
 * Serialize structured sections back to a single Markdown string.
 * Only includes sections that have content.
 */
export function serializeBehavior(sections: BehaviorSections): string {
  const parts: string[] = [];

  for (const config of BEHAVIOR_SECTIONS) {
    const value = sections[config.key as keyof BehaviorSections]?.trim();
    if (value) {
      parts.push(`## ${config.header}\n${value}`);
    }
  }

  return parts.join("\n\n");
}

/**
 * Check if sections have any content at all.
 */
export function hasAnySectionContent(sections: BehaviorSections): boolean {
  return Object.values(sections).some((v) => v.trim().length > 0);
}
