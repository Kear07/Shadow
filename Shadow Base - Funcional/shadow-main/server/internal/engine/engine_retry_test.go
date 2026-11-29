package engine

import (
	"context"
	"fmt"
	"testing"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// Mocks de providers para testes de retry
// ---------------------------------------------------------------------------

// mockFailingProvider sempre retorna erro de servidor no Complete().
type mockFailingProvider struct {
	id        string
	models    []provider.Model
	callCount int
}

func (p *mockFailingProvider) ID() string               { return p.id }
func (p *mockFailingProvider) Name() string             { return p.id }
func (p *mockFailingProvider) Models() []provider.Model { return p.models }

func (p *mockFailingProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	return nil, &provider.ProviderError{
		Provider:   p.id,
		StatusCode: 500,
		Category:   provider.ErrCategoryServerError,
		Retryable:  true,
		Message:    "Internal Server Error",
	}
}

// mockRecoveringProvider falha N vezes e depois retorna sucesso.
type mockRecoveringProvider struct {
	id        string
	models    []provider.Model
	failCount int
	response  string
	callCount int
}

func (p *mockRecoveringProvider) ID() string               { return p.id }
func (p *mockRecoveringProvider) Name() string             { return p.id }
func (p *mockRecoveringProvider) Models() []provider.Model { return p.models }

func (p *mockRecoveringProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	if p.callCount <= p.failCount {
		return nil, &provider.ProviderError{
			Provider:   p.id,
			StatusCode: 500,
			Category:   provider.ErrCategoryServerError,
			Retryable:  true,
			Message:    "Internal Server Error",
		}
	}
	ch := make(chan provider.StreamEvent, 5)
	go func() {
		defer close(ch)
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()
	return &provider.CompletionStream{Events: ch}, nil
}

// mockNonRetryableProvider falha com erro de autenticação (não retentável).
type mockNonRetryableProvider struct {
	id     string
	models []provider.Model
}

func (p *mockNonRetryableProvider) ID() string               { return p.id }
func (p *mockNonRetryableProvider) Name() string             { return p.id }
func (p *mockNonRetryableProvider) Models() []provider.Model { return p.models }

func (p *mockNonRetryableProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	return nil, &provider.ProviderError{
		Provider:   p.id,
		StatusCode: 401,
		Category:   provider.ErrCategoryAuth,
		Retryable:  false,
		Message:    "Unauthorized",
	}
}

// getEventProps faz cast seguro de SSEEvent.Properties para map[string]any.
func getEventProps(e api.SSEEvent) map[string]any {
	if m, ok := e.Properties.(map[string]any); ok {
		return m
	}
	return nil
}

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

func TestEngineRetryOnServerError(t *testing.T) {
	prov := &mockFailingProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "retry-test-1", Title: "Test retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-retry-1"
	eventsCh := startSSECollector(hub, dir, "retry-test-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "retry-test-1", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Conta eventos session.retrying
	retryingCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryingCount++
			props := getEventProps(e)
			if props == nil {
				t.Error("session.retrying: properties is nil")
				continue
			}
			// Verifica se attempt está incrementando
			attempt, _ := props["attempt"].(int)
			maxAttempts, _ := props["maxAttempts"].(int)
			t.Logf("  retry: attempt=%d maxAttempts=%d reason=%v", attempt, maxAttempts, props["reason"])
			if maxAttempts != 4 {
				t.Errorf("expected maxAttempts=4, got %d", maxAttempts)
			}
		}
	}

	if retryingCount != 4 {
		t.Errorf("expected 4 session.retrying events, got %d", retryingCount)
		for _, e := range events {
			t.Logf("  event: type=%s", e.Type)
		}
	}

	// Deve terminar com session.error (retries esgotados)
	lastTerminal := ""
	for _, e := range events {
		if e.Type == testEventError || e.Type == testEventIdle {
			lastTerminal = e.Type
		}
	}
	if lastTerminal != testEventError {
		t.Errorf("expected terminal event to be session.error, got %q", lastTerminal)
	}

	// Provider deve ter sido chamado 5 vezes (1 original + 4 retries)
	if prov.callCount != 5 {
		t.Errorf("expected provider called 5 times, got %d", prov.callCount)
	}
}

func TestEngineRetryRecovery(t *testing.T) {
	prov := &mockRecoveringProvider{
		id:        testProviderID,
		models:    []provider.Model{{ID: testModelID, Name: "Test"}},
		failCount: 2,
		response:  "Success after retries!",
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "retry-test-2", Title: "Test recovery"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-retry-2"
	eventsCh := startSSECollector(hub, dir, "retry-test-2")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "retry-test-2", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Deve ter 2 eventos session.retrying
	retryingCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryingCount++
		}
	}
	if retryingCount != 2 {
		t.Errorf("expected 2 session.retrying events, got %d", retryingCount)
		for _, e := range events {
			t.Logf("  event: type=%s", e.Type)
		}
	}

	// NÃO deve ter session.error
	for _, e := range events {
		if e.Type == testEventError {
			t.Error("should NOT have session.error when recovery succeeds")
			break
		}
	}

	// Deve ter session.idle
	hasIdle := false
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle after successful recovery")
	}
}

func TestEngineNoRetryOnAuthError(t *testing.T) {
	prov := &mockNonRetryableProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "retry-test-3", Title: "Test no retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-retry-3"
	eventsCh := startSSECollector(hub, dir, "retry-test-3")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "retry-test-3", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// NÃO deve ter eventos session.retrying
	for _, e := range events {
		if e.Type == testEventRetrying {
			t.Error("should NOT have session.retrying for auth errors")
			break
		}
	}

	// Deve ter session.error com categoria auth
	hasAuthError := false
	for _, e := range events {
		if e.Type == testEventError {
			props := getEventProps(e)
			if props != nil {
				if cat, ok := props["errorCategory"].(string); ok && cat == "auth" {
					hasAuthError = true
				}
			}
		}
	}
	if !hasAuthError {
		t.Error("expected session.error with auth category")
	}
}

// ---------------------------------------------------------------------------
// Mocks de erro em stream — simulam falhas no meio do streaming (providers Copilot)
// ---------------------------------------------------------------------------

// mockStreamErrorProvider inicia o streaming normalmente e depois emite um
// EventError no meio (simula connection reset, EOF, etc. durante o streaming).
type mockStreamErrorProvider struct {
	id        string
	models    []provider.Model
	streamErr error // erro a emitir no meio do stream
	failCount int   // quantas vezes falhar antes de ter sucesso
	callCount int
}

func (p *mockStreamErrorProvider) ID() string               { return p.id }
func (p *mockStreamErrorProvider) Name() string             { return p.id }
func (p *mockStreamErrorProvider) Models() []provider.Model { return p.models }

func (p *mockStreamErrorProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	ch := make(chan provider.StreamEvent, 10)
	go func() {
		defer close(ch)
		if p.callCount <= p.failCount {
			// Emite um text delta primeiro (simula conteúdo parcial), depois erro.
			ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "Partial "}
			ch <- provider.StreamEvent{Type: provider.EventError, Error: p.streamErr}
			return
		}
		// Caminho de sucesso
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "Success after stream recovery!"}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()
	return &provider.CompletionStream{Events: ch}, nil
}

// mockCopilotFmtErrorProvider simula providers Copilot que retornam
// fmt.Errorf puro (não *ProviderError) no Complete — como
// copilot_openai.go faz para erros de status HTTP.
type mockCopilotFmtErrorProvider struct {
	id        string
	models    []provider.Model
	errString string // string de erro raw, tipo "copilot: API returned status 500: ..."
	failCount int
	callCount int
	response  string
}

func (p *mockCopilotFmtErrorProvider) ID() string               { return p.id }
func (p *mockCopilotFmtErrorProvider) Name() string             { return p.id }
func (p *mockCopilotFmtErrorProvider) Models() []provider.Model { return p.models }

func (p *mockCopilotFmtErrorProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	if p.callCount <= p.failCount {
		// Retorna fmt.Errorf puro — exatamente como copilot_openai.go faz.
		return nil, fmt.Errorf("%s", p.errString)
	}
	ch := make(chan provider.StreamEvent, 5)
	go func() {
		defer close(ch)
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()
	return &provider.CompletionStream{Events: ch}, nil
}

// mockRateLimitProvider retorna um ProviderError com categoria rate_limit.
type mockRateLimitProvider struct {
	id        string
	models    []provider.Model
	failCount int
	callCount int
	response  string
}

func (p *mockRateLimitProvider) ID() string               { return p.id }
func (p *mockRateLimitProvider) Name() string             { return p.id }
func (p *mockRateLimitProvider) Models() []provider.Model { return p.models }

func (p *mockRateLimitProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	if p.callCount <= p.failCount {
		return nil, &provider.ProviderError{
			Provider:   p.id,
			StatusCode: 429,
			Category:   provider.ErrCategoryRateLimit,
			Retryable:  true,
			Message:    "Too Many Requests",
		}
	}
	ch := make(chan provider.StreamEvent, 5)
	go func() {
		defer close(ch)
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()
	return &provider.CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// Novos testes de retry
// ---------------------------------------------------------------------------

// TestEngineRetryOnStreamError verifica que erros no meio do stream (como
// EOF inesperado, connection reset) disparam retries no nível do engine.
func TestEngineRetryOnStreamError(t *testing.T) {
	prov := &mockStreamErrorProvider{
		id:        testProviderID,
		models:    []provider.Model{{ID: testModelID, Name: "Test"}},
		streamErr: fmt.Errorf("copilot-anthropic stream error: unexpected EOF"),
		failCount: 2,
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "stream-retry-1", Title: "Test stream retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-stream-retry-1"
	eventsCh := startSSECollector(hub, dir, "stream-retry-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "stream-retry-1", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Deve ter 2 eventos session.retrying
	retryingCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryingCount++
		}
	}
	if retryingCount != 2 {
		t.Errorf("expected 2 session.retrying events for stream errors, got %d", retryingCount)
		for _, e := range events {
			t.Logf("  event: type=%s", e.Type)
		}
	}

	// Deve recuperar (session.idle, NÃO session.error)
	hasIdle := false
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle after stream error recovery")
	}

	// Provider deve ser chamado 3 vezes (2 falhas + 1 sucesso)
	if prov.callCount != 3 {
		t.Errorf("expected provider called 3 times, got %d", prov.callCount)
	}
}

// TestEngineRetryOnCopilotFmtError verifica que erros fmt.Errorf puros
// dos providers Copilot (sem *ProviderError) são corretamente classificados
// e retentados via classificação fallback por string.
func TestEngineRetryOnCopilotFmtError(t *testing.T) {
	prov := &mockCopilotFmtErrorProvider{
		id:        testProviderID,
		models:    []provider.Model{{ID: testModelID, Name: "Test"}},
		errString: `copilot: API returned status 500: {"error":{"message":"Internal Server Error","type":"server_error"}}`,
		failCount: 2,
		response:  "Recovered from copilot 500!",
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "copilot-retry-1", Title: "Test copilot fmt.Errorf retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-copilot-retry-1"
	eventsCh := startSSECollector(hub, dir, "copilot-retry-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "copilot-retry-1", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Deve ter 2 retries e depois recuperação
	retryingCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryingCount++
		}
	}
	if retryingCount != 2 {
		t.Errorf("expected 2 session.retrying events for copilot fmt.Errorf, got %d", retryingCount)
	}

	hasIdle := false
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle after copilot fmt.Errorf recovery")
	}
}

// TestEngineRetryOnRateLimit verifica que erros de rate_limit (429,
// overloaded) agora são retentados no nível do engine com backoff.
func TestEngineRetryOnRateLimit(t *testing.T) {
	prov := &mockRateLimitProvider{
		id:        testProviderID,
		models:    []provider.Model{{ID: testModelID, Name: "Test"}},
		failCount: 2,
		response:  "Recovered from rate limit!",
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "ratelimit-retry-1", Title: "Test rate limit retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-ratelimit-retry-1"
	eventsCh := startSSECollector(hub, dir, "ratelimit-retry-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "ratelimit-retry-1", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Deve ter 2 retries (rate_limit agora é retentável)
	retryingCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryingCount++
		}
	}
	if retryingCount != 2 {
		t.Errorf("expected 2 session.retrying events for rate_limit, got %d", retryingCount)
		for _, e := range events {
			t.Logf("  event: type=%s", e.Type)
		}
	}

	// Deve recuperar
	hasIdle := false
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle after rate limit recovery")
	}
}

// TestEngineNoRetryOnContextLength verifica que erros de context_length
// (que disparam auto-compactação, não retry) NÃO são retentados.
func TestEngineNoRetryOnContextLength(t *testing.T) {
	prov := &mockCopilotFmtErrorProvider{
		id:        testProviderID,
		models:    []provider.Model{{ID: testModelID, Name: "Test"}},
		errString: `copilot: API returned status 400: {"error":{"message":"prompt token count of 200000 exceeds the limit of 128000","code":"model_max_prompt_tokens_exceeded"}}`,
		failCount: 99, // sempre falha
		response:  "should never get here",
	}

	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "ctx-length-1", Title: "Test context length no retry"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-ctx-length-1"
	eventsCh := startSSECollector(hub, dir, "ctx-length-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	if err := eng.Prompt(context.Background(), "ctx-length-1", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// NÃO deve ter eventos session.retrying
	for _, e := range events {
		if e.Type == testEventRetrying {
			t.Error("should NOT have session.retrying for context_length errors")
			break
		}
	}
}
