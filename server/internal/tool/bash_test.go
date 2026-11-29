package tool

import (
	"context"
	"encoding/json"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"testing"
)

// ---------------------------------------------------------------------------
// BashTool tests
// ---------------------------------------------------------------------------

func TestBashTool_Name(t *testing.T) {
	b := NewBashTool()
	want := "bash"
	if runtime.GOOS == "windows" {
		want = "shell"
	}
	if b.Name() != want {
		t.Errorf("Name() = %q, want %q", b.Name(), want)
	}
}

func TestBashTool_Echo(t *testing.T) {
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command":     "echo 'hello world'",
		"description": "test echo",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !strings.Contains(result.Output, "hello world") {
		t.Errorf("output = %q, esperava 'hello world'", result.Output)
	}
}

func containsPathInsensitive(output, dir string) bool {
	if runtime.GOOS == "windows" {
		// t.TempDir() may return 8.3 short paths (LUKESA~1) while
		// PowerShell resolves to long form (lukesantos-ieg).
		// Resolve dir to its long form before comparing.
		if out, err := exec.Command("powershell", "-NoProfile", "-Command",
			"(Get-Item '"+dir+"').FullName").Output(); err == nil {
			dir = strings.TrimSpace(string(out))
		}
		return strings.Contains(strings.ToLower(output), strings.ToLower(dir))
	}
	return strings.Contains(output, dir)
}

func TestBashTool_Pwd(t *testing.T) {
	dir := t.TempDir()
	b := NewBashTool()
	cmd := "pwd"
	if runtime.GOOS == "windows" {
		cmd = "(Get-Location).Path"
	}
	params, _ := json.Marshal(map[string]any{
		"command": cmd,
		"workdir": dir,
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	// On Windows, t.TempDir() may return 8.3 short paths (LUKESA~1) while
	// PowerShell resolves to the long form. Compare case-insensitively.
	if !containsPathInsensitive(result.Output, dir) {
		t.Errorf("output = %q, esperava conter %q", result.Output, dir)
	}
}

func TestBashTool_WorkDirFromContext(t *testing.T) {
	dir := t.TempDir()
	b := NewBashTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	cmd := "pwd"
	if runtime.GOOS == "windows" {
		cmd = "(Get-Location).Path"
	}
	params, _ := json.Marshal(map[string]any{
		"command": cmd,
	})

	result, err := b.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !containsPathInsensitive(result.Output, dir) {
		t.Errorf("output = %q, esperava conter %q", result.Output, dir)
	}
}

func TestBashTool_ExplicitWorkDirOverridesContext(t *testing.T) {
	ctxDir := t.TempDir()
	paramDir := t.TempDir()
	b := NewBashTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, ctxDir)
	cmd := "pwd"
	if runtime.GOOS == "windows" {
		cmd = "(Get-Location).Path"
	}
	params, _ := json.Marshal(map[string]any{
		"command": cmd,
		"workdir": paramDir,
	})

	result, err := b.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !containsPathInsensitive(result.Output, paramDir) {
		t.Errorf("output = %q, esperava workdir expl\u00edcito %q vencer", result.Output, paramDir)
	}
}

func TestBashTool_Timeout(t *testing.T) {
	b := NewBashTool()
	timeout := 500 // 500ms
	params, _ := json.Marshal(map[string]any{
		"command": "sleep 10",
		"timeout": timeout,
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("esperava erro de timeout")
	}
	if !strings.Contains(result.Error, "timed out") {
		t.Errorf("error = %q, esperava 'timed out'", result.Error)
	}
}

func TestBashTool_EmptyCommand(t *testing.T) {
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command": "",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("esperava erro para comando vazio")
	}
	if !strings.Contains(result.Error, "command is required") {
		t.Errorf("error = %q, esperava 'command is required'", result.Error)
	}
}

func TestBashTool_NonZeroExit(t *testing.T) {
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command": "exit 42",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("esperava erro para exit code não-zero")
	}
	if !strings.Contains(result.Error, "exit status 42") {
		t.Errorf("error = %q, esperava 'exit status 42'", result.Error)
	}
}

func TestBashTool_StderrCaptured(t *testing.T) {
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command": func() string {
			if runtime.GOOS == "windows" {
				return "$ErrorActionPreference='Continue'; Write-Output 'stdout'; [Console]::Error.WriteLine('stderr')"
			}
			return "echo 'stdout'; echo 'stderr' >&2"
		}(),
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	// stdout e stderr devem ser capturados
	if !strings.Contains(result.Output, "stdout") {
		t.Errorf("output deveria conter 'stdout', obteve: %s", result.Output)
	}
	if !strings.Contains(result.Output, "stderr") {
		t.Errorf("output deveria conter 'stderr', obteve: %s", result.Output)
	}
}

func TestBashTool_InvalidJSON(t *testing.T) {
	b := NewBashTool()
	_, err := b.Execute(context.Background(), json.RawMessage(`{bad`))
	if err == nil {
		t.Error("esperava erro para JSON inválido")
	}
}

func TestBashTool_MultilineOutput(t *testing.T) {
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command": "echo 'line1'; echo 'line2'; echo 'line3'",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}

	lines := strings.Split(strings.TrimSpace(result.Output), "\n")
	if len(lines) != 3 {
		t.Errorf("esperava 3 linhas, obteve %d: %q", len(lines), result.Output)
	}
}

func TestBashTool_StreamingExecution(t *testing.T) {
	b := NewBashTool()
	// Usa printf com múltiplas linhas pra garantir output mesmo em CI lento.
	// O sleep garante que o scanner tenha tempo de iniciar antes do processo terminar.
	params, _ := json.Marshal(map[string]any{
		"command": func() string {
			if runtime.GOOS == "windows" {
				return "Write-Output 'line1'; Write-Output 'line2'; Write-Output 'streaming test'; Start-Sleep -Milliseconds 100"
			}
			return "printf 'line1\nline2\nstreaming test\n'; sleep 0.1"
		}(),
	})

	var mu sync.Mutex
	var progressCalls int
	var lastProgress string
	onProgress := func(output string) {
		mu.Lock()
		defer mu.Unlock()
		progressCalls++
		lastProgress = output
	}

	result, err := b.ExecuteStream(context.Background(), params, onProgress)
	if err != nil {
		t.Fatalf("ExecuteStream: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !strings.Contains(result.Output, "streaming test") {
		t.Errorf("output = %q, esperava 'streaming test'", result.Output)
	}

	mu.Lock()
	calls := progressCalls
	progress := lastProgress
	mu.Unlock()

	if calls == 0 {
		t.Error("esperava pelo menos um callback de progresso")
	}
	if !strings.Contains(progress, "streaming test") {
		t.Errorf("último progresso = %q, esperava 'streaming test'", progress)
	}
}

func TestBashTool_ImplementsStreamingTool(t *testing.T) {
	var _ StreamingTool = (*BashTool)(nil)
}

// ---------------------------------------------------------------------------
// BashTool + Safety integration tests
// ---------------------------------------------------------------------------

func TestBashTool_SafetyBlocksHardBlock(t *testing.T) {
	safety := NewSafetyChecker(nil)
	b := NewBashToolWithSafety(safety)

	params, _ := json.Marshal(map[string]any{
		"command": "rm -rf /",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Fatal("esperava erro de safety block")
	}
	if !strings.Contains(result.Error, "Comando bloqueado") {
		t.Errorf("error = %q, esperava 'Comando bloqueado'", result.Error)
	}
	if result.Output != "" {
		t.Errorf("output deveria estar vazio quando bloqueado, obteve %q", result.Output)
	}
}

func TestBashTool_SafetyAllowsSafeCommand(t *testing.T) {
	safety := NewSafetyChecker(nil)
	b := NewBashToolWithSafety(safety)

	params, _ := json.Marshal(map[string]any{
		"command": "echo 'safe command'",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !strings.Contains(result.Output, "safe command") {
		t.Errorf("output = %q, esperava 'safe command'", result.Output)
	}
}

func TestBashTool_SafetyBlocksChainedDestructive(t *testing.T) {
	safety := NewSafetyChecker(nil)
	b := NewBashToolWithSafety(safety)

	params, _ := json.Marshal(map[string]any{
		"command": "echo hello && rm -rf /",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Fatal("esperava safety block para comando destrutivo encadeado")
	}
	if !strings.Contains(result.Error, "Comando bloqueado") {
		t.Errorf("error = %q, esperava 'Comando bloqueado'", result.Error)
	}
}

func TestBashTool_NoSafetyChecker(t *testing.T) {
	// Quando safety é nil, BashTool deve funcionar normalmente
	b := NewBashTool()
	params, _ := json.Marshal(map[string]any{
		"command": "echo 'no safety'",
	})

	result, err := b.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("erro inesperado: %s", result.Error)
	}
	if !strings.Contains(result.Output, "no safety") {
		t.Errorf("output = %q, esperava 'no safety'", result.Output)
	}
}

func TestBashTool_SetSafetyLate(t *testing.T) {
	b := NewBashTool()

	// Antes de configurar safety, comandos executam normalmente
	params, _ := json.Marshal(map[string]any{
		"command": "echo 'before safety'",
	})
	result, _ := b.Execute(context.Background(), params)
	if result.Error != "" {
		t.Fatalf("erro inesperado antes de safety: %s", result.Error)
	}

	// Conecta safety tardiamente
	safety := NewSafetyChecker(nil)
	b.SetSafety(safety)

	// Após safety configurado, hard-blocks devem funcionar
	params, _ = json.Marshal(map[string]any{
		"command": "rm -rf /",
	})
	result, _ = b.Execute(context.Background(), params)
	if result.Error == "" || !strings.Contains(result.Error, "Comando bloqueado") {
		t.Errorf("esperava Comando bloqueado após SetSafety, obteve: %q", result.Error)
	}
}

func TestBashTool_SafetyStreamingBlocked(t *testing.T) {
	safety := NewSafetyChecker(nil)
	b := NewBashToolWithSafety(safety)

	params, _ := json.Marshal(map[string]any{
		"command": "rm -rf /",
	})

	progressCalled := false
	onProgress := func(output string) {
		progressCalled = true
	}

	result, err := b.ExecuteStream(context.Background(), params, onProgress)
	if err != nil {
		t.Fatalf("ExecuteStream: %v", err)
	}
	if !strings.Contains(result.Error, "Comando bloqueado") {
		t.Errorf("esperava Comando bloqueado em streaming, obteve: %q", result.Error)
	}
	if progressCalled {
		t.Error("progress nunca deveria ser chamado para comandos bloqueados")
	}
}

