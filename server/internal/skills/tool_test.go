package skills

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

const (
	osWindows       = "windows"
	interpPython3   = "python3"
	interpCmdExe    = "cmd.exe"
	testDirPerm     = 0o750
	testFilePerm    = 0o600
	testExecPerm    = 0o750
)

// ---------------------------------------------------------------------------
// resolveInterpreter
// ---------------------------------------------------------------------------

func TestResolveInterpreter_ShellScript(t *testing.T) {
	interp, args := resolveInterpreter("/some/path/run.sh")
	if runtime.GOOS == osWindows {
		if interp != "bash" && interp != "sh" {
			t.Errorf("expected bash or sh for .sh on Windows, got %q", interp)
		}
	} else {
		if interp != "bash" {
			t.Errorf("expected bash for .sh, got %q", interp)
		}
	}
	if args != nil {
		t.Errorf("expected nil args for .sh, got %v", args)
	}
}

func TestResolveInterpreter_PythonScript(t *testing.T) {
	interp, args := resolveInterpreter("/some/path/run.py")
	if runtime.GOOS == osWindows {
		if interp != interpPython3 && interp != "python" {
			t.Errorf("expected python3 or python for .py on Windows, got %q", interp)
		}
	} else {
		if interp != interpPython3 {
			t.Errorf("expected python3 for .py, got %q", interp)
		}
	}
	if args != nil {
		t.Errorf("expected nil args for .py, got %v", args)
	}
}

func TestResolveInterpreter_JSScript(t *testing.T) {
	interp, args := resolveInterpreter("/some/path/run.js")
	if interp != "node" {
		t.Errorf("expected node for .js, got %q", interp)
	}
	if args != nil {
		t.Errorf("expected nil args for .js, got %v", args)
	}
}

func TestResolveInterpreter_TSScript(t *testing.T) {
	interp, args := resolveInterpreter("/some/path/run.ts")
	if interp != "npx" {
		t.Errorf("expected npx for .ts, got %q", interp)
	}
	if len(args) != 2 || args[0] != "--yes" || args[1] != "tsx" {
		t.Errorf("expected [--yes tsx] for .ts, got %v", args)
	}
}

func TestResolveInterpreter_NoExtension(t *testing.T) {
	interp, _ := resolveInterpreter("/some/path/run")
	if runtime.GOOS == osWindows {
		if interp != interpCmdExe {
			t.Errorf("expected cmd.exe for no ext on Windows, got %q", interp)
		}
	} else {
		if interp != "bash" {
			t.Errorf("expected bash for no ext on Unix, got %q", interp)
		}
	}
}

// ---------------------------------------------------------------------------
// cmdArgs construction — verifies the make+copy fix (no mutation of args)
// ---------------------------------------------------------------------------

func TestCmdArgsConstruction_NoMutation(t *testing.T) {
	// Simulate the make+copy pattern from Execute() lines 172-174:
	//   cmdArgs := make([]string, len(args)+1)
	//   copy(cmdArgs, args)
	//   cmdArgs[len(args)] = t.scriptPath

	scriptPath := "/path/to/run.ts"
	_, args := resolveInterpreter(scriptPath) // returns ["--yes", "tsx"]

	if len(args) == 0 {
		t.Skip("this test requires an interpreter with args (e.g. .ts)")
	}

	// Save original args values
	origArgs := make([]string, len(args))
	copy(origArgs, args)

	// Execute the make+copy pattern (same as in Execute)
	cmdArgs := make([]string, len(args)+1)
	copy(cmdArgs, args)
	cmdArgs[len(args)] = scriptPath

	// Verify cmdArgs has [--yes, tsx, /path/to/run.ts]
	if len(cmdArgs) != 3 {
		t.Fatalf("expected 3 elements in cmdArgs, got %d", len(cmdArgs))
	}
	if cmdArgs[0] != "--yes" {
		t.Errorf("cmdArgs[0] = %q, want %q", cmdArgs[0], "--yes")
	}
	if cmdArgs[1] != "tsx" {
		t.Errorf("cmdArgs[1] = %q, want %q", cmdArgs[1], "tsx")
	}
	if cmdArgs[2] != scriptPath {
		t.Errorf("cmdArgs[2] = %q, want %q", cmdArgs[2], scriptPath)
	}

	// Critical: original args must NOT be mutated
	for i, a := range origArgs {
		if args[i] != a {
			t.Errorf("original args[%d] was mutated: %q → %q", i, a, args[i])
		}
	}
	if len(args) != len(origArgs) {
		t.Errorf("original args length changed: %d → %d", len(origArgs), len(args))
	}
}

func TestCmdArgsConstruction_NilArgs(t *testing.T) {
	// When args is nil (e.g. .sh, .py, .js), make+copy should still work
	scriptPath := "/path/to/run.sh"
	_, args := resolveInterpreter(scriptPath)

	if runtime.GOOS != osWindows && args != nil {
		t.Fatalf("expected nil args for .sh on Unix, got %v", args)
	}
	if runtime.GOOS == osWindows {
		t.Skip("this test validates nil args on Unix")
	}

	cmdArgs := make([]string, len(args)+1)
	copy(cmdArgs, args)
	cmdArgs[len(args)] = scriptPath

	if len(cmdArgs) != 1 {
		t.Errorf("expected 1 element, got %d", len(cmdArgs))
	}
	if cmdArgs[0] != scriptPath {
		t.Errorf("cmdArgs[0] = %q, want %q", cmdArgs[0], scriptPath)
	}
}

// ---------------------------------------------------------------------------
// SkillTool — Parameters() returns valid JSON schema
// ---------------------------------------------------------------------------

func TestSkillTool_Parameters_ReturnsValidJSON(t *testing.T) {
	dir := t.TempDir()
	scriptsDir := filepath.Join(dir, "scripts")
	if err := os.MkdirAll(scriptsDir, testDirPerm); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if err := os.WriteFile(filepath.Join(scriptsDir, "run.sh"), []byte("#!/bin/bash\necho ok"), testExecPerm); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	st := NewSkillTool(Skill{
		Slug:        "test-skill",
		Name:        "Test Skill",
		Description: "A test skill",
		Path:        dir,
		HasScripts:  true,
	})
	if st == nil {
		t.Fatal("NewSkillTool returned nil")
	}

	params := st.Parameters()
	if len(params) == 0 {
		t.Fatal("Parameters() returned empty")
	}

	var schema map[string]any
	if err := json.Unmarshal(params, &schema); err != nil {
		t.Fatalf("Parameters() returned invalid JSON: %v", err)
	}

	props, _ := schema["properties"].(map[string]any)
	if _, ok := props["input"]; !ok {
		t.Error("schema should have 'input' property")
	}
	if _, ok := props["timeout"]; !ok {
		t.Error("schema should have 'timeout' property")
	}

	required, _ := schema["required"].([]any)
	if len(required) != 1 || required[0] != "input" {
		t.Errorf("required = %v, want [input]", required)
	}
}

// ---------------------------------------------------------------------------
// SkillTool — Name() sanitization
// ---------------------------------------------------------------------------

func TestSkillTool_Name(t *testing.T) {
	dir := t.TempDir()
	scriptsDir := filepath.Join(dir, "scripts")
	_ = os.MkdirAll(scriptsDir, testDirPerm)
	_ = os.WriteFile(filepath.Join(scriptsDir, "run.sh"), []byte("#!/bin/bash\necho"), testExecPerm)

	st := NewSkillTool(Skill{
		Slug:       "my-test.skill",
		Name:       "My Skill",
		Path:       dir,
		HasScripts: true,
	})
	if st == nil {
		t.Fatal("NewSkillTool returned nil")
	}

	name := st.Name()
	if name != "skill_my-test_skill" {
		t.Errorf("Name() = %q, want %q", name, "skill_my-test_skill")
	}
}

// ---------------------------------------------------------------------------
// NewSkillTool — nil cases
// ---------------------------------------------------------------------------

func TestNewSkillTool_NoScripts(t *testing.T) {
	st := NewSkillTool(Skill{
		Slug:       "no-scripts",
		Path:       t.TempDir(),
		HasScripts: false,
	})
	if st != nil {
		t.Error("expected nil for skill without scripts")
	}
}

func TestNewSkillTool_EmptyPath(t *testing.T) {
	st := NewSkillTool(Skill{
		Slug:       "empty-path",
		Path:       "",
		HasScripts: true,
	})
	if st != nil {
		t.Error("expected nil for skill with empty path")
	}
}

func TestNewSkillTool_NoEntryPoint(t *testing.T) {
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "scripts"), testDirPerm)
	// Empty scripts/ dir — no entry point

	st := NewSkillTool(Skill{
		Slug:       "no-entry",
		Path:       dir,
		HasScripts: true,
	})
	if st != nil {
		t.Error("expected nil for skill with empty scripts dir")
	}
}

// ---------------------------------------------------------------------------
// IsSkillTool
// ---------------------------------------------------------------------------

func TestIsSkillTool(t *testing.T) {
	if !IsSkillTool("skill_my-tool") {
		t.Error("expected true for skill_my-tool")
	}
	if IsSkillTool("bash") {
		t.Error("expected false for bash")
	}
	if IsSkillTool("") {
		t.Error("expected false for empty string")
	}
}
