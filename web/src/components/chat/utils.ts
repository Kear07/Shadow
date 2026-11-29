/**
 * Utilitários compartilhados entre os componentes de chat.
 */

/**
 * Converte newlines simples em hard breaks do markdown para mensagens do user.
 *
 * Problema: em markdown padrão (e GFM), um `\n` simples é tratado como soft
 * break e NÃO gera quebra de linha visual. Múltiplas linhas vazias consecutivas
 * são colapsadas em um único paragraph break. O user espera que Enter = quebra
 * de linha (como num textarea normal). Mensagens do assistant não precisam
 * disso porque o LLM já formata com `\n\n` e markdown correto.
 *
 * Estratégia:
 * - Preserva code blocks (```) intactos (newlines dentro de code são literais)
 *   incluindo fences sem fechamento (tratados como code até o fim do texto)
 * - Converte `\n` simples (fora de code blocks) em `  \n` (hard break markdown)
 * - Converte linhas vazias em `\u00A0  \n` (non-breaking space + hard break)
 *   para evitar colapso de múltiplas blank lines pelo parser markdown
 * - Preserva linhas que já terminam com 2+ espaços (hard breaks existentes)
 */
/** Append the appropriate line ending for a user-content line (outside code blocks). */
function appendUserLineEnding(result: string, line: string, isLast: boolean): string {
  if (line === "") {
    // Empty line: inject non-breaking space; add hard break unless last
    return isLast ? result + "\u00A0" : result + "\u00A0  \n";
  }
  if (isLast) return result + line;
  // Content line: add hard break unless line already has one
  return result + line + (line.endsWith("  ") ? "\n" : "  \n");
}

export function normalizeUserNewlines(content: string): string {
  if (!content?.includes("\n")) return content;

  const lines = content.split("\n");
  let inCodeBlock = false;
  let result = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isFenceLine = line.trimStart().startsWith("```");
    const isCodeContext = inCodeBlock || isFenceLine;
    const isLast = i === lines.length - 1;

    if (isCodeContext) {
      result += line;
      if (!isLast) result += "\n";
    } else {
      result = appendUserLineEnding(result, line, isLast);
    }

    if (isFenceLine) inCodeBlock = !inCodeBlock;
  }

  return result;
}

/**
 * Regex for structural markdown lines.
 * These lines should NOT receive hard breaks (`  \n`) before or after them,
 * because `\n` before/after a structural line is already semantically
 * correct in markdown (e.g., `text\n- item` → text followed by list).
 *
 * Matches:
 * - Headers: `# ...`, `## ...`, etc.
 * - Unordered list items: `- ...`, `* ...`, `+ ...`
 * - Ordered list items: `1. ...`, `2) ...`
 * - Blockquotes: `> ...`
 * - Table rows: `| ...`
 * - Table separators: `|---`, `:---:`
 * - Horizontal rules: `---`, `***`, `___` (3+ chars)
 * - HTML-like tags: `<details>`, `<summary>`, etc.
 */
/** Individual regex patterns for GFM structural line types (each is simpler than the threshold) */
const STRUCTURAL_LINE_TESTS: RegExp[] = [
  /^\s{0,3}#{1,6}\s/,          // ATX headings
  /^\s{0,3}[-*+]\s/,           // Unordered list items
  /^\s{0,3}\d+[.)]\s/,         // Ordered list items
  /^\s{0,3}>\s?/,              // Block quotes
  /^\s{0,3}\|./,               // Table rows
  /^\s{0,3}:[-:]{3,}/,         // Table alignment
  /^\s{0,3}---+/,              // Horizontal rule (dashes)
  /^\s{0,3}___+/,              // Horizontal rule (underscores)
  /^\s{0,3}\*\*\*+/,           // Horizontal rule (asterisks)
  /^\s{0,3}<\/?[a-zA-Z]/,      // HTML-like tags
];

function isStructuralLine(line: string): boolean {
  return STRUCTURAL_LINE_TESTS.some((re) => re.test(line));
}

/**
 * Converts single newlines into markdown hard breaks for assistant messages.
 *
 * Problem: LLMs frequently emit single `\n` between text lines, but GFM
 * treats single `\n` as a soft break (visually ignored). This causes
 * paragraphs that should have line breaks to appear collapsed into one line.
 *
 * Differences from normalizeUserNewlines():
 * - Does NOT force hard breaks before/after structural lines (headers, lists, tables)
 * - Does NOT inject `\u00A0` on empty lines (preserves natural paragraph breaks)
 * - Preserves code blocks intact
 * - Only adds hard breaks between flowing prose lines
 */
/** Determine the line ending for a non-code, non-empty assistant line. */
function resolveAssistantLineEnding(
  line: string,
  nextLine: string | undefined,
): string {
  if (nextLine === undefined) return ""; // last line, no separator
  const nextIsEmpty = nextLine === "";
  const nextIsStructural = !nextIsEmpty && isStructuralLine(nextLine);
  const nextIsFence = nextLine.trimStart().startsWith("```");
  const lineIsStructural = isStructuralLine(line);

  if (lineIsStructural || nextIsEmpty || nextIsStructural || nextIsFence) return "\n";
  if (line.endsWith("  ")) return "\n";
  return "  \n";
}

export function normalizeAssistantNewlines(content: string): string {
  if (!content?.includes("\n")) return content;

  const lines = content.split("\n");
  let inCodeBlock = false;
  let result = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isFenceLine = line.trimStart().startsWith("```");
    const isCodeContext = inCodeBlock || isFenceLine;
    const isLast = i === lines.length - 1;

    result += line;

    if (isCodeContext || line === "") {
      if (!isLast) result += "\n";
    } else {
      result += resolveAssistantLineEnding(line, isLast ? undefined : lines[i + 1]);
    }

    if (isFenceLine) inCodeBlock = !inCodeBlock;
  }

  return result;
}

/**
 * Normaliza o nome da tool removendo prefixo de servidor MCP.
 * Ex: "plans.suggest_plugin" → "suggest_plugin", "memory_save" → "memory_save", "bash" → "bash"
 * Formato MCP: "serverName.toolName" — extraímos só o toolName (sufixo após o '.').
 */
export function normalizeToolName(toolName: string): string {
  if (toolName == null) return "unknown";
  const dotIdx = toolName.indexOf(".");
  if (dotIdx > 0) return toolName.slice(dotIdx + 1);
  return toolName;
}

/**
 * Sanitiza conteúdo de streaming removendo blocos técnicos (actions, JSON de ações)
 * que não devem ser exibidos ao usuário durante o streaming em tempo real.
 *
 * Performance: usa cache de última entrada/saída com fast-path para streaming
 * append-only. Durante streaming normal (texto sem blocos de ação), os regex
 * pesados são completamente pulados — só rodam quando chars de trigger
 * (backtick ou colchete+chave) aparecem no conteúdo novo.
 */

// Hoisted regex — criados uma vez, reutilizados em todas as chamadas
const RE_PARTIAL_BLOCK = /```(?:[Aa]ctions|json)\s?\n?[^`]*$/;
const RE_PARTIAL_JSON = /\[\s*\{\s*"type"\s*:\s*"[a-z_]+"[\s\S]*$/;
const RE_CLOSED_JSON = /\}\s*\]\s*$/;
const RE_TRIPLE_NEWLINE = /\n{3,}/g;

// Chars que podem iniciar um bloco de ação — presença nos chars novos
// força re-avaliação completa dos regex
const TRIGGER_CHARS = new Set(["`", "[", "{"]);

const ACTIONS_SUFFIX = "\n\n*Preparando ações...*";

// Module-level cache (1-entry, last-in/last-out)
let _lastInput = "";
let _lastOutput = "";
// Flag: o último resultado teve blocos removidos (suffix de "Preparando ações")
let _lastWasSanitized = false;

/** Executa os regex de sanitização e retorna o resultado. */
function runSanitize(text: string): string {
  let result = text;

  // Detectar bloco ```actions ou ```json aberto mas não fechado (streaming parcial)
  const partialBlockMatch = RE_PARTIAL_BLOCK.exec(result);
  if (partialBlockMatch) {
    const blockContent = partialBlockMatch[0];
    const backtickCount = (blockContent.match(/```/g) || []).length;
    if (backtickCount === 1) {
      result = result.slice(0, partialBlockMatch.index ?? 0).trimEnd();
      if (result.length > 0) {
        result += ACTIONS_SUFFIX;
      }
    }
  }

  // Detectar início de JSON parcial que parece ser ações
  const partialJsonMatch = RE_PARTIAL_JSON.exec(result);
  if (partialJsonMatch) {
    const fragment = partialJsonMatch[0];
    if (!RE_CLOSED_JSON.test(fragment)) {
      result = result.slice(0, partialJsonMatch.index ?? 0).trimEnd();
      if (result.length > 0) {
        result += ACTIONS_SUFFIX;
      }
    }
  }

  result = result.replaceAll(RE_TRIPLE_NEWLINE, "\n\n").trim();
  return result;
}

export function sanitizeStreamContent(text: string): string {
  if (!text) return text;

  // Fast path: input idêntico ao anterior — retorna cache direto
  if (text === _lastInput) return _lastOutput;

  // Fast path: append-only (streaming cresce monotonicamente)
  // Se o texto novo começa com o input anterior, só os chars novos importam.
  // Se nenhum char novo contém trigger chars E o resultado anterior não
  // estava sanitizado (sem blocos parciais ativos), podemos pular os regex.
  if (
    _lastInput.length > 0 &&
    text.length > _lastInput.length &&
    text.startsWith(_lastInput) &&
    !_lastWasSanitized
  ) {
    const newChars = text.slice(_lastInput.length);
    let hasTrigger = false;
    for (let i = 0; i < newChars.length; i++) {
      if (TRIGGER_CHARS.has(newChars[i])) {
        hasTrigger = true;
        break;
      }
    }
    if (!hasTrigger) {
      // Nenhum trigger — resultado é texto original com newlines colapsadas + trim
      const output = text.replaceAll(RE_TRIPLE_NEWLINE, "\n\n").trim();
      _lastInput = text;
      _lastOutput = output;
      // _lastWasSanitized permanece false
      return output;
    }
  }

  // Full path: roda todos os regex
  const output = runSanitize(text);
  _lastInput = text;
  _lastOutput = output;
  _lastWasSanitized = output.endsWith(ACTIONS_SUFFIX);
  return output;
}

/**
 * Reseta o cache interno de sanitizeStreamContent.
 * Usado em testes para garantir isolamento entre test cases.
 * @internal
 */
export function _resetSanitizeCache(): void {
  _lastInput = "";
  _lastOutput = "";
  _lastWasSanitized = false;
}

/** Mapeamento de tipo de ação para label em português */
export const actionLabels: Record<string, string> = {
  // Ferramentas built-in do Wolf
  bash: "Comando Executado",
  shell: "Comando Executado",
  read: "Arquivo Lido",
  write: "Arquivo Escrito",
  edit: "Arquivo Editado",
  grep: "Busca no Código",
  glob: "Busca de Arquivos",
  webfetch: "Acesso Web",
  todowrite: "Lista de Tarefas",
  task: "Sub-agente",
  question: "Pergunta",

  // Ações genéricas de MCP tools
  read_file: "Arquivo Lido",
  write_file: "Arquivo Escrito",
  edit_file: "Arquivo Editado",
  list_directory: "Diretório Listado",
  search_files: "Busca Realizada",
  execute_command: "Comando Executado",
  web_search: "Busca na Web",
  fetch_url: "URL Acessada",
  create_file: "Arquivo Criado",
  delete_file: "Arquivo Deletado",
  move_file: "Arquivo Movido",
  copy_file: "Arquivo Copiado",
  git_status: "Git Status",
  git_commit: "Git Commit",
  git_push: "Git Push",
  git_pull: "Git Pull",
  git_diff: "Git Diff",
  run_tests: "Testes Executados",
  install_package: "Pacote Instalado",
  lint_code: "Lint Executado",
  format_code: "Código Formatado",

  // Ferramentas MCP do Orchestrator — Task
  create_task: "Criar Tarefa",
  update_task: "Atualizar Tarefa",
  get_task: "Consultar Tarefa",
  list_tasks: "Listar Tarefas",
  delete_task: "Deletar Tarefa",
  dispatch_task: "Despachar Tarefa",
  pause_task: "Pausar Tarefa",
  resume_task: "Retomar Tarefa",
  cancel_task: "Cancelar Tarefa",
  retry_task: "Retentar Tarefa",
  bulk_create_tasks: "Criar Tarefas em Lote",
  get_task_result: "Resultado da Tarefa",

  // Ferramentas MCP do Orchestrator — Goal
  create_goal: "Criar Goal",
  update_goal: "Atualizar Goal",
  get_goal: "Consultar Goal",
  list_goals: "Listar Goals",
  configure_project: "Configurar Projeto",

  // Ferramentas MCP do Orchestrator — Agent
  list_running_agents: "Listar Agentes",
  send_message_to_agent: "Mensagem ao Agente",
  stop_agent: "Parar Agente",
  get_agent_status: "Status do Agente",
  get_agent_logs: "Logs do Agente",

  // Ferramentas MCP do Orchestrator — Orchestrator
  get_orchestrator_status: "Status do Orquestrador",
  start_orchestrator: "Iniciar Orquestrador",
  stop_orchestrator: "Parar Orquestrador",
  pause_orchestrator: "Pausar Orquestrador",
  resume_orchestrator: "Retomar Orquestrador",
  get_cost_summary: "Resumo de Custos",
  get_orchestrator_config: "Config do Orquestrador",

  // Ferramentas MCP do Orchestrator — Management
  manage_agent_profiles: "Gerenciar Perfis",
  manage_settings: "Gerenciar Configurações",
  manage_task_templates: "Gerenciar Templates",

  // Ferramentas MCP do Orchestrator — Git / System
  sync_project_git: "Sincronizar Git",
  reset_system: "Resetar Sistema",

  // Ferramentas de plano/spec (MCP ghost)
  plans: "Plano",

  // Ferramentas de memória (MCP ghost)
  memory_save: "Memória Salva",
  memory_search: "Busca na Memória",
  memory_list: "Memórias Listadas",

  // Sugestão de plugin
  suggest_plugin: "Sugestão de Plugin",
  suggest_skill: "Sugestão de Skill",
};

// ─── Tool Summary (descrição funcional de 1 linha) ─────────────────

/** Helper: extrai basename de um path */
function basename(filePath: string): string {
  // Handle both Unix (/) and Windows (\) path separators
  return filePath.split(/[\\/]/).pop() || filePath;
}

/** Helper: trunca texto adicionando "…" */
function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + "…" : text;
}

/**
 * Gera uma descrição funcional de um tool step — usada como label
 * principal nos ToolPills e nos resumos de streaming.
 *
 * O objetivo é que o usuário entenda **o que o agente está fazendo**
 * sem precisar expandir os detalhes do tool call.
 *
 * Exemplos:
 *   "Lendo arquivo StreamingBubble.tsx"
 *   "Buscando 'registerPhase' em arquivos *.ts"
 *   "Executando git diff --stat"
 *   "Editando arquivo globals.css"
 */
// ── Constant maps for getToolSummary (hoisted to module scope to avoid re-allocation) ──

const BASH_VERB_MAP: Record<string, string> = {
  ls: "Listando arquivos no diretório",
  cat: "Lendo conteúdo de arquivo",
  head: "Lendo início de arquivo",
  tail: "Lendo final de arquivo",
  wc: "Contando linhas/palavras",
  find: "Buscando arquivos no sistema",
  grep: "Buscando texto no sistema",
  sed: "Processando texto com sed",
  awk: "Processando texto com awk",
  cd: "Navegando para diretório",
  mkdir: "Criando diretório",
  rm: "Removendo arquivo",
  trash: "Movendo para lixeira",
  cp: "Copiando arquivo",
  mv: "Movendo arquivo",
  git: "Executando comando git",
  npm: "Executando comando npm",
  npx: "Executando pacote com npx",
  yarn: "Executando yarn",
  pnpm: "Executando pnpm",
  node: "Executando script Node.js",
  tsx: "Executando TypeScript",
  python3: "Executando script Python",
  python: "Executando script Python",
  pip: "Gerenciando pacote Python",
  pip3: "Gerenciando pacote Python",
  brew: "Gerenciando pacote via Homebrew",
  curl: "Fazendo requisição HTTP",
  wget: "Baixando arquivo",
  docker: "Executando comando Docker",
  "docker-compose": "Executando Docker Compose",
  kubectl: "Executando comando Kubernetes",
  terraform: "Executando Terraform",
  terragrunt: "Executando Terragrunt",
  make: "Executando Makefile",
  echo: "Imprimindo saída",
  jq: "Processando JSON",
  ssh: "Conectando via SSH",
  scp: "Copiando via SSH",
  rsync: "Sincronizando arquivos",
  tar: "Compactando/extraindo arquivo",
  unzip: "Extraindo arquivo ZIP",
  go: "Executando comando Go",
  cargo: "Executando Cargo (Rust)",
};

const PLANS_ACTION_MAP: Record<string, string> = {
  create: "Criando plano",
  update: "Atualizando plano",
  get: "Consultando plano",
  list: "Listando planos salvos",
  delete: "Removendo plano",
};

const MEMORY_TYPE_LABELS: Record<string, string> = {
  fact: "fato",
  decision: "decisão",
  preference: "preferência",
  observation: "observação",
};

const BROWSER_ACTIONS: Record<string, string> = {
  navigate: "Navegando para página",
  click: "Clicando em elemento",
  type: "Digitando texto",
  fill_form: "Preenchendo formulário",
  snapshot: "Capturando estado da página",
  take_screenshot: "Tirando screenshot",
  evaluate: "Executando JavaScript na página",
  press_key: "Pressionando tecla",
  select_option: "Selecionando opção",
  hover: "Passando mouse sobre elemento",
  wait_for: "Aguardando elemento na página",
  close: "Fechando navegador",
  navigate_back: "Voltando página anterior",
  tabs: "Gerenciando abas do navegador",
  network_requests: "Listando requisições de rede",
  console_messages: "Lendo console do navegador",
  file_upload: "Enviando arquivo",
  drag: "Arrastando elemento",
  resize: "Redimensionando janela",
  install: "Instalando navegador",
  run_code: "Executando código Playwright",
};

const HITMAKER_ACTIONS: Record<string, string> = {
  list_components: "Listando componentes SDUI disponíveis",
  get_component_schema: "Consultando schema de componente",
  get_component_docs: "Lendo documentação de componente",
  list_component_docs: "Listando docs de componentes",
  list_executors: "Listando executors disponíveis",
  get_executor_schema: "Consultando schema de executor",
  validate_hit: "Validando projeto .hit",
  preview_hit: "Gerando preview do .hit",
  compile_hit: "Compilando projeto .hit",
  save_hit_file: "Salvando arquivo .hit",
  read_hit_file: "Lendo arquivo .hit",
  clear_preview: "Limpando preview",
  list_hit_projects: "Listando projetos .hit",
  list_icons: "Listando ícones disponíveis",
  list_images: "Listando imagens disponíveis",
  get_screen_generation_prompt: "Carregando prompt de geração de telas",
};

/** Safely extract a string from an unknown value (guards against non-string args from MCP tools). */
function safeStr(val: unknown): string | undefined {
  return typeof val === "string" ? val : undefined;
}

// ── Individual tool summary handlers (extracted to reduce cognitive complexity) ──

type ToolSummaryHandler = (args: Record<string, unknown>, toolName: string) => string | null;

function summarizeBash(args: Record<string, unknown>): string | null {
  if (args.description && typeof args.description === "string") return args.description;
  const cmd = typeof args.command === "string" ? args.command : "";
  if (!cmd) return "Executando comando no terminal";
  const trimmed = cmd.trim();
  const first = trimmed.split(/\s+/)[0]?.replace(/^.*\//, "");
  if (first && BASH_VERB_MAP[first]) return BASH_VERB_MAP[first];
  if (trimmed.length <= 60) return `Executando: ${trimmed}`;
  return "Executando comando no terminal";
}

function summarizeRead(args: Record<string, unknown>): string | null {
  const filePath = safeStr(args.filePath) || safeStr(args.path) || safeStr(args.file);
  return filePath ? `Lendo arquivo ${basename(filePath)}` : "Lendo arquivo";
}

function summarizeWrite(args: Record<string, unknown>): string | null {
  const filePath = safeStr(args.filePath) || safeStr(args.path) || safeStr(args.file);
  return filePath ? `Salvando arquivo ${basename(filePath)}` : "Salvando novo arquivo";
}

function summarizeEdit(args: Record<string, unknown>): string | null {
  const filePath = safeStr(args.filePath) || safeStr(args.path) || safeStr(args.file);
  return filePath ? `Editando arquivo ${basename(filePath)}` : "Editando arquivo";
}

function summarizeGrep(args: Record<string, unknown>): string | null {
  const pattern = safeStr(args.pattern);
  if (!pattern) return "Buscando padrão no código";
  const p = truncate(pattern, 25);
  const parts = [`Buscando '${p}'`];
  const include = safeStr(args.include);
  const path = safeStr(args.path);
  if (include) parts.push(`em arquivos ${include}`);
  else if (path) parts.push(`em ${basename(path)}`);
  else parts.push("no código");
  return parts.join(" ");
}

function summarizeGlob(args: Record<string, unknown>): string | null {
  const pattern = safeStr(args.pattern);
  if (!pattern) return "Listando arquivos no projeto";
  const parts = [`Buscando arquivos ${truncate(pattern, 30)}`];
  const path = safeStr(args.path);
  if (path) parts.push(`em ${basename(path)}`);
  return parts.join(" ");
}

function summarizeWebFetch(args: Record<string, unknown>): string | null {
  const url = safeStr(args.url);
  if (!url) return "Acessando página web";
  try {
    const u = new URL(url);
    const path = u.pathname !== "/" ? u.pathname.split("/").pop() : "";
    return path ? `Acessando ${u.hostname}/${path}` : `Acessando ${u.hostname}`;
  } catch {
    return "Acessando página web";
  }
}

function summarizeTask(args: Record<string, unknown>): string | null {
  const desc = safeStr(args.description);
  const type = safeStr(args.subagent_type);
  if (desc) return type ? `Sub-agente ${type}: ${truncate(desc, 40)}` : truncate(desc, 50);
  return type ? `Executando sub-agente ${type}` : "Executando sub-agente";
}

function summarizePlans(args: Record<string, unknown>): string | null {
  const action = safeStr(args.action);
  const title = safeStr(args.title);
  const verb = (action && PLANS_ACTION_MAP[action]) || "Gerenciando plano";
  return title ? `${verb}: ${truncate(title, 40)}` : verb;
}

function summarizeMemorySave(args: Record<string, unknown>): string | null {
  const content = safeStr(args.content);
  const type = safeStr(args.type);
  const typeLabel = type && MEMORY_TYPE_LABELS[type] ? ` (${MEMORY_TYPE_LABELS[type]})` : "";
  return content ? `Salvando na memória${typeLabel}: ${truncate(content, 35)}` : `Salvando na memória${typeLabel}`;
}

function summarizeMemorySearch(args: Record<string, unknown>): string | null {
  const query = safeStr(args.query);
  return query ? `Buscando na memória: '${truncate(query, 25)}'` : "Buscando na memória";
}

function summarizeMemoryList(args: Record<string, unknown>): string | null {
  const type = safeStr(args.type);
  return type ? `Listando memórias do tipo ${type}` : "Listando memórias recentes";
}

function summarizeTodo(args: Record<string, unknown>): string | null {
  if (!args.todos || !Array.isArray(args.todos)) return "Atualizando lista de tarefas";
  const todos = args.todos as Array<{ status?: string }>;
  const completed = todos.filter((t) => t.status === "completed").length;
  const pending = todos.filter((t) => t.status === "pending").length;
  const inProgress = todos.filter((t) => t.status === "in_progress").length;
  const parts: string[] = [];
  if (completed > 0) parts.push(`${completed} concluída${completed > 1 ? "s" : ""}`);
  if (inProgress > 0) parts.push(`${inProgress} em andamento`);
  if (pending > 0) parts.push(`${pending} pendente${pending > 1 ? "s" : ""}`);
  return `Atualizando lista de tarefas (${parts.join(", ")})`;
}

function summarizeQuestion(args: Record<string, unknown>): string | null {
  const header = safeStr(args.header);
  if (header) return `Perguntando: ${truncate(header, 40)}`;
  const q = safeStr(args.question);
  if (q) return `Perguntando: ${truncate(q, 40)}`;
  return "Aguardando resposta do usuário";
}

/** Map of normalized tool names → summary handler. Order doesn't matter — it's O(1) lookup. */
const TOOL_SUMMARY_HANDLERS: Record<string, ToolSummaryHandler> = {
  bash: summarizeBash,
  shell: summarizeBash,
  execute_command: summarizeBash,
  read: summarizeRead,
  read_file: summarizeRead,
  read_hit_file: summarizeRead,
  write: summarizeWrite,
  write_file: summarizeWrite,
  create_file: summarizeWrite,
  edit: summarizeEdit,
  edit_file: summarizeEdit,
  grep: summarizeGrep,
  search: summarizeGrep,
  search_files: summarizeGrep,
  glob: summarizeGlob,
  find_files: summarizeGlob,
  list_directory: summarizeGlob,
  webfetch: summarizeWebFetch,
  web_fetch: summarizeWebFetch,
  fetch_url: summarizeWebFetch,
  web_search: summarizeWebFetch,
  task: summarizeTask,
  subagent: summarizeTask,
  agent: summarizeTask,
  plans: summarizePlans,
  memory_save: summarizeMemorySave,
  memory_search: summarizeMemorySearch,
  memory_list: summarizeMemoryList,
  todowrite: summarizeTodo,
  todo_write: summarizeTodo,
  todo: summarizeTodo,
  question: summarizeQuestion,
};

/** Handle tool names with known prefixes (playwright__, plugin-, skill_) */
function summarizeByPrefix(toolName: string, args: Record<string, unknown>): string | null {
  if (toolName.startsWith("playwright__")) return summarizePlaywright(toolName, args);
  if (toolName.startsWith("plugin-hitmaker-preview__")) {
    const action = toolName.replace("plugin-hitmaker-preview__", "");
    return HITMAKER_ACTIONS[action] || `Hitmaker: ${action.replaceAll('_', " ")}`;
  }
  if (toolName.startsWith("skill_")) {
    return `Executando skill: ${toolName.replace("skill_", "").replaceAll('-', " ")}`;
  }
  return null;
}

/** Summarize playwright browser actions */
function summarizePlaywright(toolName: string, args: Record<string, unknown>): string {
  const action = toolName.replace("playwright__browser_", "");
  if (!BROWSER_ACTIONS[action]) return `Interagindo com navegador: ${action.replaceAll('_', " ")}`;
  if (action === "navigate" && typeof args.url === "string") {
    try { return `Navegando para ${new URL(args.url).hostname}`; } catch { /* fall through */ }
  }
  if (action === "take_screenshot") {
    const el = safeStr(args.element);
    return el ? `Tirando screenshot de ${truncate(el, 30)}` : "Tirando screenshot da página";
  }
  return BROWSER_ACTIONS[action];
}

/** Handle generic MCP tools with double-underscore separator */
function summarizeMcpFallback(toolName: string): string | null {
  const underscoreIdx = toolName.indexOf("__");
  if (underscoreIdx <= 0) return null;
  const server = toolName.slice(0, underscoreIdx);
  const mcpTool = toolName.slice(underscoreIdx + 2);
  const humanized = mcpTool.replaceAll('_', " ");
  const serverLabel = server.charAt(0).toUpperCase() + server.slice(1);
  return `${serverLabel}: ${humanized}`;
}

export function getToolSummary(
  toolName: string,
  args?: Record<string, unknown>,
): string | null {
  if (!args) return null;
  const name = normalizeToolName(toolName);

  // 1. Direct handler match by normalized name
  const handler = TOOL_SUMMARY_HANDLERS[name];
  if (handler) return handler(args, toolName);

  // 2. Prefix-based handlers (playwright, hitmaker, skill)
  const prefixResult = summarizeByPrefix(toolName, args);
  if (prefixResult) return prefixResult;

  // 3. Generic MCP fallback
  return summarizeMcpFallback(toolName);
}

// ─── Selector Dropdown helpers (MCP / Skills) ───────────────────────────

/** Threshold mínimo de itens para exibir barra de busca nos dropdowns */
export const SEARCH_THRESHOLD = 5;

/** Tipo mínimo de servidor MCP para filtragem (desacoplado do store) */
export interface ServerFilterItem {
  key: string;
  type: 'remote' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  enabled: boolean;
}

/**
 * Determines whether an MCP server is effectively enabled.
 * Logic: globally enabled AND not session-blocked (when per-session is active).
 */
export function isServerEffectivelyEnabled(
  server: { key: string; enabled: boolean },
  perSessionEnabled: boolean,
  sessionDisabled: string[],
): boolean {
  if (!server.enabled) return false; // global disabled takes precedence
  if (perSessionEnabled) return !sessionDisabled.includes(server.key);
  return true;
}

/**
 * Whether a skill is effectively enabled for the current session.
 * Logic: global enabled AND not session-blocked (when per-session is active).
 */
export function isSkillEffectivelyEnabled(
  skill: { slug: string; source: string; enabled: boolean },
  perSessionEnabled: boolean,
  sessionDisabled: string[],
): boolean {
  if (!skill.enabled) return false; // global disabled takes precedence
  if (perSessionEnabled) {
    const uniqueId = `${skill.source}:${skill.slug}`;
    return !sessionDisabled.includes(uniqueId);
  }
  return true;
}

/**
 * Filter MCP servers by search query.
 * Matches against: key, url, command (case-insensitive).
 * Returns all servers when query is empty.
 */
export function filterServers<T extends ServerFilterItem>(
  servers: T[],
  query: string,
): T[] {
  const q = query.toLowerCase().trim();
  if (!q) return servers;
  return servers.filter((s) => {
    const searchable = [
      s.key,
      s.url || "",
      s.command || "",
      ...(s.args || []),
    ]
      .join(" ")
      .toLowerCase();
    return searchable.includes(q);
  });
}

/** Tipo mínimo de skill para filtragem nos dropdowns */
export interface SkillFilterItemFull {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  source: string;
  sourceTool?: string;
}

/**
 * Filtra skills pela query de busca (dropdowns MCP/Skills).
 * Busca em: name, slug, description, sourceTool (case-insensitive).
 * Retorna todas quando a query é vazia.
 */
export function filterSkillsFull<T extends SkillFilterItemFull>(
  skills: T[],
  query: string,
): T[] {
  const q = query.toLowerCase().trim();
  if (!q) return skills;
  return skills.filter((s) => {
    const searchable = [s.name, s.slug, s.description, s.sourceTool || ""]
      .join(" ")
      .toLowerCase();
    return searchable.includes(q);
  });
}

// ─── Accent-insensitive search helper ────────────────────────────────

/**
 * Remove diacríticos (acentos) de uma string para buscas accent-insensitive.
 * Ex: "código" → "codigo", "ação" → "acao"
 */
export function stripDiacritics(str: string): string {
  return str.normalize("NFD").replaceAll(/[\u0300-\u036f]/g, "");
}

// ─── Skills Popover helpers (/) ──────────────────────────────────────

/** Minimal skill shape for filtering (avoids coupling to full Skill type) */
export interface SkillFilterItem {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
}

/**
 * Filtra skills ativas pelo texto digitado após "/".
 * Retorna somente skills enabled, filtradas por name, slug ou description.
 * Busca é accent-insensitive: "codigo" encontra "código".
 */
export function filterActiveSkills<T extends SkillFilterItem>(
  skills: T[],
  input: string,
): T[] {
  const enabled = skills.filter((s) => s.enabled);
  const query = stripDiacritics(input.slice(1).toLowerCase());
  if (!query) return enabled;
  return enabled.filter(
    (s) =>
      stripDiacritics(s.name.toLowerCase()).includes(query) ||
      stripDiacritics(s.slug.toLowerCase()).includes(query) ||
      stripDiacritics(s.description.toLowerCase()).includes(query),
  );
}

/**
 * Gera o texto de instrução inserido no input ao selecionar uma skill no popover /.
 */
export function buildSkillInstruction(skillName: string): string {
  return `Use a skill "${skillName}" para: `;
}

// ─── Categorização de Ferramentas (Source Chips) ─────────────────────

/** Ferramentas built-in do Wolf que NÃO mostram chip */
const BUILTIN_TOOLS = new Set([
  "read", "write", "edit", "glob", "grep",
  "webfetch", "web_fetch", "fetch",
  "todowrite", "todo_write", "todo",
  "tools",
  "plans",
  "suggest_skill", "suggest_plugin",
]);

/** Ferramentas de memória — chip "Memória" (emerald) só com ícone */
export const MEMORY_TOOLS = new Set([
  "memory_save", "memory_search", "memory_list",
]);

/** Ferramentas de sub-agente — chip "Sub-agent" (blue) só com ícone */
export const SUBAGENT_TOOLS = new Set([
  "task", "subagent", "agent", "invoke", "delegate",
]);

/** Ferramentas de terminal — chip "Terminal" (zinc) */
export const TERMINAL_TOOLS = new Set([
  "bash", "execute_command", "shell", "terminal", "run",
]);

/** Resultado da categorização de origem de uma ferramenta */
export interface ToolSource {
  /** Label exibido na chip (ex: "MCP: orchestrator", "Terminal", "Skill: alfred") */
  label: string;
  /** Cor base para a chip (classe Tailwind sem prefixo) */
  variant: "zinc" | "blue" | "purple" | "amber" | "emerald";
  /** Nome do servidor MCP, se identificado */
  serverName?: string;
  /** Categoria para ícone no expanded panel */
  category?: "terminal" | "skill" | "browser" | "mcp" | "memory" | "subagent" | "question" | "intent" | "sql" | "viewer";
  /** Se true, exibe o label textual no badge. Se false, apenas o ícone (default: true). */
  showBadge?: boolean;
}

/** Mapeamento de plugin-slug → label amigável para chips */
const PLUGIN_LABELS: Record<string, string> = {
  "plugin-hitmaker-preview": "Hitmaker",
};

// ── Static tool source lookup for known normalized names ────────────

const STATIC_TOOL_SOURCES: Record<string, ToolSource> = {
  question: { label: "Pergunta", variant: "blue", category: "question", showBadge: false },
  report_intent: { label: "Intent", variant: "purple", category: "intent", showBadge: false },
  sql: { label: "SQL", variant: "blue", category: "sql", showBadge: true },
  view: { label: "Viewer", variant: "zinc", category: "viewer", showBadge: false },
  web_fetch: { label: "Web", variant: "blue", category: "browser", showBadge: false },
  read_agent: { label: "Agent", variant: "blue", category: "subagent", showBadge: false },
  list_agents: { label: "Agent", variant: "blue", category: "subagent", showBadge: false },
  load_skill: { label: "Skill", variant: "amber", category: "skill", showBadge: true },
};

/** Resolve ToolSource from prefix-based patterns (skill_, playwright__, plugin-) */
function resolveToolSourceByPrefix(toolName: string): ToolSource | null | undefined {
  if (toolName.startsWith("skill_")) {
    const skillName = toolName.replaceAll("skill_", "").replaceAll('-', " ");
    const capitalized = skillName.charAt(0).toUpperCase() + skillName.slice(1);
    return { label: capitalized, variant: "amber", category: "skill", showBadge: true };
  }
  if (toolName.startsWith("playwright__")) {
    return { label: "Browser", variant: "blue", category: "browser", showBadge: false };
  }
  const pluginMatch = /^(plugin-[^_]+)__/.exec(toolName);
  if (pluginMatch) {
    const pluginSlug = pluginMatch[1];
    const friendlyName = PLUGIN_LABELS[pluginSlug] || pluginSlug.replaceAll("plugin-", "");
    return { label: friendlyName, variant: "purple", serverName: pluginSlug, category: "mcp", showBadge: true };
  }
  return undefined; // no match
}

/** Resolve ToolSource from metadata server info */
function resolveToolSourceFromMetadata(metadata?: Record<string, unknown>): ToolSource | null {
  if (!metadata) return null;
  const server = (metadata.serverName || metadata.server || metadata.mcp_server) as string | undefined;
  if (!server) return null;
  const variant = server.toLowerCase().includes("orchestrator") ? "blue" as const : "purple" as const;
  return { label: server, variant, serverName: server, category: "mcp", showBadge: true };
}

export function getToolSource(
  toolName: string,
  metadata?: Record<string, unknown>,
): ToolSource | null {
  const normalized = normalizeToolName(toolName);

  // 1. Set-based lookups (terminal, memory, subagent)
  if (TERMINAL_TOOLS.has(normalized)) return { label: "Terminal", variant: "zinc", category: "terminal", showBadge: false };
  if (MEMORY_TOOLS.has(normalized)) return { label: "Memória", variant: "emerald", category: "memory", showBadge: false };
  if (SUBAGENT_TOOLS.has(normalized)) return { label: "Sub-agent", variant: "blue", category: "subagent", showBadge: false };

  // 2. Static lookup for individual tool names
  const staticSource = STATIC_TOOL_SOURCES[normalized];
  if (staticSource) return staticSource;

  // 3. Prefix-based resolution (skill_, playwright__, plugin-)
  const prefixSource = resolveToolSourceByPrefix(toolName);
  if (prefixSource !== undefined) return prefixSource;

  // 4. Built-in tools — no chip
  if (BUILTIN_TOOLS.has(normalized)) return null;

  // 5. Metadata-based server info
  const metadataSource = resolveToolSourceFromMetadata(metadata);
  if (metadataSource) return metadataSource;

  // 6. Fallback — unknown tool
  return { label: "MCP", variant: "purple", category: "mcp", showBadge: true };
}

/**
 * Formata detalhe técnico de erro pra exibição legível.
 * Parseia JSON embutido no erro e extrai campos relevantes (message, type, code, status).
 */
/** Safely convert unknown value to display string */
function toStr(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val === null || val === undefined) return '';
  return JSON.stringify(val);
}

/** Extract known error fields from a parsed error object into display lines. */
function extractErrorLines(parsed: Record<string, unknown>): string[] {
  const err = (parsed.error ?? parsed) as Record<string, unknown>;
  const lines: string[] = [];
  if (err.message) lines.push(toStr(err.message));
  if (err.type) lines.push(`Tipo: ${toStr(err.type)}`);
  if (err.code) lines.push(`Código: ${toStr(err.code)}`);
  if (err.status || err.status_code) lines.push(`Status: ${toStr(err.status || err.status_code)}`);
  if (err.request_id) lines.push(`Request ID: ${toStr(err.request_id)}`);
  if (err.param) lines.push(`Parâmetro: ${toStr(err.param)}`);
  return lines;
}

export function formatErrorDetail(detail: string): string {
  const firstBrace = detail.indexOf("{");
  const lastBrace = detail.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return detail;

  const jsonCandidate = detail.slice(firstBrace, lastBrace + 1);
  try {
    const parsed = JSON.parse(jsonCandidate);
    const lines = extractErrorLines(parsed);

    if (lines.length > 0) {
      const prefix = detail.slice(0, firstBrace).trim().replace(/:$/, "");
      return prefix ? `${prefix}\n\n${lines.join("\n")}` : lines.join("\n");
    }

    return JSON.stringify(parsed, null, 2);
  } catch {
    return detail;
  }
}
