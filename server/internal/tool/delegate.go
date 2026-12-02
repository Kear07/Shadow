package tool

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/flags"
)

// DelegateAsker is the interface for proposing a delegation and waiting for user decision.
// The returned channel sends a single DelegateReply with the user's chosen action.
type DelegateAsker interface {
	ProposeDelegation(requestID string) <-chan DelegateReply
	// CancelProposal removes a pending proposal so late user actions return 404.
	// Called when the tool times out or the context is cancelled.
	CancelProposal(requestID string)
}

// DelegateReply is the user response to a pending delegation proposal.
type DelegateReply struct {
	Action string // "accept", "inline", "discard"
}

// DelegateSessionRunner creates an INDEPENDENT session in the destination agent
// and sends the prompt to it. Unlike RunSubAgent (which creates a child session),
// this creates a top-level session visible in the sidebar under the target agent.
type DelegateSessionRunner interface {
	// CreateAgentSessionAndPrompt creates a new session linked to agentID,
	// sends the prompt to it (fire-and-forget), and returns the new session ID.
	// The session has NO parent — it's a standalone conversation in the agent.
	CreateAgentSessionAndPrompt(
		ctx context.Context,
		agentID, title, prompt, directory, providerID, modelID string,
	) (sessionID string, err error)
}

// DelegateTool allows the LLM to propose delegating a task to a specialist agent.
// The user sees a card with the agent's avatar, name, role, description, and reason,
// then chooses: accept (independent session), run here (synchronous in current chat), or discard.
//
// Controlled by feature flag FlagIsEnableDelegateAgent. When the flag is off:
//   - IsAvailable() returns false → tool is excluded from the LLM's tool list
//   - Execute() returns an error as a safety net
type DelegateTool struct {
	asker         DelegateAsker
	broadcaster   SSEBroadcaster
	sessionRunner DelegateSessionRunner // for async "accept" — independent session
	invokeRunner  InvokeAgentRunner     // for "run here" (= synchronous child session)
	agents        AgentLookup           // agent resolution
	flags         atomic.Value          // stores flags.FlagReader; nil-safe: treated as "enabled" when unset (dev/test)
}

// Compile-time checks.
var (
	_ Tool            = (*DelegateTool)(nil)
	_ ConditionalTool = (*DelegateTool)(nil)
)

// NewDelegateTool creates a new DelegateTool with all dependencies.
// Pass nil for flagReader to always enable (useful in tests).
func NewDelegateTool(
	asker DelegateAsker,
	broadcaster SSEBroadcaster,
	sessionRunner DelegateSessionRunner,
	invokeRunner InvokeAgentRunner,
	agents AgentLookup,
) *DelegateTool {
	return &DelegateTool{
		asker:         asker,
		broadcaster:   broadcaster,
		sessionRunner: sessionRunner,
		invokeRunner:  invokeRunner,
		agents:        agents,
	}
}

// SetFlagReader configures the feature flag reader after construction.
// This allows registering the tool early in main() and injecting flags later.
// Safe for concurrent use. Nil is a no-op (atomic.Value panics on Store(nil)).
func (t *DelegateTool) SetFlagReader(fr flags.FlagReader) {
	if fr != nil {
		t.flags.Store(fr)
	}
}

// IsAvailable implements ConditionalTool. Returns true when the feature flag
// is enabled (or when no FlagReader is configured, e.g. in tests).
func (t *DelegateTool) IsAvailable() bool {
	fr, _ := t.flags.Load().(flags.FlagReader)
	if fr == nil {
		return true // no flag manager → always available (dev/test mode)
	}
	return fr.IsEnabled(flags.FlagIsEnableDelegateAgent)
}

type delegateParams struct {
	AgentID     string `json:"agent_id"`
	Prompt      string `json:"prompt"`
	Description string `json:"description"`
	Reason      string `json:"reason,omitempty"`
}

func (t *DelegateTool) Name() string { return "delegate" }

func (t *DelegateTool) Description() string {
	return `Propose delegating a task to a specialist agent for asynchronous execution.

Unlike invoke (synchronous, blocks until done), delegate PROPOSES the delegation and the user
decides how to proceed:
- Accept: a NEW INDEPENDENT SESSION is created in the target agent — visible in the sidebar. The agent works autonomously while you continue.
- Run here: runs the agent right here in the current conversation (synchronous, blocks until the agent finishes)
- Discard: user cancels the delegation

Use this when:
- A task can be done independently and doesn't block your current work
- You want to suggest parallelism to the user
- The task would benefit from a specialist agent's persona

The user sees a card with the agent's avatar, name, role, and your description.
Choose the agent whose role best matches the task. Check <available-agents> in the system prompt for the list.`
}

func (t *DelegateTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"agent_id": {
				"type": "string",
				"description": "The ID of the agent to delegate to (from <available-agents>)"
			},
			"prompt": {
				"type": "string",
				"description": "Detailed instructions for the agent. Be specific about what you need."
			},
			"description": {
				"type": "string",
				"description": "A short (3-10 words) summary of the task shown in the proposal card"
			},
			"reason": {
				"type": "string",
				"description": "Brief explanation of WHY this should be delegated (shown to the user)"
			}
		},
		"required": ["agent_id", "prompt", "description"]
	}`)
}

const delegateTimeout = 2 * time.Minute

func (t *DelegateTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	// Safety net: if the LLM somehow calls delegate when the flag is off
	// (e.g. cached tool list, prompt injection), refuse gracefully.
	if !t.IsAvailable() {
		return &Result{Error: "delegate tool is not enabled"}, nil
	}

	var p delegateParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.AgentID == "" {
		return &Result{Error: "agent_id is required"}, nil
	}
	if p.Prompt == "" {
		return &Result{Error: "prompt is required"}, nil
	}
	if p.Description == "" {
		return &Result{Error: "description is required"}, nil
	}

	if t.agents == nil {
		return &Result{Error: "no agents available — agent store not configured"}, nil
	}

	// Resolve agent by ID
	ag, err := t.agents.GetAgent(p.AgentID)
	if err != nil {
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

	requestID := uuid.New().String()
	directory := DirectoryFromContext(ctx)
	sessionID := SessionIDFromContext(ctx)

	// Resolve the caller agent (who is proposing the delegation).
	callerName := "Ghost"
	callerEmoji := "🐺"
	if callerID := AgentIDFromContext(ctx); callerID != "" {
		if caller, callerErr := t.agents.GetAgent(callerID); callerErr == nil {
			callerName = caller.Name
			callerEmoji = caller.Emoji
		}
	}

	// Register proposal and get reply channel
	replyCh := t.asker.ProposeDelegation(requestID)

	// Truncate prompt for display (first 200 chars)
	promptPreview := p.Prompt
	if len(promptPreview) > 200 {
		promptPreview = promptPreview[:197] + "..."
	}

	// Emit SSE event so frontend shows the DelegateCard
	t.broadcaster.BroadcastRaw(directory, map[string]any{
		"type": "delegate.proposed",
		"properties": map[string]any{
			"id":        requestID,
			"sessionID": sessionID,
			"agent": map[string]any{
				"id":     ag.ID,
				"name":   ag.Name,
				"emoji":  ag.Emoji,
				"avatar": ag.Avatar,
				"role":   ag.Role,
			},
			"caller": map[string]any{
				"name":  callerName,
				"emoji": callerEmoji,
			},
			"description": p.Description,
			"reason":      p.Reason,
			"prompt":      promptPreview,
		},
	})

	slog.Info("delegate: proposal sent, waiting for user decision",
		"agent", ag.Name,
		"description", p.Description,
		"requestID", requestID,
	)

	// Wait for user decision with timeout
	timeoutCtx, cancel := context.WithTimeout(ctx, delegateTimeout)
	defer cancel()

	select {
	case reply := <-replyCh:
		return t.handleReply(ctx, reply, ag, p, sessionID, directory, callerName, callerEmoji)

	case <-timeoutCtx.Done():
		// Cleanup: remove the pending proposal so late user clicks return 404.
		t.asker.CancelProposal(requestID)

		if errors.Is(ctx.Err(), context.Canceled) {
			return &Result{Error: "delegação cancelada"}, nil
		}
		return &Result{Error: "proposta de delegação expirou após 2 minutos — usuário não respondeu"}, nil
	}
}

// handleReply processes the user's decision.
func (t *DelegateTool) handleReply(
	ctx context.Context,
	reply DelegateReply,
	ag *AgentInfo,
	p delegateParams,
	sessionID, directory string,
	callerName, callerEmoji string,
) (*Result, error) {
	switch reply.Action {
	case "accept":
		return t.handleAccept(ctx, ag, p, directory, callerName, callerEmoji)
	case "inline":
		return t.handleInline(ctx, ag, p, sessionID, directory)
	case "discard":
		slog.Info("delegate: discarded by user", "agent", ag.Name, "description", p.Description)
		return &Result{Output: fmt.Sprintf("[Delegation to %s %s discarded by user]", ag.Emoji, ag.Name)}, nil
	default:
		return &Result{Error: fmt.Sprintf("unknown delegate action: %q", reply.Action)}, nil
	}
}

// handleAccept creates an INDEPENDENT session in the target agent and sends the
// prompt to it. The session appears in the sidebar under the destination agent —
// it is NOT a child of the current session.
func (t *DelegateTool) handleAccept(
	ctx context.Context,
	ag *AgentInfo,
	p delegateParams,
	directory string,
	callerName, callerEmoji string,
) (*Result, error) {
	modelID := ModelIDFromContext(ctx)
	providerID := ProviderIDFromContext(ctx)

	slog.Info("delegate: accepted — creating independent session",
		"agent", ag.Name,
		"caller", callerName,
		"description", p.Description,
	)

	// Prefix the prompt so the destination agent knows who delegated and why.
	delegatedPrompt := fmt.Sprintf(
		"[Tarefa delegada por %s %s]\nDescrição: %s\n\n%s",
		callerEmoji, callerName, p.Description, p.Prompt,
	)

	newSessionID, err := t.sessionRunner.CreateAgentSessionAndPrompt(
		ctx, ag.ID, p.Description, delegatedPrompt, directory, providerID, modelID,
	)
	if err != nil {
		slog.Error("delegate: failed to create agent session",
			"agent", ag.Name,
			"err", err,
		)
		return &Result{Error: fmt.Sprintf("failed to delegate to %s %s: %v", ag.Emoji, ag.Name, err)}, nil
	}

	slog.Info("delegate: independent session created",
		"agent", ag.Name,
		"sessionID", newSessionID,
		"description", p.Description,
	)

	// Broadcast so frontend can reload sessions in the sidebar
	t.broadcaster.BroadcastRaw(directory, map[string]any{
		"type": "delegate.accepted",
		"properties": map[string]any{
			"sessionID": newSessionID,
			"agent": map[string]any{
				"id":     ag.ID,
				"name":   ag.Name,
				"emoji":  ag.Emoji,
				"avatar": ag.Avatar,
				"role":   ag.Role,
			},
			"caller": map[string]any{
				"name":  callerName,
				"emoji": callerEmoji,
			},
			"description": p.Description,
		},
	})

	return &Result{
		Output: fmt.Sprintf(
			"✅ Task delegated to %s %s (by %s %s). A new independent session was created (ID: %s). "+
				"The agent is now working autonomously — the user can see it in the sidebar under %s.",
			ag.Emoji, ag.Name, callerEmoji, callerName, newSessionID, ag.Name,
		),
	}, nil
}

// handleInline runs the agent synchronously in the current conversation, like invoke.
func (t *DelegateTool) handleInline(
	ctx context.Context,
	ag *AgentInfo,
	p delegateParams,
	sessionID, directory string,
) (*Result, error) {
	modelID := ModelIDFromContext(ctx)
	providerID := ProviderIDFromContext(ctx)
	toolCallID := ToolCallIDFromContext(ctx)

	slog.Info("delegate: inline (synchronous)",
		"agent", ag.Name,
		"description", p.Description,
	)

	// Build agent config JSON for the child session (same as invoke)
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

	invokeCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()

	output, err := t.invokeRunner.RunSubAgentWithConfig(
		invokeCtx, p.Prompt, string(agentConfig),
		sessionID, directory, modelID, providerID,
		p.Description, toolCallID,
	)
	if err != nil {
		slog.Error("delegate: inline agent failed", "agent", ag.Name, "err", err)
		return &Result{Error: fmt.Sprintf("agent %q (%s) failed: %v", ag.Name, ag.Emoji, err)}, nil
	}

	slog.Info("delegate: inline agent completed", "agent", ag.Name, "outputLength", len(output))
	return &Result{Output: output}, nil
}
