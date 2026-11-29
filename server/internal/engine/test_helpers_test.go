package engine

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// configurableProvider — mock unificado com Complete injetável via DI.
//
// Substitui streamingProvider, errorStreamProvider, isSubAgentTracker,
// countingToolProvider e invalidJSONProvider — cada um é agora uma factory
// function que retorna um configurableProvider com o CompleteFn adequado.
// ---------------------------------------------------------------------------

type configurableProvider struct {
	id         string
	models     []provider.Model
	completeFn func(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error)
}

func (p *configurableProvider) ID() string               { return p.id }
func (p *configurableProvider) Name() string              { return p.id }
func (p *configurableProvider) Models() []provider.Model  { return p.models }

func (p *configurableProvider) Complete(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
	return p.completeFn(ctx, req)
}

// ---------------------------------------------------------------------------
// Factory functions — cada uma configura o CompleteFn para um cenário.
// ---------------------------------------------------------------------------

var defaultModels = []provider.Model{{ID: "m1", Name: "M1"}}

// newTokenStreamProvider emite tokens individuais via EventTextDelta + Usage.
func newTokenStreamProvider(id string, tokens []string) *configurableProvider {
	return &configurableProvider{
		id: id, models: defaultModels,
		completeFn: func(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
			ch := make(chan provider.StreamEvent, len(tokens)+2)
			go func() {
				defer close(ch)
				for _, tok := range tokens {
					ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: tok}
				}
				ch <- provider.StreamEvent{Type: provider.EventUsage, InputTokens: 10, OutputTokens: len(tokens)}
				ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
			}()
			return &provider.CompletionStream{Events: ch}, nil
		},
	}
}

// newErrorStreamProvider emite um EventError no stream.
func newErrorStreamProvider(id string) *configurableProvider {
	return &configurableProvider{
		id: id, models: defaultModels,
		completeFn: func(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
			ch := make(chan provider.StreamEvent, 2)
			go func() {
				defer close(ch)
				ch <- provider.StreamEvent{Type: provider.EventError, Error: fmt.Errorf("stream falhou")}
			}()
			return &provider.CompletionStream{Events: ch}, nil
		},
	}
}

// newRequestCaptor captura a CompletionRequest e retorna texto fixo.
// Acessa a req capturada via capturedReq após chamar RunSubAgent.
type requestCaptor struct {
	*configurableProvider
	CapturedReq *provider.CompletionRequest
}

func newRequestCaptor(id, response string) *requestCaptor {
	rc := &requestCaptor{}
	rc.configurableProvider = &configurableProvider{
		id: id, models: defaultModels,
		completeFn: func(_ context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
			rc.CapturedReq = &req
			ch := make(chan provider.StreamEvent, 3)
			go func() {
				defer close(ch)
				ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: response}
				ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
			}()
			return &provider.CompletionStream{Events: ch}, nil
		},
	}
	return rc
}

// newOneShotToolProvider retorna tool calls na 1ª chamada, texto na 2ª.
// callCount é exposto pra assertions.
type oneShotState struct {
	*configurableProvider
	CallCount int
}

func newOneShotToolProvider(id string, toolCalls []provider.ToolCall, response string) *oneShotState {
	st := &oneShotState{}
	st.configurableProvider = &configurableProvider{
		id: id, models: defaultModels,
		completeFn: func(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
			st.CallCount++
			ch := make(chan provider.StreamEvent, 10)
			go func() {
				defer close(ch)
				if st.CallCount == 1 && len(toolCalls) > 0 {
					for _, tc := range toolCalls {
						ch <- provider.StreamEvent{
							Type:       provider.EventToolCallDone,
							ToolCallID: tc.ID,
							ToolName:   tc.Function.Name,
							ToolArgs:   tc.Function.Arguments,
						}
					}
					ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "tool_calls"}
				} else {
					ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: response}
					ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
				}
			}()
			return &provider.CompletionStream{Events: ch}, nil
		},
	}
	return st
}

// newInvalidJSONProvider retorna tool calls com JSON inválido por N chamadas,
// depois retorna texto.
func newInvalidJSONProvider(id string, invalidRounds int) *oneShotState {
	st := &oneShotState{}
	st.configurableProvider = &configurableProvider{
		id: id, models: defaultModels,
		completeFn: func(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
			st.CallCount++
			ch := make(chan provider.StreamEvent, 5)
			go func() {
				defer close(ch)
				if st.CallCount <= invalidRounds {
					ch <- provider.StreamEvent{
						Type:       provider.EventToolCallDone,
						ToolCallID: fmt.Sprintf("tc-%d", st.CallCount),
						ToolName:   "echo",
						ToolArgs:   `{invalid json`,
					}
					ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "tool_calls"}
				} else {
					ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "recovered"}
					ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
				}
			}()
			return &provider.CompletionStream{Events: ch}, nil
		},
	}
	return st
}

// ---------------------------------------------------------------------------
// setupSubAgentTest — elimina boilerplate de criar parent + registrar SSE.
// ---------------------------------------------------------------------------

type subAgentTestEnv struct {
	Engine *Engine
	Hub    *api.SSEHub
	Store  session.Store
	Dir    string
	SSECh  chan api.SSEEvent
}

// setupSubAgentTest cria engine, parent session, diretório e channel SSE.
// O cleanup é automaticamente registrado via t.Cleanup.
func setupSubAgentTest(t *testing.T, prov provider.Provider, parentID string) *subAgentTestEnv {
	t.Helper()

	eng, hub, store := newTestEngine(t, prov)

	parent := &session.Session{
		ID:        parentID,
		Title:     "Parent",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(parent); err != nil {
		t.Fatalf("CreateSession(%s): %v", parentID, err)
	}

	dir := t.TempDir()
	ch := make(chan api.SSEEvent, 100)
	hub.Register(dir, ch)
	t.Cleanup(func() { hub.Unregister(dir, ch) })

	return &subAgentTestEnv{
		Engine: eng,
		Hub:    hub,
		Store:  store,
		Dir:    dir,
		SSECh:  ch,
	}
}

// drainSSE drena todos os eventos pendentes no channel SSE e retorna.
func (env *subAgentTestEnv) drainSSE() []api.SSEEvent {
	var events []api.SSEEvent
	for {
		select {
		case evt := <-env.SSECh:
			events = append(events, evt)
		default:
			return events
		}
	}
}

// hasSSEEvent verifica se existe um evento com o tipo dado.
func (env *subAgentTestEnv) hasSSEEvent(eventType string) bool {
	for _, evt := range env.drainSSE() {
		if evt.Type == eventType {
			return true
		}
	}
	return false
}
