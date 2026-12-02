package engine

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
)

// PermissionManager checks if tool execution is permitted and requests user
// approval when needed.
type PermissionManager struct {
	config    map[string]any // permission config from opencode.json
	questions *api.QuestionManager
	hub       *api.SSEHub
}

// NewPermissionManager creates a new PermissionManager.
func NewPermissionManager(config map[string]any, questions *api.QuestionManager, hub *api.SSEHub) *PermissionManager {
	return &PermissionManager{
		config:    config,
		questions: questions,
		hub:       hub,
	}
}

// UpdateConfig replaces the permission config at runtime.
func (pm *PermissionManager) UpdateConfig(config map[string]any) {
	pm.config = config
}

// destructiveTools are tools that modify the filesystem or execute commands.
var destructiveTools = map[string]bool{
	"bash":           true,
	"write":          true,
	"edit":           true,
	"webfetch":       false, // read-only
	"read":           false,
	"glob":           false,
	"grep":           false,
	"todowrite":      false, // session-scoped todo list
	"question":       false,
	"task":           false,
	"memory_save":    false,
	"memory_search":  false,
	"memory_list":    false,
	"plans":          false,
	"suggest_plugin": false, // read-only: suggests plugins, never modifies anything
	"suggest_skill":  false, // read-only: suggests skills, never modifies anything
}

const permissionTimeout = 5 * time.Minute

// permissionDecision is the outcome of resolving a tool call against the
// permission config and the path it touches.
type permissionDecision int

const (
	// permissionAllow runs the tool without asking.
	permissionAllow permissionDecision = iota
	// permissionDeny refuses the tool with an error.
	permissionDeny
	// permissionAsk waits for the user's answer.
	permissionAsk
)

// permissionVerdict carries the decision plus what the caller needs to act on it.
type permissionVerdict struct {
	decision permissionDecision
	// path is the system path that forced the ask; empty for a destructive-tool ask.
	path string
	// err is the refusal reason, set only on permissionDeny.
	err error
}

// decide resolves a tool call without side effects: it never asks the user and
// never runs anything, so the rules can be tested on their own.
func (pm *PermissionManager) decide(toolName, toolInput, directory string) permissionVerdict {
	// An explicit deny in the config always wins, sensitive path or not.
	if pm != nil && pm.config != nil {
		if perm, ok := stringPermission(pm.config[toolName]); ok && perm == "deny" {
			return permissionVerdict{
				decision: permissionDeny,
				err:      fmt.Errorf("tool %q is denied by permission config", toolName),
			}
		}
		if perm, ok := stringPermission(pm.config["*"]); ok && perm == "deny" {
			return permissionVerdict{
				decision: permissionDeny,
				err:      fmt.Errorf("all tools denied by permission config"),
			}
		}
	}

	// A system folder is never touched on a blanket "allow": ask the user first.
	if sensitive, ok := sensitivePathInCall(toolName, toolInput, directory); ok {
		return permissionVerdict{decision: permissionAsk, path: sensitive}
	}

	if pm == nil || pm.config == nil {
		// No permission config → default: allow non-destructive, ask for destructive
		if !isDestructive(toolName) {
			return permissionVerdict{decision: permissionAllow}
		}
		return permissionVerdict{decision: permissionAsk}
	}

	// Check specific tool permission
	if perm, ok := stringPermission(pm.config[toolName]); ok && perm == "allow" {
		return permissionVerdict{decision: permissionAllow}
	}

	// Check wildcard
	if perm, ok := stringPermission(pm.config["*"]); ok && perm == "allow" {
		return permissionVerdict{decision: permissionAllow}
	}

	// No explicit config and not destructive → allow
	if !isDestructive(toolName) {
		return permissionVerdict{decision: permissionAllow}
	}

	return permissionVerdict{decision: permissionAsk}
}

// stringPermission reads a permission value. The config may hold it as a string
// ("allow"/"deny") or as an object the server does not interpret.
func stringPermission(value any) (string, bool) {
	perm, ok := value.(string)
	return perm, ok
}

// CheckPermission returns true if the tool is allowed to execute without user
// approval. If approval is needed, it emits an SSE event and blocks until the
// user responds.
func (pm *PermissionManager) CheckPermission(ctx context.Context, toolName string, toolInput string, sessionID, directory string) (bool, error) {
	verdict := pm.decide(toolName, toolInput, directory)

	switch verdict.decision {
	case permissionAllow:
		return true, nil
	case permissionDeny:
		return false, verdict.err
	}

	if verdict.path != "" {
		return pm.askSensitivePath(ctx, toolName, verdict.path, sessionID, directory)
	}
	return pm.askPermission(ctx, toolName, toolInput, sessionID, directory)
}

func (pm *PermissionManager) askPermission(ctx context.Context, toolName, toolInput, sessionID, directory string) (bool, error) {
	requestID := uuid.New().String()

	slog.Info("requesting permission", "tool", toolName, "requestID", requestID, "sessionID", sessionID)

	// Register the question
	replyCh := pm.questions.Ask(requestID)

	// Emit SSE event
	pm.hub.Broadcast(directory, api.SSEEvent{
		Type: "permission.asked",
		Properties: map[string]any{
			"requestID": requestID,
			"sessionID": sessionID,
			"tool":      toolName,
			"input":     toolInput,
		},
	})

	// Wait for reply
	timeoutCtx, cancel := context.WithTimeout(ctx, permissionTimeout)
	defer cancel()

	select {
	case reply := <-replyCh:
		if reply.Rejected {
			slog.Info("permission rejected", "tool", toolName, "requestID", requestID)
			return false, nil
		}
		slog.Info("permission granted", "tool", toolName, "requestID", requestID)
		return true, nil

	case <-timeoutCtx.Done():
		if ctx.Err() != nil {
			return false, fmt.Errorf("permission check cancelled")
		}
		return false, fmt.Errorf("permission check timed out for tool %q", toolName)
	}
}

// sensitivePathAnswers are the two options the user gets when a tool wants to
// touch a system folder.
const (
	sensitivePathAllowAnswer = "Permitir"
	sensitivePathDenyAnswer  = "Negar"
)

// askSensitivePath asks the user, through the same question flow the agent
// already uses, whether a tool may touch a system folder. It never runs the
// tool on its own: a rejection, a timeout or a missing answer channel all
// refuse it, and the refusal comes back to the model as a clear error.
func (pm *PermissionManager) askSensitivePath(ctx context.Context, toolName, sensitivePath, sessionID, directory string) (bool, error) {
	if pm == nil || pm.questions == nil {
		return false, fmt.Errorf("acesso a %q negado: pasta de sistema e sem canal para confirmar com o usuário", sensitivePath)
	}

	requestID := uuid.New().String()

	slog.Info("requesting permission for sensitive path",
		"tool", toolName, "path", sensitivePath, "requestID", requestID, "sessionID", sessionID)

	replyCh := pm.questions.AskWithDirectory(requestID, directory)

	// The web renders question.asked as a wizard and posts the answer back to
	// /question/{id}/reply, so this is a real prompt, not an auto-approval.
	if pm.hub != nil {
		pm.hub.BroadcastRaw(directory, map[string]any{
			"type": "question.asked",
			"properties": map[string]any{
				"id":        requestID,
				"sessionID": sessionID,
				"questions": []map[string]any{
					{
						"question": fmt.Sprintf("A ferramenta %q quer acessar %s, que fica numa pasta de sistema. Pode?", toolName, sensitivePath),
						"header":   "Pasta de sistema",
						"options": []map[string]any{
							{"label": sensitivePathAllowAnswer, "description": "Executa esta chamada"},
							{"label": sensitivePathDenyAnswer, "description": "Não executa e devolve erro"},
						},
						"multiple": false,
						"custom":   false,
					},
				},
			},
		})
	}

	timeoutCtx, cancel := context.WithTimeout(ctx, permissionTimeout)
	defer cancel()

	select {
	case reply := <-replyCh:
		if !reply.Rejected && answerAllows(reply.Answers) {
			slog.Info("sensitive path allowed", "tool", toolName, "path", sensitivePath, "requestID", requestID)
			return true, nil
		}
		slog.Info("sensitive path denied", "tool", toolName, "path", sensitivePath, "requestID", requestID)
		return false, fmt.Errorf("acesso a %q negado pelo usuário: pasta de sistema", sensitivePath)

	case <-timeoutCtx.Done():
		pm.questions.Cancel(requestID)
		if ctx.Err() != nil {
			return false, fmt.Errorf("confirmação de acesso a %q cancelada", sensitivePath)
		}
		return false, fmt.Errorf("confirmação de acesso a %q expirou sem resposta", sensitivePath)
	}
}

// answerAllows reports whether the user picked the allow option. Answers arrive
// as a list of lists of strings, one list per question.
func answerAllows(answers []any) bool {
	for _, answer := range answers {
		switch value := answer.(type) {
		case string:
			if isAllowAnswer(value) {
				return true
			}
		case []string:
			for _, item := range value {
				if isAllowAnswer(item) {
					return true
				}
			}
		case []any:
			for _, item := range value {
				if text, ok := item.(string); ok && isAllowAnswer(text) {
					return true
				}
			}
		}
	}
	return false
}

func isAllowAnswer(answer string) bool {
	return strings.EqualFold(strings.TrimSpace(answer), sensitivePathAllowAnswer)
}

func isDestructive(name string) bool {
	destructive, ok := destructiveTools[name]
	if !ok {
		// Unknown tools are considered destructive
		return true
	}
	return destructive
}

// PermissionContextKey is the context key for the PermissionManager.
type permissionContextKey struct{}

// ContextWithPermission adds a PermissionManager to the context.
func ContextWithPermission(ctx context.Context, pm *PermissionManager) context.Context {
	return context.WithValue(ctx, permissionContextKey{}, pm)
}

// PermissionFromContext extracts the PermissionManager from context.
func PermissionFromContext(ctx context.Context) *PermissionManager {
	pm, _ := ctx.Value(permissionContextKey{}).(*PermissionManager)
	return pm
}


===== PATCH 1: server/internal/api/sse.go (linha 399) =====

De:
    ch := make(chan SSEEvent, 256)
Para:
    ch := make(chan SSEEvent, ringBufferCapacity)

===== PATCH 2: .github/workflows/ci.yml =====

actions/checkout@v4  ->  actions/checkout@v5   (3 ocorrencias: jobs go, web, launcher)
actions/setup-go@v5  ->  actions/setup-go@v6   (2 ocorrencias: jobs go, launcher)
