package tool

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)


const (
	testOSWindows = "windows"
	testShellBinBash = "/bin/bash"
	testShellBinSh = "/bin/sh"
	testShellPowershell = "powershell"
	testSkipUnixOnly = "Unix-only test"
)
func TestDetectShell(t *testing.T) {
	shell := DetectShell()

	if shell.Command == "" {
		t.Fatal("DetectShell returned empty command")
	}
	if shell.Name == "" {
		t.Fatal("DetectShell returned empty name")
	}
	if len(shell.Args) == 0 {
		t.Fatal("DetectShell returned empty args")
	}

	switch runtime.GOOS {
	case testOSWindows:
		if shell.Name != testShellPowershell && shell.Name != "cmd" {
			t.Errorf("Windows: expected shell name 'powershell' or 'cmd', got %q", shell.Name)
		}
	default:
		if shell.Name != "bash" && shell.Name != "sh" {
			t.Errorf("Unix: expected shell name 'bash' or 'sh', got %q", shell.Name)
		}
		if shell.Args[0] != "-c" {
			t.Errorf("Unix: expected args ['-c'], got %v", shell.Args)
		}
	}
}

func TestIsWindows(t *testing.T) {
	expected := runtime.GOOS == testOSWindows
	if IsWindows() != expected {
		t.Errorf("IsWindows() = %v, want %v", IsWindows(), expected)
	}
}

func TestNormalizeLineEndings(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		expected string
	}{
		{"empty", "", ""},
		{"no crlf", "hello\nworld", "hello\nworld"},
		{"single crlf", "hello\r\nworld", "hello\nworld"},
		{"multiple crlf", "line1\r\nline2\r\nline3", "line1\nline2\nline3"},
		{"mixed", "line1\r\nline2\nline3\r\n", "line1\nline2\nline3\n"},
		{"only cr", "hello\rworld", "hello\rworld"}, // \r alone is preserved
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			result := NormalizeLineEndings(tt.input)
			if result != tt.expected {
				t.Errorf("NormalizeLineEndings(%q) = %q, want %q", tt.input, result, tt.expected)
			}
		})
	}
}

func TestShellToolName(t *testing.T) {
	name := ShellToolName()
	switch runtime.GOOS {
	case testOSWindows:
		if name != "shell" {
			t.Errorf("Windows: expected 'shell', got %q", name)
		}
	default:
		if name != "bash" {
			t.Errorf("Unix: expected 'bash', got %q", name)
		}
	}
}

func TestShellToolDescription(t *testing.T) {
	desc := ShellToolDescription()
	if desc == "" {
		t.Fatal("ShellToolDescription returned empty string")
	}

	switch runtime.GOOS {
	case testOSWindows:
		if !contains(desc, "PowerShell") && !contains(desc, "cmd.exe") {
			t.Error("Windows description should mention PowerShell or cmd.exe")
		}
	default:
		if !contains(desc, "bash") {
			t.Errorf("Unix description should mention bash, got: %s", desc)
		}
	}
}

func TestShellToolDescriptionByShellName(t *testing.T) {
	// Testa todos os branches do switch em ShellToolDescription
	// manipulando o cache global temporariamente.
	origShell := detectedShell
	defer func() { detectedShell = origShell }()

	tests := []struct {
		name           string
		shellName      string
		mustContain    string
		mustNotContain string
	}{
		{
			name:           "powershell menciona PowerShell",
			shellName:      testShellPowershell,
			mustContain:    "PowerShell",
			mustNotContain: "bash",
		},
		{
			name:           "cmd menciona cmd.exe",
			shellName:      "cmd",
			mustContain:    "cmd.exe",
			mustNotContain: "PowerShell",
		},
		{
			name:           "bash (default) menciona bash",
			shellName:      "bash",
			mustContain:    "bash",
			mustNotContain: "PowerShell",
		},
		{
			name:           "sh (default) menciona bash",
			shellName:      "sh",
			mustContain:    "bash",
			mustNotContain: "cmd.exe",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			detectedShell = ShellConfig{
				Command: "/fake/" + tt.shellName,
				Args:    []string{"-c"},
				Name:    tt.shellName,
			}

			desc := ShellToolDescription()
			if desc == "" {
				t.Fatal("retornou string vazia")
			}
			if !contains(desc, tt.mustContain) {
				t.Errorf("descrição deveria conter %q, got: %s", tt.mustContain, desc)
			}
			if tt.mustNotContain != "" && contains(desc, tt.mustNotContain) {
				t.Errorf("descrição não deveria conter %q, got: %s", tt.mustNotContain, desc)
			}
		})
	}
}

func contains(s, substr string) bool {
	return len(s) >= len(substr) && searchString(s, substr)
}

func searchString(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

func TestDetectUnixShell(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	shell := detectUnixShell()
	if shell.Name != "bash" && shell.Name != "sh" {
		t.Errorf("expected bash or sh, got %q", shell.Name)
	}
}

func TestDetectUnixShellAlwaysReturnsDashC(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	shell := detectUnixShell()
	if len(shell.Args) != 1 || shell.Args[0] != "-c" {
		t.Errorf("Args deveria ser [\"-c\"], got %v", shell.Args)
	}
}

func TestDetectUnixShellPrefersBashOverSh(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// No macOS/Linux padrão, /bin/bash existe. Se existir, deve ser preferido.
	if !isExecutable(testShellBinBash) && !isExecutable("/usr/bin/bash") && !isExecutable("/usr/local/bin/bash") {
		t.Skip("bash não encontrado neste sistema — skip teste de preferência")
	}
	shell := detectUnixShell()
	if shell.Name != "bash" {
		t.Errorf("detectUnixShell deveria preferir bash quando disponível, got %q", shell.Name)
	}
}

func TestDetectUnixShellFallbackToSh(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// Criar um dir temporário vazio para ser o único PATH — nenhum bash lá.
	tmpDir := t.TempDir()

	// Criar um script "sh" fake executável nesse dir para simular
	// um sistema sem bash mas com sh.
	fakeSh := filepath.Join(tmpDir, "sh")
	if err := os.WriteFile(fakeSh, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}

	// PATH aponta SOMENTE para o tmpDir — bash não existe, sh sim.
	os.Setenv("PATH", tmpDir)

	shell := detectUnixShell()

	// A implementação proba paths absolutos conhecidos primeiro (/bin/bash etc.)
	// que existem na maioria dos sistemas. Se o sistema real tem bash, o teste
	// vai retornar bash (correto — probing é independente de PATH).
	// Se o sistema NÃO tem bash em nenhum path conhecido, deve cair pra sh.
	if isExecutable(testShellBinBash) || isExecutable("/usr/bin/bash") || isExecutable("/usr/local/bin/bash") {
		// bash existe no sistema real — detectUnixShell encontra via probing absoluto
		if shell.Name != "bash" {
			t.Errorf("bash existe no sistema; expected bash, got %q", shell.Name)
		}
	} else {
		// bash não existe — deve retornar sh
		if shell.Name != "sh" {
			t.Errorf("sem bash no sistema; expected sh, got %q", shell.Name)
		}
	}

	// Invariante: sempre absoluto, sempre -c
	if !filepath.IsAbs(shell.Command) {
		t.Errorf("Command deveria ser absoluto, got %q", shell.Command)
	}
	if len(shell.Args) != 1 || shell.Args[0] != "-c" {
		t.Errorf("Args deveria ser [\"-c\"], got %v", shell.Args)
	}
}

func TestDetectUnixShellLastResortBinSh(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// PATH com diretório vazio — nem bash nem sh via LookPath.
	// Os known paths (/bin/bash, /bin/sh) ainda existem no filesystem real,
	// então o probing absoluto vai encontrá-los. Mas se por alguma razão
	// nenhum fosse encontrado, o último fallback é /bin/sh hard-coded.
	//
	// Este teste verifica que o resultado FINAL é sempre válido:
	// Name = bash|sh, Command absoluto, Args = ["-c"].
	os.Setenv("PATH", t.TempDir())

	shell := detectUnixShell()
	if shell.Name != "bash" && shell.Name != "sh" {
		t.Errorf("expected bash or sh como último recurso, got %q", shell.Name)
	}
	if !filepath.IsAbs(shell.Command) {
		t.Errorf("Command deveria ser absoluto mesmo como último recurso, got %q", shell.Command)
	}
	if len(shell.Args) != 1 || shell.Args[0] != "-c" {
		t.Errorf("Args deveria ser [\"-c\"], got %v", shell.Args)
	}
}

func TestDetectUnixShellUsesAbsolutePath(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	shell := detectUnixShell()
	if shell.Command == "" {
		t.Fatal("detectUnixShell returned empty command")
	}
	// The command should always be an absolute path (starts with /)
	if shell.Command[0] != '/' {
		t.Errorf("expected absolute path for shell command, got %q", shell.Command)
	}
}

func TestDetectUnixShellWithRelativePATHEntries(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// PATH with empty entry and "." — both resolve to the current directory.
	// exec.LookPath can return a relative path in this scenario. The
	// implementation must still produce an absolute Command.
	os.Setenv("PATH", ".:/tmp::/opt/homebrew/bin")

	shell := detectUnixShell()
	if shell.Name != "bash" && shell.Name != "sh" {
		t.Errorf("expected bash or sh, got %q", shell.Name)
	}
	if !filepath.IsAbs(shell.Command) {
		t.Errorf("Command must be absolute even with relative PATH entries, got %q", shell.Command)
	}
}

func TestIsExecutable(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	// /bin/sh is guaranteed to exist on every POSIX system
	if !isExecutable(testShellBinSh) {
		t.Error("isExecutable(/bin/sh) = false, want true")
	}

	// Non-existent path
	if isExecutable("/nonexistent/binary") {
		t.Error("isExecutable(/nonexistent/binary) = true, want false")
	}

	// Directory should not count as executable
	if isExecutable("/bin") {
		t.Error("isExecutable(/bin) = true, want false (is a directory)")
	}
}

func TestEnsureSystemPATH(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	// Save original PATH
	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// Set a PATH that is missing /bin and /usr/bin
	os.Setenv("PATH", "/opt/homebrew/bin:/usr/local/sbin")

	ensureSystemPATH()

	newPATH := os.Getenv("PATH")
	pathEntries := make(map[string]bool)
	for _, p := range strings.Split(newPATH, string(os.PathListSeparator)) {
		pathEntries[p] = true
	}

	if !pathEntries["/bin"] {
		t.Errorf("ensureSystemPATH did not add /bin to PATH: %s", newPATH)
	}
	if !pathEntries["/usr/bin"] {
		t.Errorf("ensureSystemPATH did not add /usr/bin to PATH: %s", newPATH)
	}
	if !pathEntries["/usr/local/bin"] {
		t.Errorf("ensureSystemPATH did not add /usr/local/bin to PATH: %s", newPATH)
	}
}

func TestEnsureSystemPATHIdempotent(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	// Save original PATH
	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// Set a PATH that already contains /bin and /usr/bin
	os.Setenv("PATH", "/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin")

	ensureSystemPATH()

	newPATH := os.Getenv("PATH")
	// PATH should not be modified if essential dirs are already present
	if newPATH != "/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin" {
		t.Errorf("ensureSystemPATH should be idempotent, got: %s", newPATH)
	}
}

func TestEnsureSystemPATHEmptyPATH(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// Completely unset PATH — simulates a bare-bones process environment.
	os.Unsetenv("PATH")

	ensureSystemPATH()

	newPATH := os.Getenv("PATH")

	// Must NOT start with a separator (empty entry = current dir = security risk).
	if strings.HasPrefix(newPATH, ":") {
		t.Errorf("PATH must not start with separator (empty entry resolves to cwd): %q", newPATH)
	}

	// All essential dirs must be present.
	pathEntries := make(map[string]bool)
	for _, p := range strings.Split(newPATH, string(os.PathListSeparator)) {
		pathEntries[p] = true
	}
	for _, dir := range []string{"/bin", "/usr/bin", "/usr/local/bin"} {
		if !pathEntries[dir] {
			t.Errorf("ensureSystemPATH with empty PATH did not add %s: %s", dir, newPATH)
		}
	}

	// No empty entries allowed.
	if pathEntries[""] {
		t.Errorf("PATH contains an empty entry (current dir): %q", newPATH)
	}
}

func TestEnsureSystemPATHStripsEmptyEntries(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	tests := []struct {
		name  string
		input string
	}{
		{"trailing separator", "/opt/homebrew/bin:"},
		{"leading separator", ":/opt/homebrew/bin"},
		{"double separator (empty mid entry)", "/opt/homebrew/bin::/usr/local/sbin"},
		{"dot entry", ".:/opt/homebrew/bin"},
		{"only separators", ":::"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			os.Setenv("PATH", tt.input)

			ensureSystemPATH()

			newPATH := os.Getenv("PATH")
			for _, entry := range strings.Split(newPATH, string(os.PathListSeparator)) {
				if entry == "" {
					t.Errorf("PATH contains empty entry after ensureSystemPATH (input %q): %q", tt.input, newPATH)
				}
				if entry == "." {
					t.Errorf("PATH contains dot entry after ensureSystemPATH (input %q): %q", tt.input, newPATH)
				}
			}

			// Essential dirs must still be present.
			pathSet := make(map[string]bool)
			for _, p := range strings.Split(newPATH, string(os.PathListSeparator)) {
				pathSet[p] = true
			}
			for _, dir := range []string{"/bin", "/usr/bin", "/usr/local/bin"} {
				if !pathSet[dir] {
					t.Errorf("essential dir %s missing (input %q): %q", dir, tt.input, newPATH)
				}
			}
		})
	}
}

func TestDetectUnixShellWithMinimalPATH(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}

	// Save original PATH
	origPATH := os.Getenv("PATH")
	defer os.Setenv("PATH", origPATH)

	// Set a minimal PATH that does NOT contain /bin — simulating
	// a broken Electron-inherited environment.
	os.Setenv("PATH", "/opt/homebrew/bin")

	shell := detectUnixShell()
	if shell.Name != "bash" && shell.Name != "sh" {
		t.Errorf("expected bash or sh even with minimal PATH, got %q", shell.Name)
	}
	// Should have been resolved to an absolute path
	if shell.Command[0] != '/' {
		t.Errorf("expected absolute path for shell command, got %q", shell.Command)
	}
}

func TestDetectWindowsShell(t *testing.T) {
	// This test runs on any OS but verifies the function structure
	shell := detectWindowsShell()
	// On non-Windows it will still try to find powershell/cmd and fall back gracefully
	if shell.Name == "" {
		t.Fatal("detectWindowsShell returned empty name")
	}
	if shell.Name != testShellPowershell && shell.Name != "cmd" {
		t.Errorf("expected powershell or cmd, got %q", shell.Name)
	}
}

// ---------------------------------------------------------------------------
// Testes com injeção de dependência via seams (lookPath / checkExecutable)
// ---------------------------------------------------------------------------

// withSeams substitui lookPath e checkExecutable durante o teste e restaura ao final.
func withSeams(t *testing.T, lp func(string) (string, error), ce func(string) bool) {
	t.Helper()
	origLP := lookPath
	origCE := checkExecutable
	t.Cleanup(func() {
		lookPath = origLP
		checkExecutable = origCE
	})
	lookPath = lp
	checkExecutable = ce
}

// notFound é um lookPath que nunca encontra nada.
func notFound(name string) (string, error) {
	return "", fmt.Errorf("not found: %s", name)
}

// neverExecutable é um checkExecutable que sempre retorna false.
func neverExecutable(_ string) bool { return false }

func TestDetectWindowsShellPwsh(t *testing.T) {
	withSeams(t,
		func(name string) (string, error) {
			if name == "pwsh.exe" {
				return `C:\Program Files\PowerShell\7\pwsh.exe`, nil
			}
			return "", fmt.Errorf("not found: %s", name)
		},
		neverExecutable,
	)

	shell := detectWindowsShell()
	if shell.Name != testShellPowershell {
		t.Errorf("com pwsh.exe disponível, esperava powershell, got %q", shell.Name)
	}
	if shell.Command != `C:\Program Files\PowerShell\7\pwsh.exe` {
		t.Errorf("Command deveria ser o path do pwsh.exe, got %q", shell.Command)
	}
	if len(shell.Args) != 3 || shell.Args[0] != "-NoProfile" {
		t.Errorf("Args deveria ser [-NoProfile -NonInteractive -Command], got %v", shell.Args)
	}
}

func TestDetectWindowsShellPowershellExe(t *testing.T) {
	withSeams(t,
		func(name string) (string, error) {
			if name == "powershell.exe" {
				return `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`, nil
			}
			// pwsh.exe não encontrado — força cair no segundo branch
			return "", fmt.Errorf("not found: %s", name)
		},
		neverExecutable,
	)

	shell := detectWindowsShell()
	if shell.Name != testShellPowershell {
		t.Errorf("com powershell.exe disponível, esperava powershell, got %q", shell.Name)
	}
	if shell.Command != `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe` {
		t.Errorf("Command incorreto, got %q", shell.Command)
	}
}

func TestDetectWindowsShellCmdFallback(t *testing.T) {
	// Nem pwsh.exe nem powershell.exe encontrados
	withSeams(t, notFound, neverExecutable)

	shell := detectWindowsShell()
	if shell.Name != "cmd" {
		t.Errorf("sem PowerShell, esperava cmd, got %q", shell.Name)
	}
	if shell.Command != "cmd.exe" {
		t.Errorf("Command deveria ser cmd.exe, got %q", shell.Command)
	}
	if len(shell.Args) != 1 || shell.Args[0] != "/C" {
		t.Errorf("Args deveria ser [/C], got %v", shell.Args)
	}
}

func TestDetectUnixShellKnownBash(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// checkExecutable retorna true apenas para /bin/bash
	withSeams(t, notFound, func(p string) bool {
		return p == testShellBinBash
	})

	shell := detectUnixShell()
	if shell.Name != "bash" {
		t.Errorf("esperava bash via probing, got %q", shell.Name)
	}
	if shell.Command != testShellBinBash {
		t.Errorf("Command deveria ser /bin/bash, got %q", shell.Command)
	}
}

func TestDetectUnixShellKnownShWhenNoBash(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// Nenhum bash nos known paths, mas /bin/sh sim
	withSeams(t, notFound, func(p string) bool {
		return p == testShellBinSh
	})

	shell := detectUnixShell()
	if shell.Name != "sh" {
		t.Errorf("sem bash, esperava sh via probing, got %q", shell.Name)
	}
	if shell.Command != testShellBinSh {
		t.Errorf("Command deveria ser /bin/sh, got %q", shell.Command)
	}
}

func TestDetectUnixShellLookPathFallback(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// Nenhum known path executável, mas LookPath encontra bash
	withSeams(t,
		func(name string) (string, error) {
			if name == "bash" {
				return "/opt/custom/bin/bash", nil
			}
			return "", fmt.Errorf("not found: %s", name)
		},
		neverExecutable,
	)

	shell := detectUnixShell()
	if shell.Name != "bash" {
		t.Errorf("esperava bash via LookPath, got %q", shell.Name)
	}
	if shell.Command != "/opt/custom/bin/bash" {
		t.Errorf("Command deveria ser /opt/custom/bin/bash, got %q", shell.Command)
	}
}

func TestDetectUnixShellLookPathFallbackSh(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// Nenhum known path, LookPath só encontra sh
	withSeams(t,
		func(name string) (string, error) {
			if name == "sh" {
				return "/opt/custom/bin/sh", nil
			}
			return "", fmt.Errorf("not found: %s", name)
		},
		neverExecutable,
	)

	shell := detectUnixShell()
	if shell.Name != "sh" {
		t.Errorf("esperava sh via LookPath, got %q", shell.Name)
	}
	if shell.Command != "/opt/custom/bin/sh" {
		t.Errorf("Command deveria ser /opt/custom/bin/sh, got %q", shell.Command)
	}
}

func TestDetectUnixShellLookPathRelativeResolved(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// LookPath retorna path relativo — deve ser resolvido para absoluto
	withSeams(t,
		func(name string) (string, error) {
			if name == "bash" {
				return "bash", nil // relative!
			}
			return "", fmt.Errorf("not found: %s", name)
		},
		neverExecutable,
	)

	shell := detectUnixShell()
	if shell.Name != "bash" {
		t.Errorf("esperava bash, got %q", shell.Name)
	}
	if !filepath.IsAbs(shell.Command) {
		t.Errorf("LookPath relativo deveria ser resolvido para absoluto, got %q", shell.Command)
	}
}

func TestDetectUnixShellLastResort(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// Nada encontrado: nem known paths, nem LookPath
	withSeams(t, notFound, neverExecutable)

	shell := detectUnixShell()
	if shell.Name != "sh" {
		t.Errorf("último recurso deveria ser sh, got %q", shell.Name)
	}
	if shell.Command != testShellBinSh {
		t.Errorf("último recurso deveria ser /bin/sh, got %q", shell.Command)
	}
	if len(shell.Args) != 1 || shell.Args[0] != "-c" {
		t.Errorf("Args deveria ser [\"-c\"], got %v", shell.Args)
	}
}

func TestDetectUnixShellProbeOrder(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// Tanto /usr/bin/bash quanto /bin/sh são executáveis.
	// /bin/bash NÃO é executável.
	// Deve retornar /usr/bin/bash (segundo known path do bash, antes de sh).
	withSeams(t, notFound, func(p string) bool {
		return p == "/usr/bin/bash" || p == testShellBinSh
	})

	shell := detectUnixShell()
	if shell.Name != "bash" {
		t.Errorf("bash deveria ter prioridade sobre sh, got %q", shell.Name)
	}
	if shell.Command != "/usr/bin/bash" {
		t.Errorf("deveria ser /usr/bin/bash (segundo known path), got %q", shell.Command)
	}
}

func TestDetectUnixShellKnownPathPriorityOverLookPath(t *testing.T) {
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	// checkExecutable encontra /bin/sh, LookPath encontra bash.
	// Known-path probing vem primeiro, e bash known paths falham,
	// mas sh known path (/bin/sh) funciona — deve retornar sh, não bash via LookPath.
	withSeams(t,
		func(name string) (string, error) {
			if name == "bash" {
				return "/opt/homebrew/bin/bash", nil
			}
			return "", fmt.Errorf("not found: %s", name)
		},
		func(p string) bool {
			// Somente /bin/sh é executável nos known paths
			return p == testShellBinSh
		},
	)

	shell := detectUnixShell()
	// /bin/sh é encontrado no probe (caminho 1), antes de LookPath (caminho 2).
	// Mas bash known paths vêm ANTES de sh known paths no loop.
	// Nenhum bash known path é executável → cai no sh known path → /bin/sh
	if shell.Name != "sh" {
		t.Errorf("known-path sh deveria ter prioridade sobre LookPath bash, got %q", shell.Name)
	}
	if shell.Command != testShellBinSh {
		t.Errorf("Command deveria ser /bin/sh, got %q", shell.Command)
	}
}

// Verifica que o lookPath real (exec.LookPath) é o default em produção.
func TestLookPathDefaultIsExecLookPath(t *testing.T) {
	// Ambas devem retornar o mesmo resultado para um binário que existe
	if runtime.GOOS == testOSWindows {
		t.Skip(testSkipUnixOnly)
	}
	realResult, realErr := exec.LookPath("sh")
	seamResult, seamErr := lookPath("sh")
	if realErr != seamErr {
		t.Errorf("lookPath default deveria usar exec.LookPath: err %v vs %v", seamErr, realErr)
	}
	if realResult != seamResult {
		t.Errorf("lookPath default deveria usar exec.LookPath: %q vs %q", seamResult, realResult)
	}
}
