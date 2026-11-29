package engine

import (
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
)

func TestValidateToolCall(t *testing.T) {
	tests := []struct {
		name       string
		tc         provider.ToolCall
		wantReason string // "" = valid
	}{
		{
			name:       "valid tool call",
			tc:         provider.ToolCall{ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{"filePath":"/tmp/x"}`}},
			wantReason: "",
		},
		{
			name:       "empty name",
			tc:         provider.ToolCall{ID: "tc2", Function: provider.FunctionCall{Name: "", Arguments: "{}"}},
			wantReason: "empty_name",
		},
		{
			name:       "whitespace-only name",
			tc:         provider.ToolCall{ID: "tc3", Function: provider.FunctionCall{Name: "   ", Arguments: "{}"}},
			wantReason: "empty_name",
		},
		{
			name:       "empty ID",
			tc:         provider.ToolCall{ID: "", Function: provider.FunctionCall{Name: "read", Arguments: "{}"}},
			wantReason: "empty_id",
		},
		{
			name:       "invalid JSON args",
			tc:         provider.ToolCall{ID: "tc4", Function: provider.FunctionCall{Name: "read", Arguments: `{"broken`}},
			wantReason: "invalid_json",
		},
		{
			name:       "empty args normalized to valid",
			tc:         provider.ToolCall{ID: "tc5", Function: provider.FunctionCall{Name: "read", Arguments: ""}},
			wantReason: "",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateToolCall(tt.tc)
			if tt.wantReason == "" {
				if err != nil {
					t.Errorf("expected valid, got error reason=%q", err.Reason)
				}
			} else {
				if err == nil {
					t.Errorf("expected reason=%q, got nil", tt.wantReason)
				} else if err.Reason != tt.wantReason {
					t.Errorf("expected reason=%q, got %q", tt.wantReason, err.Reason)
				}
			}
		})
	}
}

func TestResolveStreamedToolName(t *testing.T) {
	tests := []struct {
		current, event, want string
	}{
		{"read", "", "read"},
		{"read", "write", "write"},
		{"", "read", "read"},
		{"", "", ""},
	}
	for _, tt := range tests {
		got := resolveStreamedToolName(tt.current, tt.event)
		if got != tt.want {
			t.Errorf("resolveStreamedToolName(%q, %q) = %q, want %q", tt.current, tt.event, got, tt.want)
		}
	}
}

func TestShouldPersistToolDonePart(t *testing.T) {
	if shouldPersistToolDonePart("") {
		t.Error("empty name should NOT persist")
	}
	if shouldPersistToolDonePart("   ") {
		t.Error("whitespace-only name should NOT persist")
	}
	if !shouldPersistToolDonePart("read") {
		t.Error("valid name should persist")
	}
}
