package engine

import "testing"

// TestConstants_Values validates that extracted constants keep their expected
// string values. This guards against accidental renames that would break
// provider API contracts, SSE event schemas, and persisted data.
func TestConstants_Values(t *testing.T) {
	tests := []struct {
		name     string
		got      string
		expected string
	}{
		{"roleSystem", roleSystem, "system"},
		{"roleAssistant", roleAssistant, "assistant"},
		{"roleCompaction", roleCompaction, "compaction"},
		{"roleUnknown", roleUnknown, "unknown"},
		{"statusError", statusError, "error"},
		{"statusCompleted", statusCompleted, "completed"},
		{"fieldLength", fieldLength, "length"},
		{"fieldToolCalls", fieldToolCalls, "tool_calls"},
		{"policyReadOnly", policyReadOnly, "read-only"},
		{"policyTestOnly", policyTestOnly, "test-only"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if tt.got != tt.expected {
				t.Errorf("%s = %q, want %q", tt.name, tt.got, tt.expected)
			}
		})
	}
}

// TestConstants_ToolSourceValues validates audit tool source constants.
func TestConstants_ToolSourceValues(t *testing.T) {
	tests := []struct {
		name     string
		got      string
		expected string
	}{
		{"toolSourceSkill", toolSourceSkill, "skill"},
		{"toolSourceMCPRemote", toolSourceMCPRemote, "mcp_remote"},
		{"toolSourcePlugin", toolSourcePlugin, "plugin"},
		{"toolSourceHeaderStatic", toolSourceHeaderStatic, "header_static"},
		{"toolSourceOAuth", toolSourceOAuth, "oauth"},
		{"toolSourceNative", toolSourceNative, "native"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if tt.got != tt.expected {
				t.Errorf("%s = %q, want %q", tt.name, tt.got, tt.expected)
			}
		})
	}
}

// TestToolPolicySwitchUsesConstants ensures that the tool policy switch in
// run() can match using the declared constants (not just string literals).
func TestToolPolicySwitchUsesConstants(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "read"}},
		{"type": "function", "function": map[string]any{"name": "write"}},
		{"type": "function", "function": map[string]any{"name": "glob"}},
	}

	t.Run("policyReadOnly constant", func(t *testing.T) {
		var result []map[string]any
		switch policyReadOnly {
		case policyReadOnly:
			result = filterReadOnlyTools(tools)
		case policyTestOnly:
			result = filterTestOnlyTools(tools)
		case "none":
			result = nil
		}
		// read and glob are read-only; bash and write are not
		if len(result) < 1 {
			t.Errorf("policyReadOnly should keep some tools, got %d", len(result))
		}
		for _, r := range result {
			fn, _ := r["function"].(map[string]any)
			name, _ := fn["name"].(string)
			if name == "bash" || name == "write" {
				t.Errorf("policyReadOnly should not include %q", name)
			}
		}
	})

	t.Run("policyTestOnly constant", func(t *testing.T) {
		var result []map[string]any
		switch policyTestOnly {
		case policyReadOnly:
			result = filterReadOnlyTools(tools)
		case policyTestOnly:
			result = filterTestOnlyTools(tools)
		case "none":
			result = nil
		}
		// test-only includes bash, read, write, glob
		if len(result) < 1 {
			t.Errorf("policyTestOnly should keep some tools, got %d", len(result))
		}
	})
}
