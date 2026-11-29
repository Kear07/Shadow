package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestLoadMissingConfig(t *testing.T) {
	dir := t.TempDir()
	cfg, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	// Should return zero-value config, not an error
	if cfg.Provider != "" {
		t.Errorf("Provider = %q, want empty", cfg.Provider)
	}
}

func TestLoadValidConfig(t *testing.T) {
	dir := t.TempDir()

	cfgData := `{
		"provider": "github-copilot",
		"model": "claude-opus-4.6",
		"permission": {"*": "allow"},
		"mcp": {
			"test-server": {
				"command": "node",
				"args": ["server.js"],
				"enabled": true
			}
		}
	}`
	os.WriteFile(filepath.Join(dir, "opencode.json"), []byte(cfgData), 0644)

	cfg, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.Provider != "github-copilot" {
		t.Errorf("Provider = %q, want %q", cfg.Provider, "github-copilot")
	}
	if cfg.Model != "claude-opus-4.6" {
		t.Errorf("Model = %q, want %q", cfg.Model, "claude-opus-4.6")
	}
	if cfg.MCP["test-server"].GetCommand() != "node" {
		t.Errorf("MCP command = %q, want %q", cfg.MCP["test-server"].GetCommand(), "node")
	}
}

// ---------------------------------------------------------------------------
// StringOrArray tests
// ---------------------------------------------------------------------------

func TestStringOrArrayFromString(t *testing.T) {
	var s StringOrArray
	err := json.Unmarshal([]byte(`"node"`), &s)
	if err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if len(s) != 1 || s[0] != "node" {
		t.Errorf("got %v, want [node]", s)
	}
}

func TestStringOrArrayFromArray(t *testing.T) {
	var s StringOrArray
	err := json.Unmarshal([]byte(`["node", "server.js"]`), &s)
	if err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if len(s) != 2 || s[0] != "node" || s[1] != "server.js" {
		t.Errorf("got %v, want [node server.js]", s)
	}
}

func TestStringOrArrayMarshalSingle(t *testing.T) {
	s := StringOrArray{"node"}
	data, err := json.Marshal(s)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if string(data) != `"node"` {
		t.Errorf("got %s, want %q", data, "node")
	}
}

func TestStringOrArrayMarshalMultiple(t *testing.T) {
	s := StringOrArray{"node", "server.js"}
	data, err := json.Marshal(s)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if string(data) != `["node","server.js"]` {
		t.Errorf("got %s, want %s", data, `["node","server.js"]`)
	}
}

// ---------------------------------------------------------------------------
// MCPConfig tests
// ---------------------------------------------------------------------------

func TestMCPConfigIsEnabled(t *testing.T) {
	// nil enabled = true (default)
	cfg := MCPConfig{}
	if !cfg.IsEnabled() {
		t.Error("expected enabled when Enabled is nil")
	}

	enabled := true
	cfg.Enabled = &enabled
	if !cfg.IsEnabled() {
		t.Error("expected enabled when Enabled is true")
	}

	disabled := false
	cfg.Enabled = &disabled
	if cfg.IsEnabled() {
		t.Error("expected disabled when Enabled is false")
	}
}

func TestMCPConfigGetCommand(t *testing.T) {
	cfg := MCPConfig{Command: StringOrArray{"node", "server.js"}}
	if cmd := cfg.GetCommand(); cmd != "node" {
		t.Errorf("GetCommand = %q, want %q", cmd, "node")
	}

	empty := MCPConfig{}
	if cmd := empty.GetCommand(); cmd != "" {
		t.Errorf("GetCommand = %q, want empty", cmd)
	}
}

func TestMCPConfigGetArgs(t *testing.T) {
	cfg := MCPConfig{
		Command: StringOrArray{"node", "server.js", "--port=3000"},
		Args:    []string{"--verbose"},
	}
	args := cfg.GetArgs()
	if len(args) != 3 {
		t.Fatalf("len = %d, want 3", len(args))
	}
	if args[0] != "server.js" || args[1] != "--port=3000" || args[2] != "--verbose" {
		t.Errorf("args = %v", args)
	}
}

func TestMCPConfigMayRequireOAuth(t *testing.T) {
	// Local server (no URL) → false
	local := MCPConfig{Command: StringOrArray{"node"}}
	if local.MayRequireOAuth() {
		t.Error("expected false for local server")
	}

	// Remote with no OAuth config → true (auto-detect)
	remote := MCPConfig{URL: "https://mcp.example.com"}
	if !remote.MayRequireOAuth() {
		t.Error("expected true for remote server without OAuth config")
	}

	// Remote with OAuth explicitly disabled → false
	remoteDisabled := MCPConfig{
		URL:   "https://mcp.example.com",
		OAuth: &OAuthConfig{Disabled: true},
	}
	if remoteDisabled.MayRequireOAuth() {
		t.Error("expected false when OAuth explicitly disabled")
	}

	// Remote with OAuth not disabled → true
	remoteEnabled := MCPConfig{
		URL:   "https://mcp.example.com",
		OAuth: &OAuthConfig{Disabled: false},
	}
	if !remoteEnabled.MayRequireOAuth() {
		t.Error("expected true when OAuth not disabled")
	}
}

func TestMCPConfigGetTimeout(t *testing.T) {
	// Default timeout (0 → 60)
	cfg := MCPConfig{}
	if cfg.GetTimeout() != 60 {
		t.Errorf("expected default timeout 60, got %d", cfg.GetTimeout())
	}

	// Custom timeout
	cfg = MCPConfig{Timeout: 120}
	if cfg.GetTimeout() != 120 {
		t.Errorf("expected timeout 120, got %d", cfg.GetTimeout())
	}

	// Negative timeout → default
	cfg = MCPConfig{Timeout: -1}
	if cfg.GetTimeout() != 60 {
		t.Errorf("expected default timeout 60 for negative, got %d", cfg.GetTimeout())
	}
}

func TestStringOrArrayInvalidInput(t *testing.T) {
	var s StringOrArray
	// Invalid JSON (not string or array)
	err := json.Unmarshal([]byte(`123`), &s)
	if err == nil {
		t.Error("expected error for non-string/non-array input")
	}
}

func TestMCPConfigGetEnv(t *testing.T) {
	cfg := MCPConfig{
		Env:         map[string]string{"A": "1", "B": "old"},
		Environment: map[string]string{"B": "new", "C": "3"},
	}
	env := cfg.GetEnv()
	if env["A"] != "1" {
		t.Errorf("A = %q, want %q", env["A"], "1")
	}
	if env["B"] != "new" {
		t.Errorf("B = %q, want %q (environment should override env)", env["B"], "new")
	}
	if env["C"] != "3" {
		t.Errorf("C = %q, want %q", env["C"], "3")
	}
}

func TestMCPConfigGetIdleTimeout(t *testing.T) {
	tests := []struct {
		name string
		cfg  MCPConfig
		want int
	}{
		{"default (zero)", MCPConfig{}, 10},
		{"custom 60", MCPConfig{IdleTimeout: 60}, 60},
		{"custom 5", MCPConfig{IdleTimeout: 5}, 5},
		{"negative", MCPConfig{IdleTimeout: -1}, 10},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := tt.cfg.GetIdleTimeout(); got != tt.want {
				t.Errorf("GetIdleTimeout() = %d, want %d", got, tt.want)
			}
		})
	}
}

func TestMCPConfigIdleTimeoutJSON(t *testing.T) {
	raw := `{"perSession": true, "idleTimeout": 30, "command": "npx"}`
	var cfg MCPConfig
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if cfg.IdleTimeout != 30 {
		t.Errorf("IdleTimeout = %d, want 30", cfg.IdleTimeout)
	}
	if !cfg.PerSession {
		t.Error("PerSession should be true")
	}
}

func TestMCPConfigIdleTimeoutOmitted(t *testing.T) {
	raw := `{"perSession": true, "command": "npx"}`
	var cfg MCPConfig
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if cfg.IdleTimeout != 0 {
		t.Errorf("IdleTimeout = %d, want 0 (omitempty default)", cfg.IdleTimeout)
	}
}
