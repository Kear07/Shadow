package tool

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os/exec"
	"sync"
	"sync/atomic"
	"time"
)

const (
	defaultBashTimeout    = 120000 // ms
	maxOutputBytes        = 50 * 1024
	progressThrottleDelay = 200 * time.Millisecond
)

type bashParams struct {
	Command     string `json:"command"`
	Description string `json:"description,omitempty"`
	Timeout     *int   `json:"timeout,omitempty"`
	WorkDir     string `json:"workdir,omitempty"`
}

// BashTool executa comandos shell usando o shell detectado do sistema.
// No Unix usa bash (ou sh), no Windows usa PowerShell (ou cmd.exe).
// Implementa as interfaces Tool e StreamingTool.
type BashTool struct {
	safety atomic.Pointer[SafetyChecker] // thread-safe, pode ser nil (sem verificação de segurança)
}

func NewBashTool() *BashTool { return &BashTool{} }

// NewBashToolWithSafety cria um BashTool com verificação de segurança habilitada.
func NewBashToolWithSafety(safety *SafetyChecker) *BashTool {
	b := &BashTool{}
	b.safety.Store(safety)
	return b
}

// SetSafety configura o verificador de segurança após a construção.
// Usado quando dependências (como FlagReader) são conectadas depois.
// Thread-safe via atomic.Pointer.
func (b *BashTool) SetSafety(safety *SafetyChecker) {
	b.safety.Store(safety)
}

func (b *BashTool) Name() string { return ShellToolName() }

func (b *BashTool) Description() string {
	return ShellToolDescription()
}

func (b *BashTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "command": {
      "type": "string",
      "description": "The command to execute"
    },
    "description": {
      "type": "string",
      "description": "Clear, concise description of what this command does"
    },
    "timeout": {
      "type": "number",
      "description": "Optional timeout in milliseconds (default 120000)"
    },
    "workdir": {
      "type": "string",
      "description": "The working directory to run the command in"
    }
  },
  "required": ["command"],
  "additionalProperties": false
}`)
}

// Execute runs the command without streaming (satisfies Tool interface).
func (b *BashTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return b.ExecuteStream(ctx, params, nil)
}

// ExecuteStream runs the command with optional progress streaming (satisfies StreamingTool interface).
func (b *BashTool) ExecuteStream(ctx context.Context, params json.RawMessage, onProgress ProgressFunc) (*Result, error) {
	var p bashParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.Command == "" {
		return &Result{Error: "command is required"}, nil
	}

	// ── Verificação de segurança: intercepta comandos destrutivos antes da execução ──
	if sc := b.safety.Load(); sc != nil {
		if verdict := sc.Check(p.Command); verdict != nil && verdict.Blocked {
			return &Result{
				Error: fmt.Sprintf("Comando bloqueado: %s (%s). Este comando não pode ser executado.", verdict.Reason, verdict.PatternID),
			}, nil
		}
	}

	timeoutMs := defaultBashTimeout
	if p.Timeout != nil && *p.Timeout > 0 {
		timeoutMs = *p.Timeout
	}

	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()

	// Use the detected shell for the current OS
	shell := DetectShell()
	args := make([]string, len(shell.Args)+1)
	copy(args, shell.Args)
	args[len(shell.Args)] = p.Command
	cmd := exec.CommandContext(ctx, shell.Command, args...)

	// Determine working directory: explicit param > context > current.
	switch {
	case p.WorkDir != "":
		cmd.Dir = p.WorkDir
	default:
		if wd := WorkDirFromContext(ctx); wd != "" {
			cmd.Dir = wd
		}
	}

	// If no progress callback, fall back to simple blocking execution.
	if onProgress == nil {
		var buf bytes.Buffer
		cmd.Stdout = &buf
		cmd.Stderr = &buf

		err := cmd.Run()
		output := buf.Bytes()
		// Normalize Windows line endings
		if IsWindows() {
			output = []byte(NormalizeLineEndings(string(output)))
		}
		return buildResult(output, err, ctx)
	}

	// Streaming execution: pipe stdout+stderr, read incrementally.
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("stdout pipe: %w", err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, fmt.Errorf("stderr pipe: %w", err)
	}

	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start command: %w", err)
	}

	// Combine stdout + stderr into one reader.
	combined := io.MultiReader(stdout, stderr)

	// Read output in a goroutine, accumulate, and call onProgress throttled.
	var (
		mu        sync.Mutex
		buf       bytes.Buffer
		truncated bool
	)

	// Throttle: track last progress emission time.
	// Inicializa em zero para que a primeira emissão nunca seja rejeitada pelo throttle.
	var lastEmit time.Time
	emitProgress := func(force bool) {
		mu.Lock()
		defer mu.Unlock()
		now := time.Now()
		if !force && now.Sub(lastEmit) < progressThrottleDelay {
			return
		}
		if buf.Len() > 0 {
			lastEmit = now
			snapshot := buf.String()
			// Normalize Windows line endings in progress output too
			if IsWindows() {
				snapshot = NormalizeLineEndings(snapshot)
			}
			if truncated {
				snapshot += "\n... [output truncated at 50KB]"
			}
			onProgress(snapshot)
		}
	}

	// Read loop in goroutine.
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		scanner := bufio.NewScanner(combined)
		// Allow lines up to 256KB (some tools produce long lines).
		scanner.Buffer(make([]byte, 0, 256*1024), 256*1024)
		for scanner.Scan() {
			mu.Lock()
			if truncated {
				mu.Unlock()
				continue
			}
			line := scanner.Bytes()
			if buf.Len()+len(line)+1 > maxOutputBytes {
				// Truncate: write what fits, mark truncated.
				remaining := maxOutputBytes - buf.Len()
				if remaining > 0 {
					buf.Write(line[:remaining])
				}
				truncated = true
				mu.Unlock()
				emitProgress(true) // force emit the truncation notice
				continue
			}
			if buf.Len() > 0 {
				buf.WriteByte('\n')
			}
			buf.Write(line)
			mu.Unlock()
			emitProgress(false)
		}
		// Final emit after read completes.
		emitProgress(true)
	}()

	// Wait for process to exit.
	cmdErr := cmd.Wait()
	// Wait for read goroutine to finish (pipes close after Wait).
	<-readDone

	mu.Lock()
	output := buf.Bytes()
	wasTruncated := truncated
	mu.Unlock()

	// Normalize Windows line endings
	outputStr := string(output)
	if IsWindows() {
		outputStr = NormalizeLineEndings(outputStr)
	}

	result := &Result{Output: outputStr}
	if wasTruncated {
		result.Output += "\n... [output truncated at 50KB]"
	}

	if cmdErr != nil {
		if ctx.Err() == context.DeadlineExceeded {
			result.Error = "command timed out"
		} else {
			result.Error = cmdErr.Error()
		}
	}

	return result, nil
}

// buildResult creates a Result from raw output bytes and a cmd.Run error.
func buildResult(output []byte, err error, ctx context.Context) (*Result, error) {
	truncated := false
	if len(output) > maxOutputBytes {
		output = output[:maxOutputBytes]
		truncated = true
	}

	result := &Result{Output: string(output)}
	if truncated {
		result.Output += "\n... [output truncated at 50KB]"
	}

	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			result.Error = "command timed out"
		} else {
			result.Error = err.Error()
		}
	}

	return result, nil
}

// Compile-time check that BashTool implements StreamingTool.
var _ StreamingTool = (*BashTool)(nil)
