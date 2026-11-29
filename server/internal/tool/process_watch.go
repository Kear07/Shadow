package tool

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"time"
)

// ProcessWatchTool watches process output and returns the last N lines on demand.
// Designed for observing long-running processes (dev servers, builds, etc.)
// without blocking the agent.
type ProcessWatchTool struct {
	mu        sync.RWMutex
	processes map[string]*watchedProcess
}

type watchedProcess struct {
	cmd    *exec.Cmd
	cancel context.CancelFunc
	lines  []string // ring buffer of last N lines
	maxLen int
	mu     sync.Mutex
	done   bool
	err    error
}

type processWatchParams struct {
	Action  string `json:"action"`  // "start", "read", "stop", "list"
	ID      string `json:"id"`      // process identifier
	Command string `json:"command"` // shell command to run (for "start")
	Lines   int    `json:"lines"`   // number of lines to return (default 50)
}

func NewProcessWatchTool() *ProcessWatchTool {
	return &ProcessWatchTool{
		processes: make(map[string]*watchedProcess),
	}
}

func (t *ProcessWatchTool) Name() string { return "process_watch" }

func (t *ProcessWatchTool) Description() string {
	return `Watch a background process and read its output on demand.

Actions:
- "start": Start watching a command (runs in background, captures stdout+stderr)
- "read": Get the last N lines of output from a watched process
- "stop": Stop a watched process
- "list": List all watched processes and their status

Use this to monitor dev servers, builds, or any long-running process without blocking.
The process runs in the background and output is captured in a ring buffer.`
}

func (t *ProcessWatchTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"action": {
				"type": "string",
				"enum": ["start", "read", "stop", "list"],
				"description": "Action to perform"
			},
			"id": {
				"type": "string",
				"description": "Identifier for the process (required for start/read/stop)"
			},
			"command": {
				"type": "string",
				"description": "Shell command to execute (required for start)"
			},
			"lines": {
				"type": "integer",
				"description": "Number of recent lines to return (default 50, max 500)"
			}
		},
		"required": ["action"]
	}`)
}

func (t *ProcessWatchTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p processWatchParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.Lines <= 0 {
		p.Lines = 50
	}
	if p.Lines > 500 {
		p.Lines = 500
	}

	switch p.Action {
	case "start":
		return t.start(p)
	case "read":
		return t.read(p)
	case "stop":
		return t.stop(p)
	case "list":
		return t.list()
	default:
		return &Result{Error: fmt.Sprintf("unknown action: %q (use start, read, stop, list)", p.Action)}, nil
	}
}

func (t *ProcessWatchTool) start(p processWatchParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for start"}, nil
	}
	if p.Command == "" {
		return &Result{Error: "command is required for start"}, nil
	}

	t.mu.Lock()
	if _, exists := t.processes[p.ID]; exists {
		t.mu.Unlock()
		return &Result{Error: fmt.Sprintf("process %q already exists (stop it first)", p.ID)}, nil
	}
	t.mu.Unlock()

	ctx, cancel := context.WithCancel(context.Background())

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.CommandContext(ctx, "powershell", "-NoProfile", "-Command", p.Command)
	} else {
		cmd = exec.CommandContext(ctx, "sh", "-c", p.Command)
	}

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		return &Result{Error: "failed to create stdout pipe: " + err.Error()}, nil
	}
	cmd.Stderr = cmd.Stdout // merge stderr into stdout

	wp := &watchedProcess{
		cmd:    cmd,
		cancel: cancel,
		maxLen: 500,
	}

	if err := cmd.Start(); err != nil {
		cancel()
		return &Result{Error: "failed to start process: " + err.Error()}, nil
	}

	// Background goroutine to read output
	go func() {
		scanner := bufio.NewScanner(stdout)
		scanner.Buffer(make([]byte, 64*1024), 256*1024) // 256KB max line
		for scanner.Scan() {
			line := scanner.Text()
			wp.mu.Lock()
			wp.lines = append(wp.lines, line)
			if len(wp.lines) > wp.maxLen {
				wp.lines = wp.lines[len(wp.lines)-wp.maxLen:]
			}
			wp.mu.Unlock()
		}
		wp.mu.Lock()
		wp.done = true
		if err := cmd.Wait(); err != nil {
			wp.err = err
		}
		wp.mu.Unlock()
	}()

	t.mu.Lock()
	t.processes[p.ID] = wp
	t.mu.Unlock()

	// Give the process a moment to start
	time.Sleep(100 * time.Millisecond)

	return &Result{Output: fmt.Sprintf("Process %q started (pid %d). Use action=read to see output.", p.ID, cmd.Process.Pid)}, nil
}

func (t *ProcessWatchTool) read(p processWatchParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for read"}, nil
	}

	t.mu.RLock()
	wp, exists := t.processes[p.ID]
	t.mu.RUnlock()

	if !exists {
		return &Result{Error: fmt.Sprintf("no process with id %q (use action=list to see active processes)", p.ID)}, nil
	}

	wp.mu.Lock()
	lines := wp.lines
	isDone := wp.done
	procErr := wp.err
	if len(lines) > p.Lines {
		lines = lines[len(lines)-p.Lines:]
	}
	// Copy to avoid holding the lock
	result := make([]string, len(lines))
	copy(result, lines)
	wp.mu.Unlock()

	output := strings.Join(result, "\n")
	status := "running"
	if isDone {
		status = "exited"
		if procErr != nil {
			status = fmt.Sprintf("exited with error: %v", procErr)
		}
	}

	return &Result{Output: fmt.Sprintf("[%s | status: %s | lines: %d]\n\n%s", p.ID, status, len(result), output)}, nil
}

func (t *ProcessWatchTool) stop(p processWatchParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for stop"}, nil
	}

	t.mu.Lock()
	wp, exists := t.processes[p.ID]
	if !exists {
		t.mu.Unlock()
		return &Result{Error: fmt.Sprintf("no process with id %q", p.ID)}, nil
	}
	delete(t.processes, p.ID)
	t.mu.Unlock()

	wp.cancel()
	return &Result{Output: fmt.Sprintf("Process %q stopped.", p.ID)}, nil
}

func (t *ProcessWatchTool) list() (*Result, error) {
	t.mu.RLock()
	defer t.mu.RUnlock()

	if len(t.processes) == 0 {
		return &Result{Output: "No watched processes."}, nil
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("Watched processes (%d):\n", len(t.processes)))
	for id, wp := range t.processes {
		wp.mu.Lock()
		status := "running"
		if wp.done {
			status = "exited"
		}
		lineCount := len(wp.lines)
		wp.mu.Unlock()
		sb.WriteString(fmt.Sprintf("  - %s: %s (%d lines captured)\n", id, status, lineCount))
	}
	return &Result{Output: sb.String()}, nil
}
