package workflow

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// ─── Tool Constraints ────────────────────────────────────────────────

var toolConstraints = map[string]string{
	"read-only": `## Restrições de Tools
Você tem acesso SOMENTE a tools de LEITURA. Você NÃO pode:
- Criar, editar ou deletar arquivos (write, edit)
- Executar comandos no terminal (bash) exceto comandos read-only como cat, ls, find, grep
- Fazer commits, push ou qualquer alteração no git

Você PODE:
- Ler arquivos (read)
- Buscar no código (grep, glob)
- Acessar a web (webfetch)
- Salvar planos (plans)
- Criar todos (todowrite)

Se precisar de mudanças, DESCREVA o que deve ser feito — outro step fará a implementação.`,

	"test-only": `## Restrições de Tools
Você é responsável APENAS por TESTES. Você pode:
- Ler arquivos (read, grep, glob)
- Criar e editar APENAS arquivos de teste (*.test.ts, *.test.tsx, *.spec.ts, *_test.go)
- Executar comandos de teste no terminal (pnpm test, go test, vitest, jest)
- Verificar cobertura e resultados

Você NÃO pode:
- Editar código de produção (apenas arquivos de teste)
- Fazer deploy, build ou alterações de configuração
- Fazer commits ou push`,

	"full": "", // No restrictions
}

// ─── Context Truncation ─────────────────────────────────────────────

// truncateOutput trims s to maxLen by keeping the first and last portions
// with a separator indicating how many characters were omitted.
// This preserves context setup (beginning) and final conclusions/signals (end).
func truncateOutput(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	const separator = "\n\n[...contexto truncado — %d chars omitidos...]\n\n"
	// Reserve space for separator (~60 chars)
	keepEach := (maxLen - 60) / 2
	if keepEach < 100 {
		// Very small maxLen — just take the tail
		return s[len(s)-maxLen:]
	}
	omitted := len(s) - keepEach*2
	return s[:keepEach] +
		fmt.Sprintf(separator, omitted) +
		s[len(s)-keepEach:]
}

// ─── Build Step Prompt ───────────────────────────────────────────────

// BuildStepPrompt constructs the prompt for a workflow step.
// When parallel is true, RETRY and BACK signals are omitted (not supported in parallel groups).
// runDir is the isolated output directory for this run (~/workflow-runs/{runID}/).
func BuildStepPrompt(
	workflowName string,
	totalSteps int,
	stepIndex int,
	step WorkflowStep,
	task string,
	previousOutput string,
	iteration int,
	maxIterations int,
	lastAttemptOutput string,
	memories []MemoryEntry,
	parallel bool,
	runDir string,
) string {
	label := GetStepLabel(step.Role, step.CustomLabel)
	isRetry := iteration > 0

	// Tool constraints
	policy := "full"
	if info, ok := StepRoles[step.Role]; ok {
		policy = info.ToolPolicy
	}
	constraints := toolConstraints[policy]

	// Retry block
	var retryBlock string
	if isRetry && lastAttemptOutput != "" {
		truncated := lastAttemptOutput
		if len(truncated) > 2000 {
			truncated = truncated[:2000] + "\n[...truncado]"
		}
		retryBlock = fmt.Sprintf(`
## Tentativa Anterior (falhou ou precisa de ajustes)
Esta é a tentativa %d/%d nesta etapa.
O resultado da tentativa anterior foi considerado insuficiente e o workflow voltou para esta etapa.

<previous_attempt>
%s
</previous_attempt>

Corrija os problemas identificados e tente novamente. NÃO repita o mesmo approach se ele falhou.`,
			iteration+1, maxIterations, truncated)
	}

	// Step header
	header := fmt.Sprintf("[WORKFLOW STEP %d/%d — %s", stepIndex+1, totalSteps, strings.ToUpper(label))
	if isRetry {
		header += fmt.Sprintf(" — TENTATIVA %d", iteration+1)
	}
	header += "]"

	// Description
	description := step.Description
	if description == "" {
		description = fmt.Sprintf("Executar a etapa de %s conforme sua especialidade.", strings.ToLower(label))
	}

	var b strings.Builder
	fmt.Fprintf(&b, "%s\n\nVocê é o **%s** no workflow \"%s\".\n", header, label, workflowName)
	fmt.Fprintf(&b, "\n## Sua Função\n%s\n", description)

	if runDir != "" {
		fmt.Fprintf(&b, "\n## Diretório de Output do Workflow\nArquivos gerados por este workflow devem ser salvos em: `%s`\nNÃO salve arquivos fora deste diretório. O diretório de trabalho atual é o projeto — use-o apenas para LEITURA de código-fonte existente.\n", runDir)
	}

	b.WriteString(`
## Restrições OBRIGATÓRIAS de Contexto
**NUNCA** faça buscas recursivas amplas como glob("**/*.ext") ou grep sem path específico.
Essas operações podem travar ao percorrer milhares de arquivos.

Regras:
1. glob/grep: SEMPRE passe um path de diretório específico (ex: glob("src/components/**/*.tsx", path="./apps/web")), NUNCA busque a partir do home (~/) ou raiz (/)
2. read: prefira ler com offset/limit em vez de arquivos inteiros (ex: read(file, offset=0, limit=50))
3. Limite-se ao diretório do projeto atual — NÃO explore fora dele
4. Se precisar encontrar um arquivo, pergunte ao usuário o caminho em vez de fazer varreduras

## Restrição de Planos
NÃO acesse, leia ou liste planos existentes (tool plans com action "list" ou "get").
Você pode CRIAR novos planos se necessário para organizar seu trabalho, mas NÃO deve consultar planos pré-existentes.
Planos existentes pertencem a outros contextos e podem causar confusão.
`)

	if constraints != "" {
		fmt.Fprintf(&b, "\n%s\n", constraints)
	}
	if retryBlock != "" {
		fmt.Fprintf(&b, "\n%s\n", retryBlock)
	}

	fmt.Fprintf(&b, "\n## Tarefa Original\n%s", task)

	if len(memories) > 0 {
		b.WriteString("\n\n## Contexto de Execuções Anteriores\nOs seguintes aprendizados foram extraídos de execuções passadas deste workflow:\n")
		for _, m := range memories {
			fmt.Fprintf(&b, "- %s\n", m.Content)
		}
	}

	if previousOutput != "" {
		truncated := truncateOutput(previousOutput, 4000)
		fmt.Fprintf(&b, `

## Output da Etapa Anterior
<previous_step_output>
%s
</previous_step_output>

Considere o output acima como contexto. Continue o trabalho a partir dele.`, truncated)
	}

	if parallel {
		b.WriteString(`

## Sinais de Controle de Fluxo
IMPORTANTE: Só emita um sinal quando TODO o seu trabalho estiver concluído.
Se você criou uma lista de tarefas (todowrite), complete TODAS antes de emitir o sinal.
NÃO emita WORKFLOW_DONE ou WORKFLOW_NEXT com tarefas pendentes.

Ao finalizar, inclua UM dos sinais abaixo na ÚLTIMA linha:
- WORKFLOW_NEXT — avançar (padrão se não incluir nenhum sinal)
- WORKFLOW_DONE — workflow concluído com sucesso (APENAS se todo o trabalho foi feito)
- WORKFLOW_FAIL: <motivo> — abortar o workflow (erro irrecuperável)

Nota: RETRY e BACK não estão disponíveis em steps paralelos.`)
	} else {
		b.WriteString(`

## Sinais de Controle de Fluxo
IMPORTANTE: Só emita um sinal quando TODO o seu trabalho estiver concluído.
Se você criou uma lista de tarefas (todowrite), complete TODAS antes de emitir o sinal.
NÃO emita WORKFLOW_DONE ou WORKFLOW_NEXT com tarefas pendentes.

Ao finalizar, inclua UM dos sinais abaixo na ÚLTIMA linha:
- WORKFLOW_NEXT — avançar para a próxima etapa (padrão se não incluir nenhum sinal)
- WORKFLOW_DONE — workflow concluído com sucesso (APENAS se todo o trabalho foi feito)
- WORKFLOW_RETRY: <motivo> — refazer ESTA etapa (ex: resultado insatisfatório)
- WORKFLOW_BACK:N: <motivo> — voltar N etapas e refazer (ex: WORKFLOW_BACK:2: precisa replanejar)
- WORKFLOW_FAIL: <motivo> — abortar o workflow (erro irrecuperável)

Use RETRY quando SEU output não ficou bom. Use BACK quando um step ANTERIOR precisa ser refeito.`)
	}

	return b.String()
}

// ─── Parse Routing Signal ────────────────────────────────────────────

var (
	reRetry = regexp.MustCompile(`WORKFLOW_RETRY(?:\s*:\s*(.+))?$`)
	reBack  = regexp.MustCompile(`WORKFLOW_BACK(?:\s*:\s*(\d+))?(?:\s*:\s*(.+))?$`)
	reFail  = regexp.MustCompile(`WORKFLOW_FAIL(?:\s*:\s*(.+))?$`)
)

// ParseRoutingSignal extracts a routing signal from the end of LLM output.
// Returns nil if no signal is found (treated as NEXT).
func ParseRoutingSignal(text string) *RoutingSignal {
	trimmed := strings.TrimRight(text, " \t\n\r")

	if strings.HasSuffix(trimmed, "WORKFLOW_NEXT") {
		return &RoutingSignal{Type: SignalNext}
	}
	if strings.HasSuffix(trimmed, "WORKFLOW_DONE") {
		return &RoutingSignal{Type: SignalDone}
	}

	if m := reRetry.FindStringSubmatch(trimmed); m != nil {
		return &RoutingSignal{Type: SignalRetry, Reason: strings.TrimSpace(m[1])}
	}
	if m := reBack.FindStringSubmatch(trimmed); m != nil {
		stepsBack := 1
		if m[1] != "" {
			if n, err := strconv.Atoi(m[1]); err == nil {
				stepsBack = n
			}
		}
		return &RoutingSignal{Type: SignalBack, StepsBack: stepsBack, Reason: strings.TrimSpace(m[2])}
	}
	if m := reFail.FindStringSubmatch(trimmed); m != nil {
		reason := strings.TrimSpace(m[1])
		if reason == "" {
			reason = "Step failed"
		}
		return &RoutingSignal{Type: SignalFail, Reason: reason}
	}

	return nil
}
