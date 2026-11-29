// Package ollamactl tracks an Ollama process spawned by Shadow
// and provides Start / Stop / Cleanup helpers.
package ollamactl

import (
	"fmt"
	"log/slog"
	"net/http"
	"os/exec"
	"runtime"
	"sync"
	"time"
)

// Controller manages the Ollama process lifecycle.
type Controller struct {
	mu      sync.Mutex
	cmd     *exec.Cmd
	started bool // true if WE started it (vs. user started it externally)
}

// New creates a new Controller.
func New() *Controller { return &Controller{} }

// Start launches `ollama serve`. Returns "already_running", "started",
// "starting", or an error string.
func (c *Controller) Start() (status string, err error) {
	client := &http.Client{Timeout: 2 * time.Second}
	if resp, e := client.Get("http://localhost:11434/api/tags"); e == nil {
		resp.Body.Close()
		return "already_running", nil
	}

	ollamaPath, err := exec.LookPath("ollama")
	if err != nil {
		return "", fmt.Errorf("ollama not found in PATH")
	}

	cmd := exec.Command(ollamaPath, "serve")
	cmd.Stdout = nil
	cmd.Stderr = nil
	if runtime.GOOS == "windows" {
		setSysProcAttr(cmd)
	}
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("failed to start ollama: %w", err)
	}

	c.mu.Lock()
	c.cmd = cmd
	c.started = true
	c.mu.Unlock()

	go func() { _ = cmd.Wait() }()

	// Wait briefly for it to come up
	for i := 0; i < 10; i++ {
		time.Sleep(500 * time.Millisecond)
		if resp, e := client.Get("http://localhost:11434/api/tags"); e == nil {
			resp.Body.Close()
			return "started", nil
		}
	}
	return "starting", nil
}

// Stop kills the Ollama process if we started it.
func (c *Controller) Stop() error {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.cmd == nil || c.cmd.Process == nil {
		return nil
	}

	slog.Info("stopping ollama", "pid", c.cmd.Process.Pid)
	err := c.cmd.Process.Kill()
	c.cmd = nil
	c.started = false
	return err
}

// Running returns true if Ollama is responding on :11434.
func (c *Controller) Running() bool {
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get("http://localhost:11434/api/tags")
	if err != nil {
		return false
	}
	resp.Body.Close()
	return true
}

// WeStarted returns true if this Shadow session spawned Ollama.
func (c *Controller) WeStarted() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.started
}

// Cleanup kills Ollama if we started it. Call from shutdown hook.
func (c *Controller) Cleanup() {
	if !c.WeStarted() {
		return
	}
	if err := c.Stop(); err != nil {
		slog.Warn("failed to stop ollama on shutdown", "err", err)
	} else {
		slog.Info("ollama stopped on shutdown")
	}
}

// StopExternal kills Ollama even if we didn't start it (user clicked Stop
// while Ollama was already running).
func (c *Controller) StopExternal() error {
	// Try graceful first on Windows via taskkill
	if runtime.GOOS == "windows" {
		return exec.Command("taskkill", "/IM", "ollama.exe", "/F").Run()
	}
	// Unix: find and kill
	out, err := exec.Command("pgrep", "-f", "ollama serve").Output()
	if err != nil || len(out) == 0 {
		// Also try plain "ollama"
		out, err = exec.Command("pgrep", "ollama").Output()
		if err != nil {
			return fmt.Errorf("ollama process not found")
		}
	}
	// Kill all found PIDs
	pid := string(out[:len(out)-1]) // trim newline
	return exec.Command("kill", pid).Run()
}
