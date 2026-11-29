package tool

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// ShellConfig holds the detected shell configuration for executing commands.
// On Windows, PowerShell is preferred; on Unix, bash > sh.
type ShellConfig struct {
	Command string   // e.g. "bash", "powershell.exe", "cmd.exe"
	Args    []string // e.g. ["-c"], ["-NoProfile", "-NonInteractive", "-Command"], ["/C"]
	Name    string   // human-readable name: "bash", shellPowershell, "cmd"
}

// detectedShell is cached at init time since the OS doesn't change at runtime.
var detectedShell ShellConfig

// lookPath and checkExecutable are seams for testing. Production code uses
// exec.LookPath and isExecutable; tests can replace them to simulate
// environments where specific shells are absent.
var (
	lookPath        = exec.LookPath
	checkExecutable = isExecutable
)

func init() {
	detectedShell = detectShell()
}

// DetectShell returns the cached shell configuration for the current OS.
func DetectShell() ShellConfig {
	return detectedShell
}

// detectShell probes the system for the best available shell.
func detectShell() ShellConfig {
	if runtime.GOOS == platformWindows {
		return detectWindowsShell()
	}
	return detectUnixShell()
}

// detectWindowsShell prefers PowerShell > cmd.exe.
// Tries pwsh (PowerShell 7+) first, then powershell.exe (Windows PowerShell 5.1),
// then falls back to cmd.exe.
func detectWindowsShell() ShellConfig {
	// PowerShell 7+ (cross-platform, modern)
	if path, err := lookPath("pwsh.exe"); err == nil {
		return ShellConfig{
			Command: path,
			Args:    []string{"-NoProfile", "-NonInteractive", "-Command"},
			Name:    shellPowershell,
		}
	}
	// Windows PowerShell 5.1 (ships with Windows 10+)
	if path, err := lookPath("powershell.exe"); err == nil {
		return ShellConfig{
			Command: path,
			Args:    []string{"-NoProfile", "-NonInteractive", "-Command"},
			Name:    shellPowershell,
		}
	}
	// Fallback: cmd.exe (always available)
	return ShellConfig{
		Command: "cmd.exe",
		Args:    []string{"/C"},
		Name:    "cmd",
	}
}

// detectUnixShell prefers bash > sh.
// It probes well-known absolute paths first (/bin/bash, /usr/bin/bash, etc.)
// to avoid depending on PATH, then falls back to LookPath (after ensuring
// essential system dirs are in PATH). Any LookPath result is converted to an
// absolute path to prevent "." or empty PATH entries from leaking a relative
// binary into ShellConfig.Command.
func detectUnixShell() ShellConfig {
	// 1. Probe well-known absolute locations (independent of PATH).
	knownShells := []struct {
		paths []string
		name  string
	}{
		{paths: []string{"/bin/bash", "/usr/bin/bash", "/usr/local/bin/bash"}, name: "bash"},
		{paths: []string{"/bin/sh", "/usr/bin/sh"}, name: "sh"},
	}
	for _, s := range knownShells {
		for _, p := range s.paths {
			if checkExecutable(p) {
				return ShellConfig{Command: p, Args: []string{"-c"}, Name: s.name}
			}
		}
	}

	// 2. Fallback: LookPath after enriching PATH with essential dirs.
	ensureSystemPATH()

	for _, name := range []string{"bash", "sh"} {
		if p, err := lookPath(name); err == nil {
			// LookPath can return a relative path when PATH contains "." or
			// an empty element. Resolve it to an absolute path.
			abs, err := filepath.Abs(p)
			if err == nil {
				p = abs
			}
			return ShellConfig{Command: p, Args: []string{"-c"}, Name: name}
		}
	}

	// 3. Last resort: /bin/sh exists on every POSIX system.
	return ShellConfig{Command: "/bin/sh", Args: []string{"-c"}, Name: "sh"}
}

// isExecutable reports whether path exists and is executable by the current user.
func isExecutable(path string) bool {
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	return !info.IsDir() && info.Mode()&0o111 != 0
}

// ensureSystemPATH guarantees that /bin, /usr/bin and /usr/local/bin are
// present in PATH. It also strips empty entries ("" and ".") that Unix
// shells and exec.LookPath interpret as the current directory — a security
// risk because an attacker-controlled file in cwd could shadow a system
// binary.
//
// Electron packaged apps on macOS may inherit or construct a PATH that is
// missing essential directories or contains trailing/double separators
// (e.g. "/opt/homebrew/bin::/usr/local/sbin:"). This function normalizes
// the PATH so that downstream exec.LookPath calls behave predictably.
func ensureSystemPATH() {
	essentialDirs := []string{"/bin", "/usr/bin", "/usr/local/bin"}
	currentPATH := os.Getenv("PATH")
	pathSep := string(os.PathListSeparator)

	// Collect existing non-empty entries, preserving order, deduplicating.
	seen := make(map[string]bool)
	var clean []string
	for _, p := range strings.Split(currentPATH, pathSep) {
		if p == "" || p == "." {
			continue // drop empty and cwd entries
		}
		if !seen[p] {
			seen[p] = true
			clean = append(clean, p)
		}
	}

	// Append any essential dirs not already present.
	for _, dir := range essentialDirs {
		if !seen[dir] {
			seen[dir] = true
			clean = append(clean, dir)
		}
	}

	newPATH := strings.Join(clean, pathSep)
	if newPATH != currentPATH {
		os.Setenv("PATH", newPATH)
	}
}

// IsWindows returns true if the current OS is Windows.
func IsWindows() bool {
	return runtime.GOOS == platformWindows
}

// NormalizeLineEndings converts \r\n to \n for consistent output handling.
func NormalizeLineEndings(s string) string {
	return strings.ReplaceAll(s, "\r\n", "\n")
}

// ShellToolName returns "bash" on Unix (backwards compatibility) or "shell" on Windows.
// We keep "bash" on Unix to maintain tool name compatibility with existing sessions/prompts.
func ShellToolName() string {
	if runtime.GOOS == platformWindows {
		return "shell"
	}
	return "bash"
}

// ShellToolDescription returns a description appropriate for the detected shell.
func ShellToolDescription() string {
	shell := DetectShell()
	switch shell.Name {
	case shellPowershell:
		return "Executes a shell command using PowerShell with optional timeout. Use PowerShell syntax (e.g., Get-ChildItem, Select-String, Copy-Item). Do NOT use Unix commands like ls, grep, cat — use their PowerShell equivalents."
	case "cmd":
		return "Executes a shell command using cmd.exe with optional timeout. Use Windows command syntax (e.g., dir, findstr, type, copy)."
	default:
		return "Executes a bash command in a persistent shell session with optional timeout."
	}
}
