package mcp

import (
	"runtime"
	"strings"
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
	if runtime.GOOS == "windows" {
		args = []string{"--yes", "@modelcontextprotocol/server-filesystem", "C:\\Users"}
	} else {
		args = []string{"--yes", "@modelcontextprotocol/server-filesystem", "/home"}
	}
	result := injectFilesystemPaths("filesystem", args)
	if len(result) != len(args) {
		t.Errorf("should not inject when user provided paths, got %d args (was %d)", len(result), len(args))
	}
}

func TestInjectFilesystemPaths_InjectsRootPaths(t *testing.T) {
	args := []string{"--yes", "@modelcontextprotocol/server-filesystem"}
	result := injectFilesystemPaths("filesystem", args)

	injected := result[len(args):]
	if len(injected) == 0 {
		t.Fatal("should inject at least one path")
	}

	if runtime.GOOS == "windows" {
		// Should have at least C:\
		found := false
		for _, p := range injected {
			if strings.HasSuffix(p, ":\\") || p == "C:\\" {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("on Windows should inject drive letters, got: %v", injected)
		}
	} else {
		found := false
		for _, p := range injected {
			if p == "/" {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("on Unix should inject /, got: %v", injected)
		}
	}
}
