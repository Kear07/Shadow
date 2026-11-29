package engine

import (
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
)

// mistakeStore is the narrow interface needed by MistakeLearner.
type mistakeStore interface {
	SaveMemory(m *session.Memory) error
	FindSimilarMemory(content, memType string) (*session.Memory, error)
}

// MistakeLearner observes tool execution patterns within a session and
// automatically saves observations when it detects the agent is making
// mistakes — without requiring user feedback or extra LLM calls.
//
// Detection is purely heuristic (zero cost):
//   - Same tool failing repeatedly with similar errors
//   - Edit -> build/test failure cycle (agent broke something)
//   - Rewriting the same file too many times (uncertain approach)
type MistakeLearner struct {
	store mistakeStore
	mu    sync.Mutex

	// Per-session state, keyed by sessionID.
	sessions map[string]*sessionMistakeState
}

type sessionMistakeState struct {
	toolErrors   map[string][]string // toolName -> error messages
	fileEdits    map[string]int      // filePath -> count
	recentEdits  []recentEdit
	savedKeys    map[string]bool
	lastActivity time.Time
}

type recentEdit struct {
	file string
	at   time.Time
}

// NewMistakeLearner creates a learner backed by the given memory store.
func NewMistakeLearner(store mistakeStore) *MistakeLearner {
	return &MistakeLearner{
		store:    store,
		sessions: make(map[string]*sessionMistakeState),
	}
}

// Observe is called after each batch of tool results in the engine loop.
// It analyzes patterns and saves observations when mistakes are detected.
func (ml *MistakeLearner) Observe(sessionID string, results []*tool.ToolResult, callArgs map[string]string) {
	if len(results) == 0 {
		return
	}

	// Collect observations under the lock, then save them outside.
	type observation struct {
		content string
		tags    string
	}
	var toSave []observation

	ml.mu.Lock()
	state := ml.getOrCreateState(sessionID)

	for _, r := range results {
		if r == nil || r.Result == nil {
			continue
		}

		// Track file edits.
		if isFileEditTool(r.Name) {
			filePath := extractFilePathFromArgs(callArgs[r.CallID])
			if filePath != "" {
				state.fileEdits[filePath]++
				state.recentEdits = append(state.recentEdits, recentEdit{
					file: filePath,
					at:   time.Now(),
				})
				if len(state.recentEdits) > 10 {
					state.recentEdits = state.recentEdits[len(state.recentEdits)-10:]
				}

				count := state.fileEdits[filePath]
				if count >= 3 && !state.savedKeys["rewrite:"+filePath] {
					state.savedKeys["rewrite:"+filePath] = true
					toSave = append(toSave, observation{
						content: fmt.Sprintf("Reescrevi %s %d vezes na mesma sessao — indica abordagem incerta. Devo ler o arquivo completo e planejar antes de editar.", filePath, count),
						tags:    "self-correction,rewrite",
					})
				}
			}
		}

		// Track tool errors.
		if r.Result.Error != "" {
			state.toolErrors[r.Name] = append(state.toolErrors[r.Name], r.Result.Error)

			errors := state.toolErrors[r.Name]
			if len(errors) >= 2 {
				key := "repeat-fail:" + r.Name
				if !state.savedKeys[key] && areSimilarErrors(errors[len(errors)-2], errors[len(errors)-1]) {
					state.savedKeys[key] = true
					toSave = append(toSave, observation{
						content: fmt.Sprintf("Tool '%s' falhou 2+ vezes com erro similar: %s. Devo tentar abordagem diferente em vez de repetir.", r.Name, truncateStr(r.Result.Error, 200)),
						tags:    "self-correction,tool-failure",
					})
				}
			}

			// Edit -> build/test error cycle.
			if isBuildTestTool(r.Name) && len(state.recentEdits) > 0 {
				for i := len(state.recentEdits) - 1; i >= 0; i-- {
					edit := state.recentEdits[i]
					if time.Since(edit.at) < 60*time.Second {
						key := "break:" + edit.file
						if !state.savedKeys[key] {
							state.savedKeys[key] = true
							toSave = append(toSave, observation{
								content: fmt.Sprintf("Quebrei build/teste apos editar %s: %s. Devo verificar o resultado antes de declarar como feito.", edit.file, truncateStr(r.Result.Error, 200)),
								tags:    "self-correction,build-break",
							})
							break
						}
					}
				}
			}
		}

		state.lastActivity = time.Now()
	}
	ml.mu.Unlock()

	// Save observations outside the lock (I/O may be slow).
	for _, obs := range toSave {
		ml.saveObservation(obs.content, obs.tags)
	}

	ml.cleanupStale()
}

func (ml *MistakeLearner) getOrCreateState(sessionID string) *sessionMistakeState {
	s, ok := ml.sessions[sessionID]
	if !ok {
		s = &sessionMistakeState{
			toolErrors:   make(map[string][]string),
			fileEdits:    make(map[string]int),
			savedKeys:    make(map[string]bool),
			lastActivity: time.Now(),
		}
		ml.sessions[sessionID] = s
	}
	return s
}

func (ml *MistakeLearner) saveObservation(content, tags string) {
	existing, _ := ml.store.FindSimilarMemory(content, "observation")
	if existing != nil {
		slog.Debug("mistake learner: similar observation already exists", "existing", existing.ID)
		return
	}

	mem := &session.Memory{
		ID:        fmt.Sprintf("ml_%d", time.Now().UnixNano()),
		Content:   content,
		Type:      "observation",
		Tags:      tags,
		CreatedAt: time.Now().UTC(),
	}
	if err := ml.store.SaveMemory(mem); err != nil {
		slog.Error("mistake learner: failed to save observation", "err", err)
		return
	}
	slog.Info("mistake learner: saved observation", "content", truncateStr(content, 100))
}

func (ml *MistakeLearner) cleanupStale() {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	cutoff := time.Now().Add(-2 * time.Hour)
	for id, s := range ml.sessions {
		if s.lastActivity.Before(cutoff) {
			delete(ml.sessions, id)
		}
	}
}

func isFileEditTool(name string) bool {
	return name == "edit" || name == "write"
}

func isBuildTestTool(name string) bool {
	return name == "shell" || name == "bash"
}

func extractFilePathFromArgs(args string) string {
	if args == "" {
		return ""
	}
	idx := strings.Index(args, `"filePath"`)
	if idx < 0 {
		return ""
	}
	rest := args[idx+len(`"filePath"`):]
	rest = strings.TrimLeft(rest, `: `)
	if len(rest) == 0 || rest[0] != '"' {
		return ""
	}
	rest = rest[1:]
	end := strings.Index(rest, `"`)
	if end < 0 {
		return ""
	}
	return rest[:end]
}

func areSimilarErrors(a, b string) bool {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	n := 80
	if len(a) < n {
		n = len(a)
	}
	if len(b) < n {
		n = len(b)
	}
	if n < 10 {
		return a == b
	}
	return a[:n] == b[:n]
}
