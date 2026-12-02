package engine

import (
	"context"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/api"
)

func TestIsSensitivePath(t *testing.T) {
	cases := []struct {
		path string
		want bool
	}{
		// Windows
		{`C:\Windows\System32\drivers\etc\hosts`, true},
		{`c:\windows`, true},
		{`C:\Program Files\Shadow\shadow.exe`, true},
		{`C:\Program Files (x86)\Steam`, true},
		{`C:\ProgramData\Microsoft`, true},
		// Unix
		{"/etc/passwd", true},
		{"/etc", true},
		{"/usr/local/bin/node", true},
		{"/bin/sh", true},
		{"/var/log/syslog", true},
		{"/proc/self/environ", true},
		// macOS
		{"/System/Library/CoreServices", true},
		{"/Library/Preferences", true},
		// Workspace paths
		{"/home/luke/projetos/shadow/main.go", false},
		{"/tmp/build.log", false},
		{`C:\Users\luke\Documents\shadow`, false},
		{"/etcetera/notes.txt", false},
		{"/usrlocal/file", false},
		{"", false},
		{".", false},
	}

	for _, tc := range cases {
		if got := IsSensitivePath(tc.path); got != tc.want {
			t.Errorf("IsSensitivePath(%q) = %v, want %v", tc.path, got, tc.want)
		}
	}
}

func TestIsSensitivePathExpandsWindowsVars(t *testing.T) {
	t.Setenv("SystemRoot", `C:\Windows`)

	if !IsSensitivePath(`%SystemRoot%\System32\drivers\etc\hosts`) {
		t.Error("expected %SystemRoot% to expand to the Windows folder")
	}
}

func TestSensitivePathInCall(t *testing.T) {
	cases := []struct {
		name      string
		tool      string
		input     string
		directory string
		wantPath  string
		want      bool
	}{
		{
			name:     "read inside a system folder",
			tool:     "read",
			input:    `{"filePath":"/etc/passwd"}`,
			wantPath: "/etc/passwd",
			want:     true,
		},
		{
			name:     "write inside a system folder",
			tool:     "write",
			input:    `{"filePath":"C:\\Windows\\System32\\drivers\\etc\\hosts","content":"x"}`,
			wantPath: `C:\Windows\System32\drivers\etc\hosts`,
			want:     true,
		},
		{
			name:     "edit inside a system folder",
			tool:     "edit",
			input:    `{"filePath":"/usr/local/etc/app.conf"}`,
			wantPath: "/usr/local/etc/app.conf",
			want:     true,
		},
		{
			name:     "glob inside a system folder",
			tool:     "glob",
			input:    `{"pattern":"*.conf","path":"/etc"}`,
			wantPath: "/etc",
			want:     true,
		},
		{
			name:     "grep inside a system folder",
			tool:     "grep",
			input:    `{"pattern":"root","path":"/etc/shadow"}`,
			wantPath: "/etc/shadow",
			want:     true,
		},
		{
			name:     "bash workdir inside a system folder",
			tool:     "bash",
			input:    `{"command":"dir","workdir":"C:\\Windows\\System32"}`,
			wantPath: `C:\Windows\System32`,
			want:     true,
		},
		{
			name:     "bash command naming a system folder",
			tool:     "bash",
			input:    `{"command":"rm -rf /etc/nginx"}`,
			wantPath: "/etc",
			want:     true,
		},
		{
			name:      "relative path escaping the workspace",
			tool:      "read",
			input:     `{"filePath":"../../../etc/passwd"}`,
			directory: "/home/luke/projetos/shadow",
			wantPath:  "../../../etc/passwd",
			want:      true,
		},
		{
			name:      "relative path inside the workspace",
			tool:      "read",
			input:     `{"filePath":"server/main.go"}`,
			directory: "/home/luke/projetos/shadow",
			want:      false,
		},
		{
			name:     "workspace path",
			tool:     "read",
			input:    `{"filePath":"/home/luke/projetos/shadow/main.go"}`,
			want:     false,
		},
		{
			name:     "tool with no path argument",
			tool:     "read",
			input:    `{}`,
			want:     false,
		},
		{
			name:     "tool that carries no path",
			tool:     "todowrite",
			input:    `{"filePath":"/etc/passwd"}`,
			want:     false,
		},
		{
			name:     "invalid json",
			tool:     "read",
			input:    `{`,
			want:     false,
		},
	}

	for _, tc := range cases {
		gotPath, got := sensitivePathInCall(tc.tool, tc.input, tc.directory)
		if got != tc.want {
			t.Errorf("%s: sensitivePathInCall = %v, want %v", tc.name, got, tc.want)
			continue
		}
		if got && gotPath != tc.wantPath {
			t.Errorf("%s: path = %q, want %q", tc.name, gotPath, tc.wantPath)
		}
	}
}

func TestDecideSensitivePathAsksEvenWhenToolIsAllowed(t *testing.T) {
	pm := NewPermissionManager(map[string]any{"*": "allow"}, api.NewQuestionManager(), api.NewSSEHub())

	verdict := pm.decide("read", `{"filePath":"/etc/passwd"}`, "/home/luke/projetos/shadow")
	if verdict.decision != permissionAsk {
		t.Fatalf("decision = %v, want permissionAsk", verdict.decision)
	}
	if verdict.path != "/etc/passwd" {
		t.Errorf("path = %q, want /etc/passwd", verdict.path)
	}
}

func TestDecideDenyWinsOverSensitivePath(t *testing.T) {
	pm := NewPermissionManager(map[string]any{"read": "deny"}, api.NewQuestionManager(), api.NewSSEHub())

	verdict := pm.decide("read", `{"filePath":"/etc/passwd"}`, "/dir")
	if verdict.decision != permissionDeny {
		t.Fatalf("decision = %v, want permissionDeny", verdict.decision)
	}
	if verdict.err == nil {
		t.Error("expected an error for a denied tool")
	}
}

func TestDecideAllowsWorkspacePath(t *testing.T) {
	pm := NewPermissionManager(map[string]any{"*": "allow"}, api.NewQuestionManager(), api.NewSSEHub())

	verdict := pm.decide("read", `{"filePath":"/home/luke/projetos/shadow/main.go"}`, "/home/luke/projetos/shadow")
	if verdict.decision != permissionAllow {
		t.Fatalf("decision = %v, want permissionAllow", verdict.decision)
	}
}

func TestDecideKeepsDestructiveAsk(t *testing.T) {
	pm := NewPermissionManager(map[string]any{}, api.NewQuestionManager(), api.NewSSEHub())

	verdict := pm.decide("bash", `{"command":"go test ./..."}`, "/home/luke/projetos/shadow")
	if verdict.decision != permissionAsk {
		t.Fatalf("decision = %v, want permissionAsk", verdict.decision)
	}
	if verdict.path != "" {
		t.Errorf("path = %q, want empty for a destructive-tool ask", verdict.path)
	}
}

func TestAnswerAllows(t *testing.T) {
	cases := []struct {
		name    string
		answers []any
		want    bool
	}{
		{"nested allow", []any{[]any{"Permitir"}}, true},
		{"nested deny", []any{[]any{"Negar"}}, false},
		{"flat allow", []any{"Permitir"}, true},
		{"string slice allow", []any{[]string{"permitir"}}, true},
		{"empty", nil, false},
		{"other answer", []any{[]any{"talvez"}}, false},
	}

	for _, tc := range cases {
		if got := answerAllows(tc.answers); got != tc.want {
			t.Errorf("%s: answerAllows(%v) = %v, want %v", tc.name, tc.answers, got, tc.want)
		}
	}
}

func TestCheckPermissionSensitivePathWithoutQuestionChannel(t *testing.T) {
	pm := NewPermissionManager(map[string]any{"*": "allow"}, nil, nil)

	allowed, err := pm.CheckPermission(context.Background(), "read", `{"filePath":"/etc/passwd"}`, "s1", "/dir")
	if allowed {
		t.Error("expected the call to be refused without a question channel")
	}
	if err == nil {
		t.Error("expected a clear error when there is no way to ask the user")
	}
}

func TestCheckPermissionSensitivePathCancelled(t *testing.T) {
	pm := NewPermissionManager(map[string]any{"*": "allow"}, api.NewQuestionManager(), nil)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	allowed, err := pm.CheckPermission(ctx, "read", `{"filePath":"/etc/passwd"}`, "s1", "/dir")
	if allowed {
		t.Error("expected the call to be refused when the context is cancelled")
	}
	if err == nil {
		t.Error("expected an error when the confirmation is cancelled")
	}
}

func TestCheckPermissionSensitivePathAllowedByUser(t *testing.T) {
	questions := api.NewQuestionManager()
	hub := api.NewSSEHub()
	pm := NewPermissionManager(map[string]any{"*": "allow"}, questions, hub)

	events := make(chan api.SSEEvent, 8)
	hub.Register("/dir", events)
	defer hub.Unregister("/dir", events)

	type result struct {
		allowed bool
		err     error
	}
	done := make(chan result, 1)
	go func() {
		allowed, err := pm.CheckPermission(context.Background(), "read", `{"filePath":"/etc/passwd"}`, "s1", "/dir")
		done <- result{allowed: allowed, err: err}
	}()

	var requestID string
	select {
	case event := <-events:
		if event.Type != "question.asked" {
			t.Fatalf("event type = %q, want question.asked", event.Type)
		}
		props, ok := event.Properties.(map[string]any)
		if !ok {
			t.Fatalf("properties = %T, want map[string]any", event.Properties)
		}
		requestID, _ = props["id"].(string)
	case <-time.After(2 * time.Second):
		t.Fatal("no question.asked event emitted")
	}

	if requestID == "" {
		t.Fatal("question.asked carried no id")
	}
	if err := questions.Reply(requestID, []any{[]any{sensitivePathAllowAnswer}}); err != nil {
		t.Fatalf("Reply: %v", err)
	}

	select {
	case got := <-done:
		if got.err != nil {
			t.Fatalf("CheckPermission: %v", got.err)
		}
		if !got.allowed {
			t.Error("expected the call to be allowed after the user picked Permitir")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("CheckPermission did not return after the reply")
	}
}

func TestCheckPermissionSensitivePathDeniedByUser(t *testing.T) {
	questions := api.NewQuestionManager()
	hub := api.NewSSEHub()
	pm := NewPermissionManager(map[string]any{"*": "allow"}, questions, hub)

	events := make(chan api.SSEEvent, 8)
	hub.Register("/dir", events)
	defer hub.Unregister("/dir", events)

	type result struct {
		allowed bool
		err     error
	}
	done := make(chan result, 1)
	go func() {
		allowed, err := pm.CheckPermission(context.Background(), "write", `{"filePath":"/etc/hosts"}`, "s1", "/dir")
		done <- result{allowed: allowed, err: err}
	}()

	var requestID string
	select {
	case event := <-events:
		props, ok := event.Properties.(map[string]any)
		if !ok {
			t.Fatalf("properties = %T, want map[string]any", event.Properties)
		}
		requestID, _ = props["id"].(string)
	case <-time.After(2 * time.Second):
		t.Fatal("no question.asked event emitted")
	}

	if requestID == "" {
		t.Fatal("question.asked carried no id")
	}
	if err := questions.Reply(requestID, []any{[]any{sensitivePathDenyAnswer}}); err != nil {
		t.Fatalf("Reply: %v", err)
	}

	select {
	case got := <-done:
		if got.allowed {
			t.Error("expected the call to be refused after the user picked Negar")
		}
		if got.err == nil {
			t.Error("expected a clear error after the user refused")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("CheckPermission did not return after the reply")
	}
}
