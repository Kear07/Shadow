package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

)

// SubAgentRunner é a interface para executar tarefas de sub-agente.
// Implementada pelo engine para evitar dependências circulares.
type SubAgentRunner interface {
	// RunSubAgent executa um sub-agente com o prompt dado e retorna duas strings: o texto de saída e o sessionID da sessão filha.
	// parentSessionID é usado para escopo de SSE e para definir o parentID da sessão filha.
	// description é um label curto legível para a sessão filha (exibido na sidebar).
	// agentID opcionalmente injeta uma persona de agente específica no system prompt do sub-agente.
	// toolCallID é o tool_call_id da LLM para a chamada task originadora, emitido nos eventos SSE
	// para que o frontend possa vincular ToolStep → ChildSession sem depender de correspondência por description.
	// O sub-agente recebe sua própria sessão, loop agêntico e acesso a ferramentas.
	RunSubAgent(ctx context.Context, prompt, parentSessionID, directory, modelID, providerID, description, agentID, toolCallID string) (string, string, error)
}

// TaskTool cria um sub-agente para lidar com uma tarefa complexa de forma autônoma.
type TaskTool struct {
	runner SubAgentRunner
}

// NewTaskTool cria um novo TaskTool com o runner de sub-agente fornecido.
func NewTaskTool(runner SubAgentRunner) *TaskTool {
	return &TaskTool{runner: runner}
}

type taskParams struct {
	Description  string `json:"description"`
	Prompt       string `json:"prompt"`
	SubagentType string `json:"subagent_type,omitempty"` // "general" (default) or "explore"
	AgentID      string `json:"agent_id,omitempty"`      // optional: delegate to a specific agent persona
}

func (t *TaskTool) Name() string { return "task" }

func (t *TaskTool) Description() string {
	return `Launch a new agent to handle complex, multistep tasks autonomously.

Available agent types:
- general: General-purpose agent for researching complex questions and executing multi-step tasks
- explore: Fast agent specialized for exploring codebases (find files, search code, answer codebase questions)

Usage notes:
- Use this when the task requires multiple steps that can be done independently
- The sub-agent gets its own session and can use all available tools
- The task will block until the sub-agent completes (timeout: 10 minutes)
- Provide a detailed description of what the agent should do and what to return
- Launch multiple tasks in parallel by making multiple tool calls
- Use agent_id to delegate to a specific agent persona (see <available-agents> in system prompt)`
}

// taskParamsSchema is the JSON Schema for the task tool parameters.
// agent_id is always exposed (optional) — it enables delegation to custom agent personas.
var taskParamsSchema = json.RawMessage(`{
	"type": "object",
	"properties": {
		"description": {
			"type": "string",
			"description": "A short (3-5 words) description of the task"
		},
		"prompt": {
			"type": "string",
			"description": "Detailed task for the agent to perform. Include what information to return."
		},
		"subagent_type": {
			"type": "string",
			"enum": ["general", "explore"],
			"description": "The type of agent to use. Defaults to general."
		},
		"agent_id": {
			"type": "string",
			"description": "Optional agent ID to delegate the task to a specific persona. See <available-agents> for valid IDs. If omitted, inherits the current session's agent."
		}
	},
	"required": ["description", "prompt"]
}`)

func (t *TaskTool) Parameters() json.RawMessage {
	return taskParamsSchema
}

const taskTimeout = 10 * time.Minute

func (t *TaskTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p taskParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.Prompt == "" {
		return &Result{Error: "prompt is required"}, nil
	}

	if p.Description == "" {
		p.Description = "sub-agent task"
	}

	if p.SubagentType == "" {
		p.SubagentType = "general"
	}

	sessionID := SessionIDFromContext(ctx)
	directory := DirectoryFromContext(ctx)

	slog.Info("task: launching sub-agent",
		"description", p.Description,
		"type", p.SubagentType,
		"parentSession", sessionID,
	)

	taskCtx, cancel := context.WithTimeout(ctx, taskTimeout)
	defer cancel()

	// Obtém info do modelo do contexto (usa mesmo modelo do pai)
	modelID := ModelIDFromContext(ctx)
	providerID := ProviderIDFromContext(ctx)

	// Herda a persona do agente pai para o sub-agente se comportar consistentemente.
	// Parâmetro agent_id explícito tem prioridade (handoff), caso contrário herda do contexto pai.
	agentID := p.AgentID
	if agentID == "" {
		agentID = AgentIDFromContext(ctx)
	}

	// Passa o tool call ID para o backend emitir nos eventos SSE,
	// permitindo o frontend vincular ToolStep → ChildSession diretamente.
	toolCallID := ToolCallIDFromContext(ctx)

	output, _, err := t.runner.RunSubAgent(taskCtx, p.Prompt, sessionID, directory, modelID, providerID, p.Description, agentID, toolCallID)
	if err != nil {
		slog.Error("task: sub-agent failed", "description", p.Description, "err", err)
		return &Result{Error: fmt.Sprintf("sub-agent failed: %v", err)}, nil
	}

	slog.Info("task: sub-agent completed", "description", p.Description, "outputLength", len(output))
	return &Result{Output: output}, nil
}
