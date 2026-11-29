import { describe, it, expect, beforeEach } from 'vitest';
import {
  normalizeToolName,
  sanitizeStreamContent,
  _resetSanitizeCache,
  normalizeUserNewlines,
  normalizeAssistantNewlines,
  getToolSource,
  getToolSummary,
  actionLabels,
  formatErrorDetail,
} from '@/components/chat/utils';

// ─── normalizeToolName ───────────────────────────────────────────────────────

describe('normalizeToolName', () => {
  it('extrai toolName (sufixo) após o ponto do formato MCP', () => {
    expect(normalizeToolName('plans.unknown')).toBe('unknown');
  });

  it('extrai toolName do formato serverName.toolName', () => {
    expect(normalizeToolName('orchestrator.create_task')).toBe('create_task');
  });

  it('retorna como está quando não tem ponto', () => {
    expect(normalizeToolName('bash')).toBe('bash');
    expect(normalizeToolName('memory_save')).toBe('memory_save');
  });

  it('retorna como está quando ponto está na posição 0 (edge case)', () => {
    // dotIdx é 0, que não é > 0
    expect(normalizeToolName('.something')).toBe('.something');
  });

  it('com múltiplos pontos — pega do primeiro ponto em diante', () => {
    expect(normalizeToolName('server.tool.extra')).toBe('tool.extra');
  });

  it('retorna string vazia pra input vazio', () => {
    expect(normalizeToolName('')).toBe('');
  });

  it('handles undefined/null gracefully', () => {
    expect(normalizeToolName(undefined as unknown as string)).toBe('unknown');
    expect(normalizeToolName(null as unknown as string)).toBe('unknown');
  });
});

// ─── sanitizeStreamContent ───────────────────────────────────────────────────

describe('sanitizeStreamContent', () => {
  beforeEach(() => {
    _resetSanitizeCache();
  });

  it('returns empty/falsy text as-is', () => {
    expect(sanitizeStreamContent('')).toBe('');
    expect(sanitizeStreamContent(undefined as unknown as string)).toBe(undefined);
  });

  it('returns normal text untouched', () => {
    expect(sanitizeStreamContent('Hello, world!')).toBe('Hello, world!');
  });

  it('collapses triple+ newlines to double', () => {
    expect(sanitizeStreamContent('a\n\n\n\nb')).toBe('a\n\nb');
  });

  it('trims whitespace', () => {
    expect(sanitizeStreamContent('  hello  ')).toBe('hello');
  });

  it('detects and removes partial ```actions block (streaming)', () => {
    const input = 'Some text\n```actions\n{"type":"mcp_add"';
    const result = sanitizeStreamContent(input);
    expect(result).toContain('Preparando ações...');
    expect(result).not.toContain('```actions');
  });

  it('detects partial ```json block', () => {
    const input = 'Doing something\n```json\n[{"type":"set_model"';
    const result = sanitizeStreamContent(input);
    expect(result).toContain('Preparando ações...');
    expect(result).not.toContain('```json');
  });

  it('does not remove closed code blocks', () => {
    const input = 'Text\n```actions\n{"data": true}\n```\nMore text';
    const result = sanitizeStreamContent(input);
    // closed block (2 backtick pairs) — should not be stripped
    expect(result).toContain('```actions');
  });

  it('detects partial JSON array that looks like actions', () => {
    const input = 'Intro text\n[{"type":"mcp_add","key":"test"';
    const result = sanitizeStreamContent(input);
    expect(result).toContain('Preparando ações...');
    expect(result).not.toContain('[{"type"');
  });

  it('does not remove completed JSON arrays', () => {
    const input = 'Text [{"type":"mcp_add","key":"test"}]';
    const result = sanitizeStreamContent(input);
    expect(result).toContain('[{"type":"mcp_add"');
  });

  it('returns placeholder only text when prefix is empty after stripping', () => {
    // If the entire text is a partial block, prefix will be empty
    const input = '```actions\n{"type":"foo"';
    const result = sanitizeStreamContent(input);
    // prefix is empty string, so no "Preparando ações..." appended, just empty
    expect(result).toBe('');
  });

  // ─── Phase 5: Caching & Performance ─────────────────────────────────────

  it('retorna cache quando input é idêntico (exact match)', () => {
    const input = 'Hello, world!';
    const first = sanitizeStreamContent(input);
    const second = sanitizeStreamContent(input);
    expect(second).toBe(first);
    // Verifica que retorna a mesma string reference (não re-processou)
    expect(Object.is(first, second)).toBe(true);
  });

  it('fast-path: append-only sem trigger chars pula regex', () => {
    // Simula streaming: tokens sendo adicionados progressivamente
    const r1 = sanitizeStreamContent('Hello');
    expect(r1).toBe('Hello');

    const r2 = sanitizeStreamContent('Hello, world');
    expect(r2).toBe('Hello, world');

    const r3 = sanitizeStreamContent('Hello, world! Nice day.');
    expect(r3).toBe('Hello, world! Nice day.');
  });

  it('fast-path funciona com newlines normais', () => {
    sanitizeStreamContent('Line 1');
    const result = sanitizeStreamContent('Line 1\nLine 2');
    expect(result).toBe('Line 1\nLine 2');
  });

  it('fast-path colapsa triple newlines mesmo sem trigger chars', () => {
    sanitizeStreamContent('a');
    const result = sanitizeStreamContent('a\n\n\n\nb');
    expect(result).toBe('a\n\nb');
  });

  it('sai do fast-path quando backtick aparece nos chars novos', () => {
    sanitizeStreamContent('Some text');
    // Backtick é trigger char — deve rodar regex completo
    const result = sanitizeStreamContent('Some text\n```actions\n{"type":"foo"');
    expect(result).toContain('Preparando ações...');
    expect(result).not.toContain('```actions');
  });

  it('sai do fast-path quando colchete+chave aparece nos chars novos', () => {
    sanitizeStreamContent('Intro');
    const result = sanitizeStreamContent('Intro\n[{"type":"mcp_add","key":"test"');
    expect(result).toContain('Preparando ações...');
  });

  it('re-avalia regex quando resultado anterior tinha blocos sanitizados', () => {
    // Primeiro: conteúdo com bloco parcial → sanitizado
    const r1 = sanitizeStreamContent('Text\n```actions\n{"type":"foo"');
    expect(r1).toContain('Preparando ações...');

    // Segundo: bloco fecha → deve re-avaliar (não pode usar fast-path
    // porque _lastWasSanitized=true)
    const r2 = sanitizeStreamContent('Text\n```actions\n{"type":"foo"}\n```\nDone');
    expect(r2).toContain('```actions');
    expect(r2).toContain('Done');
    expect(r2).not.toContain('Preparando ações...');
  });

  it('cache reseta corretamente via _resetSanitizeCache', () => {
    sanitizeStreamContent('cached value');
    _resetSanitizeCache();
    // Após reset, não deve usar fast-path de append (lastInput é "")
    const result = sanitizeStreamContent('different value');
    expect(result).toBe('different value');
  });

  it('simula sequência completa de streaming (progressivo)', () => {
    // Token por token, como SSE real
    const tokens = ['He', 'llo', ', ', 'world', '! ', 'How ', 'are ', 'you?'];
    let accumulated = '';
    for (const token of tokens) {
      accumulated += token;
      const result = sanitizeStreamContent(accumulated);
      expect(result).toBe(accumulated.trim());
    }
  });

  it('simula streaming que termina com bloco de ações', () => {
    // Texto normal sendo streamado
    sanitizeStreamContent('Let me help');
    sanitizeStreamContent('Let me help you with');
    sanitizeStreamContent('Let me help you with that.');

    // Agora vem um bloco de ação parcial
    const withBlock = sanitizeStreamContent(
      'Let me help you with that.\n```actions\n{"type":"mcp_add"'
    );
    expect(withBlock).toContain('Preparando ações...');
    expect(withBlock).not.toContain('```actions');
    expect(withBlock).toContain('Let me help you with that.');
  });
});

// ─── actionLabels ────────────────────────────────────────────────────────────

describe('actionLabels', () => {
  it('has labels for common tools', () => {
    expect(actionLabels.read_file).toBe('Arquivo Lido');
    expect(actionLabels.bash).toBe('Comando Executado');
    expect(actionLabels.shell).toBe('Comando Executado');
    expect(actionLabels.read).toBe('Arquivo Lido');
    expect(actionLabels.write).toBe('Arquivo Escrito');
    expect(actionLabels.edit).toBe('Arquivo Editado');
    expect(actionLabels.grep).toBe('Busca no Código');
    expect(actionLabels.glob).toBe('Busca de Arquivos');
    expect(actionLabels.webfetch).toBe('Acesso Web');
    expect(actionLabels.todowrite).toBe('Lista de Tarefas');
    expect(actionLabels.plans).toBe('Plano');
    expect(actionLabels.memory_save).toBe('Memória Salva');
  });

  it('has orchestrator labels', () => {
    expect(actionLabels.create_task).toBe('Criar Tarefa');
    expect(actionLabels.get_orchestrator_status).toBe('Status do Orquestrador');
  });
});

// ─── getToolSource ───────────────────────────────────────────────────────────

describe('getToolSource', () => {
  it('returns categorized source for terminal tools', () => {
    expect(getToolSource('bash')).toEqual({ label: 'Terminal', variant: 'zinc', category: 'terminal', showBadge: false });
    expect(getToolSource('shell')).toEqual({ label: 'Terminal', variant: 'zinc', category: 'terminal', showBadge: false });
  });

  it('returns categorized source for memory tools', () => {
    expect(getToolSource('memory_save')).toEqual({ label: 'Memória', variant: 'emerald', category: 'memory', showBadge: false });
  });

  it('returns null for built-in tools without category', () => {
    expect(getToolSource('read')).toBeNull();
    expect(getToolSource('write')).toBeNull();
    expect(getToolSource('edit')).toBeNull();
    expect(getToolSource('glob')).toBeNull();
    expect(getToolSource('grep')).toBeNull();
    expect(getToolSource('webfetch')).toBeNull();
    expect(getToolSource('plans')).toBeNull();
    expect(getToolSource('todowrite')).toBeNull();
    expect(getToolSource('suggest_skill')).toBeNull();
    expect(getToolSource('suggest_plugin')).toBeNull();
  });

  it('retorna chip amber Skill para load_skill', () => {
    expect(getToolSource('load_skill')).toEqual({ label: 'Skill', variant: 'amber', category: 'skill', showBadge: true });
  });

  it('retorna MCP fallback para tool com prefixo MCP desconhecido (normaliza pro sufixo)', () => {
    // "plans.unknown" normaliza para "unknown" que não é built-in → fallback MCP
    expect(getToolSource('plans.unknown')).toEqual({ label: 'MCP', variant: 'purple', category: 'mcp', showBadge: true });
  });

  it('retorna null para tool built-in com prefixo MCP (sufixo é built-in)', () => {
    // "server.read" normaliza para "read" que está em BUILTIN_TOOLS
    expect(getToolSource('server.read')).toBeNull();
  });

  it('returns sub-agent source for task tools', () => {
    expect(getToolSource('task')).toEqual({ label: 'Sub-agent', variant: 'blue', category: 'subagent', showBadge: false });
  });

  it('returns question source', () => {
    expect(getToolSource('question')).toEqual({ label: 'Pergunta', variant: 'blue', category: 'question', showBadge: false });
  });

  it('returns skill source with friendly name', () => {
    const result = getToolSource('skill_alfred-resource');
    expect(result).toEqual({ label: 'Alfred resource', variant: 'amber', category: 'skill', showBadge: true });
  });

  it('returns browser source for playwright tools', () => {
    const result = getToolSource('playwright__browser_click');
    expect(result).toEqual({ label: 'Browser', variant: 'blue', category: 'browser', showBadge: false });
  });

  it('returns MCP purple for unknown tools', () => {
    const result = getToolSource('some_random_tool');
    expect(result).toEqual({ label: 'MCP', variant: 'purple', category: 'mcp', showBadge: true });
  });

  it('uses metadata serverName when provided', () => {
    const result = getToolSource('create_task', { serverName: 'my-server' });
    expect(result).toEqual({
      label: 'my-server',
      variant: 'purple',
      serverName: 'my-server',
      category: 'mcp',
      showBadge: true,
    });
  });

  it('uses metadata server key', () => {
    const result = getToolSource('do_stuff', { server: 'custom-server' });
    expect(result).toEqual({
      label: 'custom-server',
      variant: 'purple',
      serverName: 'custom-server',
      category: 'mcp',
      showBadge: true,
    });
  });

  it('uses metadata mcp_server key', () => {
    const result = getToolSource('tool', { mcp_server: 'another' });
    expect(result).toEqual({
      label: 'another',
      variant: 'purple',
      serverName: 'another',
      category: 'mcp',
      showBadge: true,
    });
  });

  it('returns blue variant for orchestrator servers', () => {
    const result = getToolSource('create_task', { serverName: 'wolf-orchestrator' });
    expect(result).toEqual({
      label: 'wolf-orchestrator',
      variant: 'blue',
      serverName: 'wolf-orchestrator',
      category: 'mcp',
      showBadge: true,
    });
  });

  it('orchestrator detection is case-insensitive', () => {
    const result = getToolSource('some_tool', { serverName: 'My-Orchestrator-V2' });
    expect(result?.variant).toBe('blue');
  });

  it('categorized tools ignore metadata — category takes priority', () => {
    // "bash" is a terminal tool, even if metadata says otherwise
    const result = getToolSource('bash', { serverName: 'remote-server' });
    expect(result).toEqual({ label: 'Terminal', variant: 'zinc', category: 'terminal', showBadge: false });
  });

  it('ignores metadata with no server fields for built-in tools', () => {
    const result = getToolSource('read', { foo: 'bar' });
    expect(result).toBeNull(); // falls through to built-in check
  });
});

// ─── getToolSummary ─────────────────────────────────────────────────────────

describe('getToolSummary', () => {
  it('returns null when no args provided', () => {
    expect(getToolSummary('bash')).toBeNull();
    expect(getToolSummary('bash')).toBeNull();
  });

  // ── Terminal ──

  it('uses description for bash when available', () => {
    expect(getToolSummary('bash', { description: 'List files in project' }))
      .toBe('List files in project');
  });

  it('uses verb map for known bash commands', () => {
    expect(getToolSummary('bash', { command: 'ls -la /tmp' }))
      .toBe('Listando arquivos no diretório');
    expect(getToolSummary('bash', { command: 'grep -r "foo" .' }))
      .toBe('Buscando texto no sistema');
  });

  it('shows short command as fallback', () => {
    expect(getToolSummary('bash', { command: 'echo hello' }))
      .toBe('Imprimindo saída');
  });

  it('falls back to generic message for empty command', () => {
    expect(getToolSummary('bash', { command: '' }))
      .toBe('Executando comando no terminal');
  });

  it('treats shell as bash equivalent', () => {
    expect(getToolSummary('shell', { description: 'List files' }))
      .toBe('List files');
    expect(getToolSummary('shell', { command: 'ls -la /tmp' }))
      .toBe('Listando arquivos no diretório');
    expect(getToolSummary('shell', { command: '' }))
      .toBe('Executando comando no terminal');
  });

  it('handles non-string command gracefully', () => {
    expect(getToolSummary('bash', { command: 42 }))
      .toBe('Executando comando no terminal');
    expect(getToolSummary('bash', { command: ['ls', '-la'] }))
      .toBe('Executando comando no terminal');
  });

  // ── Read / Write / Edit ──

  it('shows filename for read tool', () => {
    expect(getToolSummary('read', { filePath: '/home/user/src/App.tsx' }))
      .toBe('Lendo arquivo App.tsx');
  });

  it('shows filename for write tool', () => {
    expect(getToolSummary('write', { filePath: '/tmp/output.json' }))
      .toBe('Salvando arquivo output.json');
  });

  it('shows filename for edit tool', () => {
    expect(getToolSummary('edit', { filePath: '/src/utils.ts' }))
      .toBe('Editando arquivo utils.ts');
  });

  it('handles path alias for read', () => {
    expect(getToolSummary('read', { path: '/tmp/file.txt' }))
      .toBe('Lendo arquivo file.txt');
  });

  // ── Grep / Search ──

  it('shows pattern for grep', () => {
    expect(getToolSummary('grep', { pattern: 'registerPhase', include: '*.ts' }))
      .toBe("Buscando 'registerPhase' em arquivos *.ts");
  });

  it('shows pattern for grep without include', () => {
    expect(getToolSummary('grep', { pattern: 'TODO' }))
      .toBe("Buscando 'TODO' no código");
  });

  // ── Glob ──

  it('shows pattern for glob', () => {
    expect(getToolSummary('glob', { pattern: '**/*.test.ts' }))
      .toBe('Buscando arquivos **/*.test.ts');
  });

  // ── Webfetch ──

  it('shows hostname for webfetch with valid URL', () => {
    const result = getToolSummary('webfetch', { url: 'https://example.com/api/data' });
    expect(result).toContain('example.com');
  });

  it('falls back for webfetch with invalid URL', () => {
    expect(getToolSummary('webfetch', { url: 'not-a-url' }))
      .toBe('Acessando página web');
  });

  // ── Task / Subagent ──

  it('shows description for task', () => {
    expect(getToolSummary('task', { description: 'Explore codebase', subagent_type: 'explore' }))
      .toBe('Sub-agente explore: Explore codebase');
  });

  it('falls back for task without description', () => {
    expect(getToolSummary('task', { subagent_type: 'general' }))
      .toBe('Executando sub-agente general');
  });

  // ── Plans ──

  it('shows action for plans tool', () => {
    expect(getToolSummary('plans', { action: 'create', title: 'My Plan' }))
      .toBe('Criando plano: My Plan');
  });

  // ── Memory ──

  it('shows content preview for memory_save', () => {
    const result = getToolSummary('memory_save', { content: 'User prefers dark mode' });
    expect(result).toContain('Salvando na memória');
  });

  it('shows query for memory_search', () => {
    const result = getToolSummary('memory_search', { query: 'user preferences' });
    expect(result).toContain('user preferences');
  });

  // ── Question ──

  it('shows header for question tool', () => {
    expect(getToolSummary('question', { header: 'Confirm action', question: 'Are you sure?' }))
      .toBe('Perguntando: Confirm action');
  });

  // ── Playwright ──

  it('shows browser action for playwright tools', () => {
    const result = getToolSummary('playwright__browser_click', { element: 'Submit button', ref: '@e1' });
    expect(result).toBe('Clicando em elemento');
  });

  // ── Skill ──

  it('shows skill name for skill_ tools', () => {
    const result = getToolSummary('skill_alfred-resource', { input: 'some config' });
    expect(result).toContain('alfred resource');
  });

  // ── Unknown tool ──

  it('returns null for unknown tool with no recognizable args', () => {
    expect(getToolSummary('some_random_tool', { foo: 'bar' })).toBeNull();
  });
});

// ─── formatErrorDetail ────────────────────────────────────────────────────────

describe('formatErrorDetail', () => {
  it('extrai campos de JSON com formato {"error":{...}}', () => {
    const detail = 'llm error: {"error":{"message":"Internal Server Error","type":"server_error","code":"internal_error"}}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('Internal Server Error');
    expect(result).toContain('Tipo: server_error');
    expect(result).toContain('Código: internal_error');
    expect(result).toContain('llm error');
  });

  it('extrai campos de JSON plano (sem .error wrapper)', () => {
    const detail = '{"message":"Rate limit exceeded","type":"rate_limit_error","status":429}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('Rate limit exceeded');
    expect(result).toContain('Tipo: rate_limit_error');
    expect(result).toContain('Status: 429');
  });

  it('inclui prefixo antes do JSON', () => {
    const detail = 'copilot: API returned status 500: {"error":{"message":"fail","type":"server_error"}}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('copilot');
    expect(result).toContain('fail');
    expect(result).toContain('Tipo: server_error');
  });

  it('pretty-print JSON sem campos conhecidos', () => {
    const detail = '{"foo":"bar","baz":42}';
    const result = formatErrorDetail(detail);
    expect(result).toBe(JSON.stringify({ foo: 'bar', baz: 42 }, null, 2));
  });

  it('retorna string sem JSON como está', () => {
    const detail = 'stream idle timeout (15m0s without data)';
    expect(formatErrorDetail(detail)).toBe(detail);
  });

  it('retorna string com JSON inválido como está', () => {
    const detail = 'error: {broken json here';
    expect(formatErrorDetail(detail)).toBe(detail);
  });

  it('extrai request_id e param quando presentes', () => {
    const detail = '{"message":"Bad request","param":"max_tokens","request_id":"req-123"}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('Bad request');
    expect(result).toContain('Request ID: req-123');
    expect(result).toContain('Parâmetro: max_tokens');
  });

  it('prefere status_code sobre status', () => {
    const detail = '{"message":"Error","status_code":502}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('Status: 502');
  });

  it('extrai JSON embutido no meio de texto longo', () => {
    const detail = 'copilot-anthropic stream error after 2 retries: {"error":{"message":"overloaded","type":"overloaded_error"}}';
    const result = formatErrorDetail(detail);
    expect(result).toContain('overloaded');
    expect(result).toContain('Tipo: overloaded_error');
    expect(result).toContain('copilot-anthropic stream error after 2 retries');
  });
});

// ─── normalizeUserNewlines ──────────────────────────────────────────────────

describe('normalizeUserNewlines', () => {
  it('retorna string vazia para input vazio', () => {
    expect(normalizeUserNewlines('')).toBe('');
  });

  it('retorna null/undefined se input for falsy', () => {
    expect(normalizeUserNewlines(null as unknown as string)).toBe(null);
    expect(normalizeUserNewlines(undefined as unknown as string)).toBe(undefined);
  });

  it('retorna texto sem newlines inalterado', () => {
    expect(normalizeUserNewlines('hello world')).toBe('hello world');
  });

  it('converte single \\n em hard break (trailing 2 spaces)', () => {
    expect(normalizeUserNewlines('linha 1\nlinha 2')).toBe('linha 1  \nlinha 2');
  });

  it('converte múltiplos single \\n em hard breaks', () => {
    expect(normalizeUserNewlines('a\nb\nc')).toBe('a  \nb  \nc');
  });

  it('converte \\n\\n em linhas visíveis (não colapsa)', () => {
    // Markdown colapsa múltiplas blank lines em 1 parágrafo.
    // O user espera que Enter+Enter = 1 linha em branco visível.
    // Linhas vazias viram \u00A0 (non-breaking space) + hard break.
    expect(normalizeUserNewlines('a\n\nb')).toBe('a  \n\u00A0  \nb');
  });

  it('preserva múltiplas linhas vazias consecutivas como visíveis', () => {
    // User aperta Enter 3x → 2 linhas vazias visíveis
    const input = 'a\n\n\nb';
    const result = normalizeUserNewlines(input);
    expect(result).toBe('a  \n\u00A0  \n\u00A0  \nb');
  });

  it('preserva linhas que já terminam com 2 espaços (hard break existente)', () => {
    expect(normalizeUserNewlines('já formatado  \nsegunda linha')).toBe('já formatado  \nsegunda linha');
  });

  it('preserva newlines dentro de code blocks fechados', () => {
    const input = 'texto\n```\nconst a = 1;\nconst b = 2;\n```\nmais texto';
    const result = normalizeUserNewlines(input);
    // Newlines DENTRO do code block são preservadas (sem trailing spaces)
    expect(result).toContain('const a = 1;\nconst b = 2;');
    // Texto antes do fence recebe hard break
    expect(result).toContain('texto  \n```');
    // Após fechar o code block, newline é literal (fence line é code context)
    expect(result).toContain('```\nmais texto');
  });

  it('preserva newlines dentro de code blocks SEM fechamento (fence aberto)', () => {
    const input = 'texto\n```\nconst a = 1;\nconst b = 2;';
    const result = normalizeUserNewlines(input);
    // Tudo após o fence aberto é tratado como code — newlines preservadas
    expect(result).toContain('```\nconst a = 1;\nconst b = 2;');
    // Texto antes do fence recebe hard break
    expect(result).toContain('texto  \n```');
  });

  it('preserva code blocks inline (sem multiline)', () => {
    expect(normalizeUserNewlines('use `code` aqui\ne depois')).toBe('use `code` aqui  \ne depois');
  });

  it('lida com mistura de \\n e \\n\\n', () => {
    const input = 'a\nb\n\nc\nd';
    const expected = 'a  \nb  \n\u00A0  \nc  \nd';
    expect(normalizeUserNewlines(input)).toBe(expected);
  });

  it('preserva markdown formatting', () => {
    const input = '**negrito**\n*itálico*\n- item 1\n- item 2';
    const result = normalizeUserNewlines(input);
    expect(result).toBe('**negrito**  \n*itálico*  \n- item 1  \n- item 2');
  });

  it('lida com code block com language tag', () => {
    const input = 'antes\n```typescript\nconst x = 1;\n```\ndepois';
    const result = normalizeUserNewlines(input);
    // Code block com language tag preserva newlines internas
    expect(result).toContain('```typescript\nconst x = 1;\n```');
    // Texto antes do fence recebe hard break
    expect(result).toContain('antes  \n```');
    // Newline após fence de fechamento é literal (code context)
    expect(result).toContain('```\ndepois');
  });

  it('preserva múltiplos code blocks', () => {
    const input = '```\na\n```\ntexto\n```\nb\n```';
    const result = normalizeUserNewlines(input);
    // Code blocks intactos (newlines literais dentro)
    expect(result).toContain('```\na\n```');
    expect(result).toContain('```\nb\n```');
    // Texto entre code blocks recebe hard break, mas newline após fence é literal
    expect(result).toContain('```\ntexto  \n```');
  });

  it('lida com fence indentado (espaços antes de ```)', () => {
    const input = 'texto\n  ```\ncode\n  ```\nmais';
    const result = normalizeUserNewlines(input);
    // Fence com indentação ainda é reconhecido como fence
    expect(result).toContain('  ```\ncode\n  ```');
  });

  it('trata fence no início do texto', () => {
    const input = '```\ncode aqui\n```';
    const result = normalizeUserNewlines(input);
    // O conteúdo inteiro é code block — nenhuma conversão
    expect(result).toBe('```\ncode aqui\n```');
  });

  it('trata fence no final sem fechamento', () => {
    const input = 'texto\n```';
    const result = normalizeUserNewlines(input);
    // Texto antes do fence recebe hard break
    expect(result).toBe('texto  \n```');
  });

  it('não adiciona trailing spaces na última linha', () => {
    const result = normalizeUserNewlines('a\nb');
    // Última linha não tem trailing "  \n"
    expect(result).toBe('a  \nb');
    expect(result.endsWith('b')).toBe(true);
  });

  it('trata mensagem que é só linhas vazias', () => {
    const input = '\n\n\n';
    const result = normalizeUserNewlines(input);
    // "\n\n\n" split → ["", "", "", ""] → 4 linhas vazias
    // Primeiras 3 viram nbsp + hard break, última só nbsp (sem trailing \n)
    expect(result).toBe('\u00A0  \n\u00A0  \n\u00A0  \n\u00A0');
  });
});

// ─── normalizeAssistantNewlines ─────────────────────────────────────────────

describe('normalizeAssistantNewlines', () => {
  it('retorna string vazia para input vazio', () => {
    expect(normalizeAssistantNewlines('')).toBe('');
  });

  it('retorna null/undefined se input for falsy', () => {
    expect(normalizeAssistantNewlines(null as unknown as string)).toBe(null);
    expect(normalizeAssistantNewlines(undefined as unknown as string)).toBe(undefined);
  });

  it('retorna texto sem newlines inalterado', () => {
    expect(normalizeAssistantNewlines('hello world')).toBe('hello world');
  });

  it('converte \\n simples entre texto corrido em hard break', () => {
    expect(normalizeAssistantNewlines('linha 1\nlinha 2')).toBe('linha 1  \nlinha 2');
  });

  it('converte múltiplos \\n entre texto corrido', () => {
    expect(normalizeAssistantNewlines('a\nb\nc')).toBe('a  \nb  \nc');
  });

  it('preserva \\n\\n como paragraph break (não injeta nbsp)', () => {
    // Unlike normalizeUserNewlines, does NOT inject \u00A0
    expect(normalizeAssistantNewlines('a\n\nb')).toBe('a\n\nb');
  });

  it('preserva \\n antes de header (#)', () => {
    expect(normalizeAssistantNewlines('texto\n## Header')).toBe('texto\n## Header');
  });

  it('preserva \\n antes de lista unordered (-)', () => {
    expect(normalizeAssistantNewlines('intro\n- item 1\n- item 2')).toBe('intro\n- item 1\n- item 2');
  });

  it('preserva \\n antes de lista unordered (*)', () => {
    expect(normalizeAssistantNewlines('intro\n* item 1\n* item 2')).toBe('intro\n* item 1\n* item 2');
  });

  it('preserva \\n antes de lista ordered (1.)', () => {
    expect(normalizeAssistantNewlines('intro\n1. primeiro\n2. segundo')).toBe('intro\n1. primeiro\n2. segundo');
  });

  it('preserva \\n antes de blockquote (>)', () => {
    expect(normalizeAssistantNewlines('texto\n> citação')).toBe('texto\n> citação');
  });

  it('preserva \\n antes de tabela (|)', () => {
    expect(normalizeAssistantNewlines('texto\n| col1 | col2 |\n| --- | --- |')).toBe('texto\n| col1 | col2 |\n| --- | --- |');
  });

  it('preserva \\n antes de horizontal rule (---)', () => {
    // --- is structural on both sides: no hard break added
    expect(normalizeAssistantNewlines('texto\n---\nmais texto')).toBe('texto\n---\nmais texto');
  });

  it('preserva \\n antes de code fence (```)', () => {
    expect(normalizeAssistantNewlines('texto\n```js\ncode\n```')).toBe('texto\n```js\ncode\n```');
  });

  it('preserva newlines dentro de code blocks', () => {
    const input = 'antes\n```\nlinha 1\nlinha 2\nlinha 3\n```\ndepois';
    const result = normalizeAssistantNewlines(input);
    // Code block intacto
    expect(result).toContain('```\nlinha 1\nlinha 2\nlinha 3\n```');
  });

  it('converte \\n entre texto corrido mas preserva \\n antes de estrutural', () => {
    const input = 'Primeira parte\nSegunda parte\n\n## Seção\n\nTexto aqui\nMais texto';
    const result = normalizeAssistantNewlines(input);
    expect(result).toBe('Primeira parte  \nSegunda parte\n\n## Seção\n\nTexto aqui  \nMais texto');
  });

  it('preserva linhas que já terminam com hard break (2 espaços)', () => {
    expect(normalizeAssistantNewlines('formatado  \nsegunda')).toBe('formatado  \nsegunda');
  });

  it('lida com mistura complexa de markdown', () => {
    const input = [
      'Aqui está o resumo:',
      'Ponto importante',
      '',
      '## Detalhes',
      '',
      '- Item A',
      '- Item B',
      '',
      'Texto final',
      'Última linha',
    ].join('\n');

    const result = normalizeAssistantNewlines(input);

    // "Ponto importante" seguido de linha vazia → \n normal
    expect(result).toContain('Aqui está o resumo:  \nPonto importante\n');
    // Headers, listas preservadas
    expect(result).toContain('## Detalhes');
    expect(result).toContain('- Item A\n- Item B');
    // Texto corrido no final → hard break
    expect(result).toContain('Texto final  \nÚltima linha');
  });

  it('não adiciona trailing spaces na última linha', () => {
    const result = normalizeAssistantNewlines('a\nb');
    expect(result.endsWith('b')).toBe(true);
  });

  it('preserva \\n antes de HTML-like tags', () => {
    // <details> is recognized as structural → \n before it is preserved
    // But content inside (between <details> and </details>) is flowing text
    // <details> itself is structural → no hard break after it either
    expect(normalizeAssistantNewlines('texto\n<details>\nconteúdo\n</details>')).toBe('texto\n<details>\nconteúdo\n</details>');
  });

  it('preserva \\n antes de lista com +', () => {
    expect(normalizeAssistantNewlines('intro\n+ item')).toBe('intro\n+ item');
  });

  it('preserva \\n antes de ordered list com )', () => {
    expect(normalizeAssistantNewlines('intro\n1) item')).toBe('intro\n1) item');
  });

  it('trata mensagem com 3+ newlines consecutivos (já colapsados pelo sanitize)', () => {
    // Após sanitizeStreamContent, nunca terá 3+ newlines
    const input = 'a\n\nb';
    expect(normalizeAssistantNewlines(input)).toBe('a\n\nb');
  });

  it('preserva code block sem fechamento', () => {
    const input = 'texto\n```\ncódigo sem fechar';
    const result = normalizeAssistantNewlines(input);
    expect(result).toContain('```\ncódigo sem fechar');
  });
});

describe('getToolSource — CLI tools', () => {
  it('report_intent → intent category', () => {
    const source = getToolSource('report_intent');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('intent');
    expect(source!.label).toBe('Intent');
  });

  it('sql → sql category', () => {
    const source = getToolSource('sql');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('sql');
    expect(source!.label).toBe('SQL');
  });

  it('view → viewer category', () => {
    const source = getToolSource('view');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('viewer');
  });

  it('web_fetch → browser category', () => {
    const source = getToolSource('web_fetch');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('browser');
  });

  it('read_agent → subagent category', () => {
    const source = getToolSource('read_agent');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('subagent');
  });

  it('list_agents → subagent category', () => {
    const source = getToolSource('list_agents');
    expect(source).not.toBeNull();
    expect(source!.category).toBe('subagent');
  });
});
