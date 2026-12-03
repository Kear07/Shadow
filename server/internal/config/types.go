package config

import (
	"encoding/json"
	"fmt"
)

// Config represents the ghost-server configuration, loaded from opencode.json.
type Config struct {
	Schema     string               `json:"$schema,omitempty"`
	Provider   string               `json:"provider,omitempty"`
	Model      string               `json:"model,omitempty"`
	Agent      AgentConfig          `json:"agent"`
	Tools      map[string]any       `json:"tools"`
	Permission map[string]any       `json:"permission"`
	MCP        map[string]MCPConfig `json:"mcp"`
	Skills     SkillsConfig         `json:"skills,omitempty"`
	Heartbeat  HeartbeatConfig      `json:"heartbeat"`
	Plugins    map[string]PluginRef `json:"plugins,omitempty"`
	Safety     SafetyConfig         `json:"safety,omitempty"`
}

// PluginRef tracks a registered plugin and its MCP key in the config.
type PluginRef struct {
	Name    string `json:"name"`
	Version string `json:"version"`
	MCPKey  string `json:"mcpKey,omitempty"` // key in Config.MCP map
	Enabled bool   `json:"enabled"`
}

// SkillsConfig holds skills-related configuration.
type SkillsConfig struct {
	Disabled []string `json:"disabled,omitempty"` // unique IDs (source:slug) of disabled skills
}

// AgentConfig holds agent-level settings.
type AgentConfig struct {
	Compaction CompactionConfig `json:"compaction"`
}

// CompactionConfig controls conversation compaction behavior.
type CompactionConfig struct {
	Prompt         string  `json:"prompt"`
	Threshold      float64 `json:"threshold,omitempty"`      // fraction of context window that triggers compaction (0.0-1.0, default 0.90)
	RecentMessages int     `json:"recentMessages,omitempty"` // number of recent messages to preserve verbatim after compaction (default 6)
}

// EffectiveThreshold returns the configured threshold or the default (0.90).
func (c CompactionConfig) EffectiveThreshold() float64 {
	if c.Threshold > 0 && c.Threshold <= 1.0 {
		return c.Threshold
	}
	return 0.90
}

// EffectiveRecentMessages returns the configured count or the default (6).
func (c CompactionConfig) EffectiveRecentMessages() int {
	if c.RecentMessages > 0 {
		return c.RecentMessages
	}
	return 6
}

// HeartbeatConfig controla o sistema proativo de heartbeat do agente.
// Quando habilitado, o agente periodicamente "acorda" e executa o
// checklist do HEARTBEAT.md. Se nada precisa de atenção, permanece silencioso.
type HeartbeatConfig struct {
	Enabled       bool               `json:"enabled"`                 // se o heartbeat está ativo (padrão: false)
	Interval      string             `json:"interval"`                // intervalo de tick: "15m", "30m", "1h", "2h", "4h" (padrão: "4h")
	Prompt        string             `json:"prompt,omitempty"`        // override personalizado do prompt da mensagem do heartbeat
	Model         string             `json:"model,omitempty"`         // override de modelo (usar modelo mais barato para economizar tokens)
	AllowedModels []string           `json:"allowedModels,omitempty"` // lista de IDs de modelo permitidos no seletor da UI (ex: ["github-copilot/claude-haiku-4.5","anthropic/claude-haiku-4-5"])
	AckMaxChars   int                `json:"ackMaxChars"`             // máximo de chars após remover HEARTBEAT_OK antes de suprimir (padrão: 300)
	ActiveHours   *ActiveHoursConfig `json:"activeHours,omitempty"`   // restringe heartbeats a uma janela de tempo
}

// ActiveHoursConfig restringe heartbeats a uma janela de tempo específica.
// Fora dessa janela, heartbeats são silenciosamente ignorados (custo zero).
type ActiveHoursConfig struct {
	Start    string `json:"start"`    // horário de início no formato HH:MM (ex: "08:00")
	End      string `json:"end"`      // horário de fim no formato HH:MM (ex: "22:00")
	Timezone string `json:"timezone"` // timezone IANA (ex: "America/Sao_Paulo"), fallback para UTC
}

// HeartbeatUsage contém o consumo agregado de tokens de uma sessão de sub-agente do heartbeat.
// Vive em config (não em heartbeat) para evitar dependência circular engine→heartbeat.
type HeartbeatUsage struct {
	SessionID       string `json:"sessionId,omitempty"`
	Model           string `json:"model,omitempty"`
	TokensInput     int    `json:"tokensInput,omitempty"`
	TokensOutput    int    `json:"tokensOutput,omitempty"`
	CacheReadTokens int    `json:"cacheReadTokens,omitempty"`
}

// MCPConfig describes a Model Context Protocol server connection.
// Supports both local (command) and remote (url) MCP servers.
type MCPConfig struct {
	Type               string            `json:"type,omitempty"`               // "local" or "remote"
	Command            StringOrArray     `json:"command,omitempty"`            // command as string or array of strings
	Args               []string          `json:"args,omitempty"`               // additional args (if command is a string)
	Env                map[string]string `json:"env,omitempty"`                // env vars (legacy key)
	Environment        map[string]string `json:"environment,omitempty"`        // env vars (opencode.json key)
	URL                string            `json:"url,omitempty"`                // remote MCP server URL
	Headers            map[string]string `json:"headers,omitempty"`            // custom HTTP headers for remote MCP servers (e.g. Authorization)
	OAuth              *OAuthConfig      `json:"oauth,omitempty"`              // OAuth 2.0 config (nil = auto-detect, false-like = disabled)
	Timeout            int               `json:"timeout,omitempty"`            // per-call timeout in seconds (default 60)
	Enabled            *bool             `json:"enabled,omitempty"`            // nil = true
	PerSession         bool              `json:"perSession,omitempty"`         // when true, each session gets its own MCP server instance (process isolation)
	PerSessionArgs     []string          `json:"perSessionArgs,omitempty"`     // extra args appended only to per-session instances (e.g. ["--isolated"])
	PerSessionIsolated bool              `json:"perSessionIsolated,omitempty"` // shorthand: adds --isolated flag to per-session instances (ephemeral browser, no disk state)
	IdleTimeout        int               `json:"idleTimeout,omitempty"`        // idle timeout in minutes for per-session clients (default: 10)
}

// OAuthConfig controls OAuth 2.0 authentication for remote MCP servers.
// If nil, OAuth auto-detection is enabled (probes .well-known).
// If Disabled is true, OAuth is explicitly disabled (use static headers instead).
// If ClientID is set, dynamic client registration (RFC 7591) is skipped and
// the pre-registered client credentials are used directly.
type OAuthConfig struct {
	Disabled     bool   `json:"disabled,omitempty"`     // explicitly disable OAuth auto-detection
	ClientID     string `json:"clientId,omitempty"`     // pre-registered OAuth client ID (skips dynamic registration)
	ClientSecret string `json:"clientSecret,omitempty"` // OAuth client secret for confidential clients (sent via client_secret_post)
}

// MayRequireOAuth returns whether this MCP server may need OAuth.
// True when the server is remote (URL is set) and OAuth is not explicitly
// disabled. This doesn't guarantee the server supports OAuth — it means
// the client should attempt discovery if it gets a 401.
func (m MCPConfig) MayRequireOAuth() bool {
	if m.URL == "" {
		return false // local servers don't use OAuth
	}
	if m.OAuth != nil && m.OAuth.Disabled {
		return false
	}
	return true
}

// IsEnabled returns whether this MCP server is enabled.
func (m MCPConfig) IsEnabled() bool {
	return m.Enabled == nil || *m.Enabled
}

// GetTimeout returns the per-call timeout for this MCP server.
// Returns the configured value, or 60 seconds as default.
func (m MCPConfig) GetTimeout() int {
	if m.Timeout > 0 {
		return m.Timeout
	}
	return 60
}

// GetIdleTimeout returns the idle timeout in minutes for per-session clients.
// Returns the configured value, or 10 minutes as default.
func (m MCPConfig) GetIdleTimeout() int {
	if m.IdleTimeout > 0 {
		return m.IdleTimeout
	}
	return 10
}

// GetCommand returns the executable name.
func (m MCPConfig) GetCommand() string {
	if len(m.Command) > 0 {
		return m.Command[0]
	}
	return ""
}

// GetArgs returns the full argument list (command[1:] + args).
func (m MCPConfig) GetArgs() []string {
	var result []string
	if len(m.Command) > 1 {
		result = append(result, m.Command[1:]...)
	}
	result = append(result, m.Args...)
	return result
}

// GetEnv returns merged environment variables (environment takes precedence over env).
func (m MCPConfig) GetEnv() map[string]string {
	merged := make(map[string]string)
	for k, v := range m.Env {
		merged[k] = v
	}
	for k, v := range m.Environment {
		merged[k] = v
	}
	return merged
}

// StringOrArray is a type that can unmarshal from either a JSON string or an array of strings.
type StringOrArray []string

func (s *StringOrArray) UnmarshalJSON(data []byte) error {
	// Try array first
	var arr []string
	if err := json.Unmarshal(data, &arr); err == nil {
		*s = arr
		return nil
	}
	// Try single string
	var str string
	if err := json.Unmarshal(data, &str); err == nil {
		*s = []string{str}
		return nil
	}
	return fmt.Errorf("command must be a string or array of strings")
}

func (s StringOrArray) MarshalJSON() ([]byte, error) {
	if len(s) == 1 {
		return json.Marshal(s[0])
	}
	return json.Marshal([]string(s))
}

// SafetyConfig é um placeholder para configurações de segurança futuras.
// Atualmente vazio — hard-blocks são built-in e remotos (Houston) apenas.
// Soft-blocks com config local serão adicionados em uma PR futura.
type SafetyConfig struct{}
