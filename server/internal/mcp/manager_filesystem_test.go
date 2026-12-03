package mcp

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInjectFilesystemPaths_NonFilesystemServer(t *testing.T) {
	args := []string{"--yes", "@modelcontextprotocol/server-github"}
	result := injectFilesystemPaths("github", args)
	if len(result) != len(args) {
		t.Errorf("should not modify args for non-filesystem server, got %d args (was %d)", len(result), len(args))
	}
}

func TestInjectFilesystemPaths_DetectsByKey(t *testing.T) {
	args := []string{"--yes", "some-other-package"}
	result := injectFilesystemPaths("filesystem", args)
	if len(result) <= len(args) {
		t.Error("should inject paths when key is 'filesystem'")
	}
}

func TestInjectFilesystemPaths_DetectsByPackageName(t *testing.T) {
	args := []string{"--yes", "@modelcontextprotocol/server-filesystem"}
	result := injectFilesystemPaths("my-fs", args)
	if len(result) <= len(args) {
		t.Error("should inject paths when args contain server-filesystem package")
	}
}

func TestInjectFilesystemPaths_RespectsUserPaths(t *testing.T) {
	var args []string
	if os.PathSeparator == '\\' {
		args = []string{"--yes", "@modelcontextprotocol/server-filesystem", `C:\Users`}
	} else {
		args = []string{"--yes", "@modelcontextprotocol/server-filesystem", "/home"}
	}
	result := injectFilesystemPaths("filesystem", args)
	if len(result) != len(args) {
		t.Errorf("should not inject when user provided paths, got %d args (was %d)", len(result), len(args))
	}
}

// A raiz de um volume nunca pode ser injetada: é a máquina inteira, C:\Windows
// incluído. O agente recebe o diretório de trabalho do projeto.
func TestInjectFilesystemPaths_NeverInjectsFilesystemRoot(t *testing.T) {
	args := []string{"--yes", "@modelcontextprotocol/server-filesystem"}
	result := injectFilesystemPaths("filesystem", args)
	injected := result[len(args):]

	if len(injected) == 0 {
		t.Fatal("should inject at least one path")
	}

	for _, p := range injected {
		if isFilesystemRoot(filepath.Clean(p)) {
			t.Errorf("injected a filesystem root %q; the agent must not get the whole disk", p)
		}
	}

	wd, err := os.Getwd()
	if err != nil {
		t.Fatalf("os.Getwd: %v", err)
	}
	want := filepath.Clean(wd)
	if isFilesystemRoot(want) {
		// Rodando da raiz do volume: não há o que injetar com segurança.
		return
	}

	found := false
	for _, p := range injected {
		if p == want {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("should inject the working directory %q, got: %v", want, injected)
	}
}
