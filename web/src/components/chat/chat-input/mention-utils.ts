/**
 * Utilitários de parsing e expansão de @mentions para o ChatInput.
 *
 * O popover "@" é exclusivo para agentes. Mentions tipadas (@tool:, @file:, @folder:)
 * são inseridos programaticamente pelo popover "/" ou pela Command Palette.
 *
 * Detecção (usado pelo popover):
 * - Nível 1 (top): @query → busca agentes disponíveis
 * - Nível 2 (tool-detail): @tool:serverKey/toolQuery → busca tools de um servidor
 *
 * Expansão (no submit, antes de enviar ao LLM):
 * - @file:path   → conteúdo do arquivo é carregado e prepended
 * - @folder:path → substituído pelo caminho absoluto da pasta
 * - @agent:, @skill:, @mcp:, @tool: → passam direto para o LLM (tags cruas)
 *
 * @module chat-input/mention-utils
 */

// ─── Tipos ───────────────────────────────────────────────────────

/**
 * Contexto do @ mention ativo.
 *
 * mode === 'top': nível 1 — busca agentes disponíveis
 * mode === 'tool-detail': nível 2 — busca tools de um servidor específico
 */
export type MentionContext =
  | { mode: "top"; query: string; start: number }
  | { mode: "tool-detail"; serverKey: string; serverUrl: string; toolQuery: string; start: number };

// ─── Detecção de @ mention ──────────────────────────────────────

/**
 * Detecta o contexto de mention ativo no texto antes do cursor.
 *
 * Dois modos:
 * - tool-detail: "@tool:serverKey/toolQuery" → busca tools do servidor
 * - top:         "@query"                    → busca agentes disponíveis
 *
 * @returns MentionContext se encontrado, null caso contrário
 */
export function detectMention(text: string, cursor: number): MentionContext | null {
  const textBefore = text.slice(0, cursor);

  // Nível 2: @tool:serverKey/toolQuery
  // [^/\n]+ captura qualquer char exceto "/" e newline — suporta espaços em server keys
  const detailRe = /@tool:([^/\n]+)\/([\w./\\-]*)$/;
  const detailMatch = detailRe.exec(textBefore);
  if (detailMatch) {
    return {
      mode: "tool-detail",
      serverKey: detailMatch[1],
      serverUrl: "", // resolvido a partir de mcpServers no useEffect
      toolQuery: detailMatch[2],
      start: textBefore.length - detailMatch[0].length,
    };
  }

  // Nível 1: @query — exige início de string ou whitespace antes do @
  // para não disparar em e-mails (teste@dominio.com) ou handles colados.
  const topRe = /(^|(?<=\s))@([\w./\\-]*)$/;
  const topMatch = topRe.exec(textBefore);
  if (!topMatch) return null;
  return {
    mode: "top",
    query: topMatch[2],
    start: textBefore.length - topMatch[0].length + (topMatch[1] ? topMatch[1].length : 0),
  };
}

// ─── Expansão de mentions no submit ─────────────────────────────

/** Expande @file:path — busca conteúdo do arquivo via API. */
async function expandFileMention(
  value: string,
  fullMatch: string,
  workingDirectory: string,
  contextParts: string[],
  fetchFn: typeof fetch,
): Promise<string | null> {
  try {
    const res = await fetchFn(
      `/api/files/content?dir=${encodeURIComponent(workingDirectory)}&path=${encodeURIComponent(value)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: string; error?: string };
    if (!data.content) return null;
    contextParts.push(`<arquivo path="${value}">\n${data.content}\n</arquivo>`);
    return fullMatch;
  } catch {
    return null; // Silencioso — mention não pôde ser expandida
  }
}

/**
 * Expande @mentions no texto antes de enviar.
 *
 * Mentions que passam direto (o LLM recebe a tag crua):
 * - @agent:Name              → mantido como está
 * - @skill:Skill Name        → mantido como está
 * - @mcp:server-key          → mantido como está
 * - @tool:server-key         → mantido como está
 * - @tool:server-key/tool    → mantido como está
 *
 * Mentions que são expandidas:
 * - @file:path               → conteúdo do arquivo (prepended)
 * - @folder:path             → substituído pelo caminho absoluto da pasta
 *
 * @param text - Texto com mentions
 * @param workingDirectory - Diretório de trabalho atual (para busca de arquivos)
 * @param _serverMap - (não utilizado — mantido para compatibilidade de API)
 * @param fetchFn - Função fetch (default: global fetch) — injetável para testes
 * @param _knownSkillNames - (não utilizado — mantido para compatibilidade de API)
 */
export async function expandMentions(
  text: string,
  workingDirectory: string | null,
  _serverMap: Record<string, string>,
  fetchFn: typeof fetch = fetch,
  _knownSkillNames?: string[],
): Promise<string> {
  const contextParts: string[] = [];
  let cleaned = text;

  // Só @file: e @folder: são expandidos — o resto passa direto pro LLM
  // Supports both quoted (@file:"path with spaces") and unquoted (@file:path)
  const expandableRegex = /@(file|folder):(?:"([^"]+)"|([^\s]+))/g;
  const matches = [...text.matchAll(expandableRegex)];

  await Promise.all(
    matches.map(async (match) => {
      const [fullMatch, type, quotedValue, unquotedValue] = match;
      const value = quotedValue || unquotedValue;

      if (type === "folder" && workingDirectory) {
        // Caminho absoluto intencional: o LLM já conhece o workingDirectory via system prompt.
        // Normaliza separadores duplicados para evitar paths malformados.
        const absPath = `${workingDirectory}/${value}`.replaceAll(/\/+/g, "/");
        cleaned = cleaned.replaceAll(fullMatch, absPath);
      } else if (type === "file" && workingDirectory) {
        const toRemove = await expandFileMention(value, fullMatch, workingDirectory, contextParts, fetchFn);
        if (toRemove) cleaned = cleaned.replaceAll(toRemove, "");
      }
    }),
  );

  // Limpa espaços extras (somente espaços horizontais, preserva \n) deixados
  // pela remoção das mentions expandidas
  cleaned = cleaned.replaceAll(/ {2,}/g, " ").trim();

  if (contextParts.length === 0 && cleaned === text) return text;
  if (contextParts.length === 0) return cleaned;
  return cleaned
    ? contextParts.join("\n\n") + "\n\n" + cleaned
    : contextParts.join("\n\n");
}
