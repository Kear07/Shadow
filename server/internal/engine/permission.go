package engine

import (
	"context"
	"fmt"
	"log/slog"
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

// CheckPermission returns true if the tool is allowed to execute without user
// approval. If approval is needed, it emits an SSE event and blocks until the
// user responds.
func (pm *PermissionManager) CheckPermission(ctx context.Context, toolName string, toolInput string, sessionID, directory string) (bool, error) {
	if pm == nil || pm.config == nil {
		// No permission config → default: allow non-destructive, ask for destructive
		if !isDestructive(toolName) {
			return true, nil
		}
	} else {
		// Check specific tool permission
		if perm, ok := pm.config[toolName]; ok {
			if permStr, ok := perm.(string); ok {
				if permStr == "allow" {
					return true, nil
				}
				if permStr == "deny" {
					return false, fmt.Errorf("tool %q is denied by permission config", toolName)
				}
			}
		}

		// Check wildcard
		if perm, ok := pm.config["*"]; ok {
			if permStr, ok := perm.(string); ok {
				if permStr == "allow" {
					return true, nil
				}
				if permStr == "deny" {
					return false, fmt.Errorf("all tools denied by permission config")
				}
			}
		}

		// No explicit config and not destructive → allow
		if !isDestructive(toolName) {
			return true, nil
		}
	}

	// Need to ask user for permission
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
