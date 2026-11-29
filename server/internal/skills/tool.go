package skills

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/kear07/ghost-server/internal/tool"
)

// SkillTool wraps a skill that has scripts/ and exposes it as a Tool
// for LLM function calling. The LLM can invoke the skill's main script
// with parameters, and the output is returned as a tool result.
//
// Tool name format: "skill_{slug}" (e.g. "skill_audit-website")
//
// The main script is determined by priority:
//  1. scripts/run.sh (or run.py, run.js)
//  2. First executable file in scripts/
//
// Parameters are passed as JSON to stdin. Environment variables include
// SKILL_NAME, SKILL_DIR, SKILL_PARAMS (raw JSON), and WORK_DIR.
type SkillTool struct {
	skill      Skill
	scriptPath string // resolved path to main script
}

const (
	skillToolPrefix     = "skill_"
	skillDefaultTimeout = 120000 // 120s in milliseconds (matches BashTool)
	skillMaxOutput      = 50 * 1024
)

// skillToolParams is the JSON Schema for skill tool parameters.
// Skills receive a flexible "input" string that the LLM can fill.
type skillToolParams struct {
	Input   string `json:"input"`
	Timeout *int   `json:"timeout,omitempty"`
}

// NewSkillTool creates a tool wrapper for a skill with scripts.
// Returns nil if the skill has no scripts or no valid entry point.
func NewSkillTool(s Skill) *SkillTool {
	if !s.HasScripts || s.Path == "" {
		return nil
	}

	scriptPath := resolveMainScript(filepath.Join(s.Path, "scripts"))
	if scriptPath == "" {
		return nil
	}

	return &SkillTool{
		skill:      s,
		scriptPath: scriptPath,
	}
}

// Name returns the tool name with "skill_" prefix.
// The slug is sanitized to match the LLM API pattern ^[a-zA-Z0-9_-]{1,128}$.
func (t *SkillTool) Name() string {
	return sanitizeToolName(skillToolPrefix + t.skill.Slug)
}

// invalidToolNameChars matches any character not allowed in LLM tool names.
var invalidToolNameChars = regexp.MustCompile(`[^a-zA-Z0-9_-]`)

// sanitizeToolName replaces invalid characters with underscores and truncates to 128 chars.
func sanitizeToolName(name string) string {
	s := invalidToolNameChars.ReplaceAllString(name, "_")
	if len(s) > 128 {
		s = s[:128]
	}
	return s
}

// Description returns the skill description for the LLM.
func (t *SkillTool) Description() string {
	desc := t.skill.Description
	if desc == "" {
		desc = fmt.Sprintf("Execute the %s skill script", t.skill.Name)
	}
	// Append a brief content summary if available (first ~200 chars of markdown body)
	if t.skill.Content != "" {
		summary := t.skill.Content
		if len(summary) > 200 {
			summary = summary[:200] + "..."
		}
		// Take just the first line for brevity
		if idx := strings.IndexByte(summary, '\n'); idx > 0 {
			summary = summary[:idx]
		}
		if summary != "" {
			desc += " — " + strings.TrimSpace(summary)
		}
	}
	return desc
}

// Parameters returns the JSON Schema for this tool's parameters.
// The schema adapts based on the script type and skill metadata.
func (t *SkillTool) Parameters() json.RawMessage {
	inputDesc := "Input or instructions to pass to the skill script"
	if t.skill.Description != "" {
		inputDesc = t.skill.Description
	}

	ext := strings.ToLower(filepath.Ext(t.scriptPath))
	switch ext {
	case ".sh":
		inputDesc += " (passed via stdin to bash script)"
	case ".py":
		inputDesc += " (passed via stdin to Python script)"
	case ".js", ".ts":
		inputDesc += " (passed via stdin to Node.js script)"
	}

	// Build the schema with proper JSON escaping
	schema := map[string]any{
		"type": "object",
		"properties": map[string]any{
			"input": map[string]any{
				"type":        "string",
				"description": inputDesc,
			},
			"timeout": map[string]any{
				"type":        "integer",
				"description": "Timeout in milliseconds (default 120000)",
			},
		},
		"required":             []string{"input"},
		"additionalProperties": false,
	}

	b, err := json.Marshal(schema)
	if err != nil {
		slog.Warn("failed to marshal skill tool parameters schema", "skill", t.skill.Slug, "err", err)
		return json.RawMessage(`{"type":"object","properties":{"input":{"type":"string","description":"Input to pass to the skill"}},"required":["input"]}`)
	}
	return b
}

// Execute runs the skill's main script with the given parameters.
// Parameters are passed as JSON via stdin and as SKILL_PARAMS env var.
// The working directory is set from the context.
func (t *SkillTool) Execute(ctx context.Context, params json.RawMessage) (*tool.Result, error) {
	var p skillToolParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &tool.Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	// Timeout
	timeoutMs := skillDefaultTimeout
	if p.Timeout != nil && *p.Timeout > 0 {
		timeoutMs = *p.Timeout
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()

	// Determine interpreter based on extension
	interpreter, args := resolveInterpreter(t.scriptPath)
	cmdArgs := make([]string, len(args)+1)
	copy(cmdArgs, args)
	cmdArgs[len(args)] = t.scriptPath
	cmd := exec.CommandContext(ctx, interpreter, cmdArgs...)

	// Working directory: prefer WorkDirKey, then DirectoryKey (skill tools
	// bypass the native registry which normally does the DirectoryKey→WorkDirKey
	// mapping), then fall back to the skill's own directory.
	cmd.Dir = t.skill.Path // default fallback
	if wd := tool.WorkDirFromContext(ctx); wd != "" {
		cmd.Dir = wd
	} else if wd := tool.DirectoryFromContext(ctx); wd != "" {
		cmd.Dir = wd
	}

	// Environment
	cmd.Env = os.Environ()
	cmd.Env = append(cmd.Env,
		"SKILL_NAME="+t.skill.Name,
		"SKILL_SLUG="+t.skill.Slug,
		"SKILL_DIR="+t.skill.Path,
		"SKILL_PARAMS="+string(params),
		"WORK_DIR="+cmd.Dir,
	)

	// Pass input via stdin
	cmd.Stdin = strings.NewReader(p.Input)

	// Capture output (combined stdout+stderr)
	var buf bytes.Buffer
	cmd.Stdout = &buf
	cmd.Stderr = &buf

	err := cmd.Run()

	output := buf.Bytes()
	truncated := false
	if len(output) > skillMaxOutput {
		output = output[:skillMaxOutput]
		// Ensure we don't cut in the middle of a UTF-8 sequence
		for len(output) > 0 && !utf8.Valid(output) {
			output = output[:len(output)-1]
		}
		truncated = true
		slog.Warn("skill script output truncated",
			"skill", t.skill.Slug,
			"originalBytes", buf.Len(),
			"maxBytes", skillMaxOutput,
		)
	}

	result := &tool.Result{
		Output: string(output),
	}

	if truncated {
		result.Output += "\n... [output truncated at 50KB]"
	}

	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			result.Error = "skill script timed out"
		} else {
			result.Error = fmt.Sprintf("script exited with error: %v", err)
		}
	}

	return result, nil
}

// IsSkillTool checks if a tool name is a skill tool.
func IsSkillTool(name string) bool {
	return strings.HasPrefix(name, skillToolPrefix)
}

// ── helpers ─────────────────────────────────────────────────────────────────

// resolveMainScript finds the main entry point script in a scripts/ directory.
// Priority: run.sh > run.py > run.js > run.ts > first executable file.
func resolveMainScript(scriptsDir string) string {
	// Check for conventional entry points
	for _, name := range []string{"run.sh", "run.py", "run.js", "run.ts", "main.sh", "main.py", "main.js"} {
		p := filepath.Join(scriptsDir, name)
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}

	// Fallback: first file in the directory
	entries, err := os.ReadDir(scriptsDir)
	if err != nil {
		return ""
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		return filepath.Join(scriptsDir, entry.Name())
	}

	return ""
}

// resolveInterpreter determines the correct interpreter for a script file.
// On Windows, .sh files use PowerShell and python3 becomes python.
func resolveInterpreter(scriptPath string) (interpreter string, args []string) {
	ext := strings.ToLower(filepath.Ext(scriptPath))

	if runtime.GOOS == "windows" {
		switch ext {
		case ".py":
			// On Windows, python3 may not exist — "python" is the standard name
			if _, err := exec.LookPath("python3"); err == nil {
				return "python3", nil
			}
			return "python", nil
		case ".js":
			return "node", nil
		case ".ts":
			return "npx", []string{"--yes", "tsx"}
		case ".ps1":
			return "powershell.exe", []string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File"}
		case ".bat", ".cmd":
			return "cmd.exe", []string{"/C"}
		case ".sh":
			// On Windows, .sh files require bash (Git Bash / WSL).
			// PowerShell cannot execute POSIX shell scripts.
			if _, err := exec.LookPath("bash"); err == nil {
				return "bash", nil
			}
			if _, err := exec.LookPath("sh"); err == nil {
				return "sh", nil
			}
			// Return bash anyway — will produce a clear "bash: not found" error
			return "bash", nil
		default:
			// Unknown extension on Windows — try cmd.exe
			return "cmd.exe", []string{"/C"}
		}
	}

	// Unix behavior (unchanged)
	switch ext {
	case ".py":
		return "python3", nil
	case ".js":
		return "node", nil
	case ".ts":
		return "npx", []string{"--yes", "tsx"}
	case ".sh", "":
		return "bash", nil
	default:
		return "bash", nil
	}
}
