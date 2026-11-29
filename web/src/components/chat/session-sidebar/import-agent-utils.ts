/**
 * Utilitários para importar agentes a partir de arquivos .md ou .json.
 *
 * Extraídos do AgentHeaderActions para viabilizar testes unitários
 * sem depender de componentes React.
 */
import { importAgentFromMarkdown } from "@/lib/agentMarkdown";
import { DEFAULT_BEHAVIOR_SLIDERS, buildAgentMetadata } from "@/lib/behaviorSliders";
import type { CreateAgentRequest } from "@shadow/shared";

const VALID_TONES: readonly string[] = ["formal", "profissional", "equilibrado", "casual", "brincalhao"];
const VALID_MEMORY_POLICIES: readonly string[] = ["full", "recent", "none"];

/** Valida se o valor é um tone válido */
function validTone(v?: string): CreateAgentRequest["tone"] {
  return v && VALID_TONES.includes(v) ? (v as CreateAgentRequest["tone"]) : undefined;
}

/** Valida se o valor é uma memoryPolicy válida */
function validMemoryPolicy(v?: string): CreateAgentRequest["memoryPolicy"] | undefined {
  return v && VALID_MEMORY_POLICIES.includes(v) ? (v as CreateAgentRequest["memoryPolicy"]) : undefined;
}

/** Formato de export JSON de um agente HubAI */
export interface AgentExport {
  _type: string;
  agent: {
    name: string;
    role: string;
    emoji?: string;
    avatar?: string;
    tone?: string;
    behavior?: string;
    skillSlugs?: string[];
    memoryPolicy?: string;
    metadata?: string;
  };
}

/** Resultado do parsing de import — sucesso ou erro tipado */
export type ImportResult =
  | { ok: true; request: CreateAgentRequest }
  | { ok: false; error: "invalid-json-format" | "parse-error" | "generic-error"; message: string };

/**
 * Detecta se o conteúdo é Markdown (frontmatter) ou JSON.
 * Retorna true se for Markdown.
 */
export function isMarkdownImport(fileName: string, content: string): boolean {
  return fileName.toLowerCase().endsWith(".md") || content.trimStart().startsWith("---");
}

/**
 * Parseia um arquivo Markdown de agente e retorna CreateAgentRequest.
 */
export function parseMarkdownAgent(text: string): CreateAgentRequest {
  const data = importAgentFromMarkdown(text);
  const mergedSliders = { ...DEFAULT_BEHAVIOR_SLIDERS, ...data.sliders };
  const metadata = buildAgentMetadata(data.summary || "", mergedSliders);
  return {
    name: data.name,
    role: data.role,
    emoji: data.emoji,
    avatar: data.avatar,
    tone: validTone(data.tone),
    behavior: data.behavior,
    skillSlugs: data.skillSlugs,
    memoryPolicy: validMemoryPolicy(data.memoryPolicy),
    metadata: metadata || undefined,
  };
}

/**
 * Parseia e valida um arquivo JSON de export de agente.
 */
export function parseJsonAgent(text: string): ImportResult {
  let data: AgentExport;
  try {
    data = JSON.parse(text) as AgentExport;
  } catch {
    return { ok: false, error: "parse-error", message: "Arquivo inválido — formato não reconhecido" };
  }

  if (data._type !== "shadow-agent-export" || !data.agent?.name) {
    return {
      ok: false,
      error: "invalid-json-format",
      message: "Arquivo inválido — não é um export de agente Shadow",
    };
  }

  return {
    ok: true,
    request: {
      name: data.agent.name,
      role: data.agent.role,
      emoji: data.agent.emoji,
      avatar: data.agent.avatar,
      tone: validTone(data.agent.tone),
      behavior: data.agent.behavior,
      skillSlugs: data.agent.skillSlugs,
      memoryPolicy: validMemoryPolicy(data.agent.memoryPolicy),
      metadata: data.agent.metadata,
    },
  };
}

/**
 * Classifica um erro de import para mensagem amigável ao usuário.
 */
export function classifyImportError(err: unknown): string {
  if (err instanceof SyntaxError) {
    return "Arquivo inválido — formato não reconhecido";
  }
  return "Falha ao importar agente";
}
