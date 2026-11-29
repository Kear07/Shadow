package mcp

import "context"

// contextKey is an unexported type for context keys in this package.
type contextKey string

const (
	// shadowSessionIDKey is the context key for the Shadow session ID.
	// This is separate from the MCP protocol session (Mcp-Session-Id header)
	// and identifies which Shadow conversation triggered the tool call.
	shadowSessionIDKey contextKey = "shadowSessionID"
)

// WithShadowSessionID returns a context that carries the Shadow session ID.
// This is used by the engine to propagate session context to MCP clients,
// which then include it in requests (HTTP header or _meta param).
func WithShadowSessionID(ctx context.Context, sessionID string) context.Context {
	if sessionID == "" {
		return ctx
	}
	return context.WithValue(ctx, shadowSessionIDKey, sessionID)
}

// stripShadowSessionID returns a context with the Shadow session ID cleared.
// Used to prevent leaking internal session info to non-plugin MCP servers.
func stripShadowSessionID(ctx context.Context) context.Context {
	return context.WithValue(ctx, shadowSessionIDKey, "")
}

// ShadowSessionIDFromContext extracts the Shadow session ID from the context.
func ShadowSessionIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(shadowSessionIDKey).(string)
	return v
}
