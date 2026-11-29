package engine

import "testing"

func TestRedactArgs_Empty(t *testing.T) {
	if got := redactArgs("shell", ""); got != "" {
		t.Errorf("expected empty, got %q", got)
	}
}

func TestRedactArgs_JSONKeys(t *testing.T) {
	tests := []struct {
		name     string
		toolName string
		args     string
		wantContains    string
		wantNotContains string
	}{
		{
			name:            "redacts password key",
			toolName:        "write",
			args:            `{"password":"super_secret_123","username":"admin"}`,
			wantContains:    "***REDACTED***",
			wantNotContains: "super_secret_123",
		},
		{
			name:            "redacts api_key",
			toolName:        "write",
			args:            `{"api_key":"sk-12345","model":"gpt-4"}`,
			wantContains:    "***REDACTED***",
			wantNotContains: "sk-12345",
		},
		{
			name:            "preserves non-sensitive keys",
			toolName:        "write",
			args:            `{"filePath":"/tmp/test.go","content":"hello"}`,
			wantContains:    "/tmp/test.go",
			wantNotContains: "***REDACTED***",
		},
		{
			name:            "redacts nested secret",
			toolName:        "write",
			args:            `{"config":{"client_secret":"abc123"}}`,
			wantContains:    "***REDACTED***",
			wantNotContains: "abc123",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := redactArgs(tt.toolName, tt.args)
			if tt.wantContains != "" && !contains(got, tt.wantContains) {
				t.Errorf("expected to contain %q, got %q", tt.wantContains, got)
			}
			if tt.wantNotContains != "" && contains(got, tt.wantNotContains) {
				t.Errorf("should NOT contain %q, got %q", tt.wantNotContains, got)
			}
		})
	}
}

func TestRedactArgs_Structural(t *testing.T) {
	tests := []struct {
		name            string
		args            string
		wantNotContains string
	}{
		{
			name:            "redacts JWT",
			args:            `{"token":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456"}`,
			wantNotContains: "eyJhbGciOiJIUzI1NiJ9",
		},
		{
			name:            "redacts GitHub PAT",
			args:            `{"token":"ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij"}`,
			wantNotContains: "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ",
		},
		{
			name:            "redacts Anthropic key",
			args:            `{"key":"sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ"}`,
			wantNotContains: "sk-ant-api03",
		},
		{
			name:            "redacts connection URI password",
			args:            `{"url":"postgres://admin:s3cret_pass@db.host:5432/mydb"}`,
			wantNotContains: "s3cret_pass",
		},
		{
			name:            "redacts AWS access key",
			args:            `{"key":"AKIAIOSFODNN7EXAMPLE"}`,
			wantNotContains: "AKIAIOSFODNN7EXAMPLE",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := redactArgs("write", tt.args)
			if contains(got, tt.wantNotContains) {
				t.Errorf("should NOT contain %q, got %q", tt.wantNotContains, got)
			}
		})
	}
}

func TestRedactArgs_CommandRegex(t *testing.T) {
	tests := []struct {
		name            string
		args            string
		wantNotContains string
	}{
		{
			name:            "redacts curl -u password",
			args:            `curl -u admin:mysecretpass https://api.example.com`,
			wantNotContains: "mysecretpass",
		},
		{
			name:            "redacts Authorization Bearer",
			args:            `curl -H "Authorization: Bearer sk-test-12345" https://api.example.com`,
			wantNotContains: "sk-test-12345",
		},
		{
			name:            "redacts env var SECRET_KEY",
			args:            `SECRET_KEY=abc123 ./run.sh`,
			wantNotContains: "abc123",
		},
		{
			name:            "redacts PowerShell env secret",
			args:            `$env:API_KEY = "my-secret-key"`,
			wantNotContains: "my-secret-key",
		},
		{
			name:            "redacts sshpass",
			args:            `sshpass -p "myp@ss" ssh user@host`,
			wantNotContains: "myp@ss",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := redactArgs("shell", tt.args)
			if contains(got, tt.wantNotContains) {
				t.Errorf("should NOT contain %q, got %q", tt.wantNotContains, got)
			}
		})
	}
}

func TestRedactArgs_NonShellSkipsCommandRegex(t *testing.T) {
	// Non-shell tools should NOT apply command regex
	input := `curl -u admin:pass https://example.com`
	got := redactArgs("write", input)
	// Non-JSON input for non-shell tool passes through unchanged
	if got != input {
		t.Errorf("non-shell tool should not modify non-JSON input, got %q", got)
	}
}

func TestRedactArgs_MaxInputLen(t *testing.T) {
	// Input longer than maxRedactInputLen should be truncated before processing
	long := `{"password":"` + string(make([]byte, maxRedactInputLen+100)) + `"}`
	got := redactArgs("write", long)
	if len(got) > maxRedactInputLen+200 { // some slack for redaction markers
		t.Errorf("output should be bounded, got len=%d", len(got))
	}
}

func TestIsShellTool(t *testing.T) {
	if !isShellTool("bash") {
		t.Error("bash should be a shell tool")
	}
	if !isShellTool("shell") {
		t.Error("shell should be a shell tool")
	}
	if isShellTool("write") {
		t.Error("write should NOT be a shell tool")
	}
}

