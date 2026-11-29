package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/kear07/ghost-server/internal/flags"
)

// InvokeAgentRunner is the interface for invoking a custom agent with full persona.
// Implemented by the engine to avoid circular dependencies.
type InvokeAgentRunner interface {
	// RunSubAgentWithConfig runs a sub-agent using buildMessages() with the given
	// AgentConfig JSON, so the child session inherits persona, filtered skills, and memory.
	RunSubAgentWithConfig(ctx context.Context, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string) (string, error)
}

// AgentLookup provides read access to the agent store for the invoke tool.
type AgentLookup interface {
	GetAgent(id string) (*AgentInfo, error)
	ListAgents() ([]AgentInfo, error)
}

// AgentInfo is the minimal agent metadata needed by the invoke tool.
// Defined here to avoid importing session package (circular dep).
type AgentInfo struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Role       string   `json:"role"`
	Emoji      string   `json:"emoji"`
	Avatar     string   `json:"avatar"`
	Tone       string   `json:"tone"`
	Behavior   string   `json:"behavior"`
	SkillSlugs []string `json:"skillSlugs"`
	Metadata   string   `json:"metadata"`
}

// InvokeTool summons a custom agent into the conversation with its full persona,
// tone, behavior, and skills. Unlike the task tool which spawns anonymous sub-agents,
// invoke creates an agent-branded session with identity override.
//
// Controlled by feature flag FlagIsEnableInvokeAgent. When the flag is off:
//   - IsAvailable() returns false → tool is excluded from the LLM's tool list
//   - Execute() returns an error as a safety net
type InvokeTool struct {
	runner InvokeAgentRunner
	agents AgentLookup      // nil-safe: tool returns error when nil
	flags  flags.FlagReader // nil-safe: treated as "enabled" when nil (dev/test)
}

// Compile-time checks.
var (
	_ Tool            = (*InvokeTool)(nil)
	_ ConditionalTool = (*InvokeTool)(nil)
)

// NewInvokeTool creates a new InvokeTool. Pass nil for flagReader to always enable (useful in tests).
func NewInvokeTool(runner InvokeAgentRunner, agents AgentLookup, flagReader flags.FlagReader) *InvokeTool {
	return &InvokeTool{runner: runner, agents: agents, flags: flagReader}
}

// SetFlagReader configures the feature flag reader after construction.
// This allows registering the tool early in main() and injecting flags later.
func (t *InvokeTool) SetFlagReader(fr flags.FlagReader) {
	t.flags = fr
}

// IsAvailable implements ConditionalTool. Returns true when the feature flag
// is enabled (or when no FlagReader is configured, e.g. in tests).
func (t *InvokeTool) IsAvailable() bool {
	if t.flags == nil {
		return true // no flag manager → always available (dev/test mode)
	}
	return t.flags.IsEnabled(flags.FlagIsEnableInvokeAgent)
}

type invokeParams struct {
	AgentID     string `json:"agent_id"`
	Prompt      string `json:"prompt"`
	Description string `json:"description,omitempty"`
}

func (t *InvokeTool) Name() string { return "invoke" }

func (t *InvokeTool) Description() string {
	return `Invoke a custom agent to handle a task with its specialized persona, skills, and behavior.

Unlike the task tool (which spawns generic sub-agents), invoke summons a named agent that runs
with its own identity, tone, expertise, and skill set. The agent gets a dedicated session
and sees the prompt through the lens of its configured persona.

Usage:
- Use when a task requires domain expertise that matches a specific agent's role
- The agent runs autonomously with its full persona (identity override, behavioral sliders, filtered skills)
- The invoked agent gets its own session visible in the sidebar
- Blocks until the agent completes (timeout: 10 minutes)
- You can invoke multiple agents in parallel by making multiple tool calls

Choose the agent whose role best matches the task. Check <available-agents> in the system prompt for the list.`
}

func (t *InvokeTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"agent_id": {
				"type": "string",
				"description": "The ID of the agent to invoke (from <available-agents>)"
			},
			"prompt": {
				"type": "string",
				"description": "Detailed instructions for the agent. Be specific about what you need."
			},
			"description": {
				"type": "string",
				"description": "A short (3-5 words) summary shown in the UI"
			}
		},
		"required": ["agent_id", "prompt"]
	}`)
}

const invokeTimeout = 10 * time.Minute

func (t *InvokeTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	// Safety net: if the LLM somehow calls invoke when the flag is off
	// (e.g. cached tool list, prompt injection), refuse gracefully.
	if !t.IsAvailable() {
		return &Result{Error: "invoke tool is not enabled"}, nil
	}

	var p invokeParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.AgentID == "" {
		return &Result{Error: "agent_id is required"}, nil
	}
	if p.Prompt == "" {
		return &Result{Error: "prompt is required"}, nil
	}

	if t.agents == nil {
		return &Result{Error: "no agents available — agent store not configured"}, nil
	}

	// Resolve agent by ID
	ag, err := t.agents.GetAgent(p.AgentID)
	if err != nil {
		// List available agents for a helpful error
		agents, listErr := t.agents.ListAgents()
		if listErr != nil || len(agents) == 0 {
			return &Result{Error: fmt.Sprintf("agent %q not found", p.AgentID)}, nil
		}
		var names []string
		for _, a := range agents {
			names = append(names, fmt.Sprintf("%s %s (%s)", a.Emoji, a.Name, a.ID))
		}
		return &Result{Error: fmt.Sprintf("agent %q not found. Available agents:\n%s", p.AgentID, joinLines(names))}, nil
	}

	if p.Description == "" {
		p.Description = ag.Name
	}

	// Build agent config JSON for the child session
	agentConfig, _ := json.Marshal(map[string]any{
		"agentId":    ag.ID,
		"name":       ag.Name,
		"role":       ag.Role,
		"emoji":      ag.Emoji,
		"avatar":     ag.Avatar,
		"tone":       ag.Tone,
		"behavior":   ag.Behavior,
		"skillSlugs": ag.SkillSlugs,
		"metadata":   ag.Metadata,
	})

	sessionID := SessionIDFromContext(ctx)
	directory := DirectoryFromContext(ctx)
	modelID := ModelIDFromContext(ctx)
	providerID := ProviderIDFromContext(ctx)

	slog.Info("invoke: summoning agent",
		"agent", ag.Name,
		"emoji", ag.Emoji,
		"agentID", ag.ID,
		"description", p.Description,
		"parentSession", sessionID,
	)

	invokeCtx, cancel := context.WithTimeout(ctx, invokeTimeout)
	defer cancel()

	toolCallID := ToolCallIDFromContext(ctx)
	output, err := t.runner.RunSubAgentWithConfig(invokeCtx, p.Prompt, string(agentConfig), sessionID, directory, modelID, providerID, p.Description, toolCallID)
	if err != nil {
		slog.Error("invoke: agent failed", "agent", ag.Name, "err", err)
		return &Result{Error: fmt.Sprintf("agent %q (%s) failed: %v", ag.Name, ag.Emoji, err)}, nil
	}

	slog.Info("invoke: agent completed", "agent", ag.Name, "outputLength", len(output))
	return &Result{Output: output}, nil
}

func joinLines(lines []string) string {
	result := ""
	for _, l := range lines {
		result += "  - " + l + "\n"
	}
	return result
}
