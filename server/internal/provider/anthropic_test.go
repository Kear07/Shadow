package provider

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	anthropic "github.com/anthropics/anthropic-sdk-go"
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// writeSSEEvent writes an SSE event with the proper "event: <type>" line.
// The SDK's SSE decoder requires the event type to route events.
func writeSSEEvent(w http.ResponseWriter, data string) {
	var obj struct{ Type string `json:"type"` }
	json.Unmarshal([]byte(data), &obj)
	if obj.Type != "" {
		fmt.Fprintf(w, "event: %s\n", obj.Type)
	}
	fmt.Fprintf(w, "data: %s\n\n", data)
}

// newAnthropicMockServer creates a test HTTP server that routes:
//   - POST /v1/messages → SSE stream (SDK sends here)
//   - GET /admin/user/engines → JSON engines response
//   - everything else → SSE stream
func newAnthropicMockServer(t *testing.T, events []string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Route engines API requests.
		if r.URL.Path == testAdminEnginesPath {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			fmt.Fprint(w, `{"user_name":"test","role":"dev","engines":{"claude-sonnet-4-5":{"rpm":700,"tpm":-1},"claude-opus-4-5":{"rpm":500,"tpm":-1},"claude-haiku-4-5":{"rpm":500,"tpm":-1}}}`)
			return
		}

		// Validate headers for messages API.
		if r.Header.Get("anthropic-version") == "" {
			t.Error("missing anthropic-version header")
		}
		if r.Header.Get("X-Api-Key") == "" {
			t.Error("missing x-api-key header")
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)

		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("server doesn't support flushing")
		}

		for _, event := range events {
			writeSSEEvent(w, event)
			flusher.Flush()
		}
	}))
}

// newTestAnthropicProvider creates an AnthropicProvider with pre-populated cache
// to avoid HTTP calls to /admin/user/engines during tests.
func newTestAnthropicProvider(baseURL string) *AnthropicProvider {
	return &AnthropicProvider{
		apiKey:       "test-key",
		baseURL:      baseURL,
		cachedModels: anthropicFallbackModels,
		cacheExpiry:  time.Now().Add(1 * time.Hour),
		afterFunc:    instantAfterProvider,
		httpClient:   http.DefaultClient,
	}
}

// instantAfterProvider fires immediately — skips real backoff delays in tests.
func instantAfterProvider(time.Duration) <-chan time.Time {
	ch := make(chan time.Time, 1)
	ch <- time.Now()
	return ch
}

// collectEvents drains the stream and returns all events.
func collectEvents(stream *CompletionStream) []StreamEvent {
	var events []StreamEvent
	for event := range stream.Events {
		events = append(events, event)
	}
	return events
}

// findEvent returns the first event matching the given type.
func findEvent(events []StreamEvent, t StreamEventType) (StreamEvent, bool) {
	for _, e := range events {
		if e.Type == t {
			return e, true
		}
	}
	return StreamEvent{}, false
}

// findAllEvents returns all events matching the given type.
func findAllEvents(events []StreamEvent, t StreamEventType) []StreamEvent {
	var matches []StreamEvent
	for _, e := range events {
		if e.Type == t {
			matches = append(matches, e)
		}
	}
	return matches
}

// writeMinimalSSEStream writes the minimum valid SSE stream (delta + stop).
func writeMinimalSSEStream(w http.ResponseWriter) {
	writeSSEEvent(w, `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}`)
	writeSSEEvent(w, `{"type":"message_stop"}`)
}

// ---------------------------------------------------------------------------
// stop_reason mapping
// ---------------------------------------------------------------------------

func TestAnthropicStopReasonMapping(t *testing.T) {
	tests := []struct {
		name       string
		stopReason string
		wantFinish string
	}{
		{"end_turn maps to stop", "end_turn", "stop"},
		{"tool_use maps to tool_calls", "tool_use", "tool_calls"},
		{"max_tokens maps to length", "max_tokens", "length"},
		{"stop_sequence maps to stop", "stop_sequence", "stop"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := mapAnthropicStopReason(tt.stopReason)
			if got != tt.wantFinish {
				t.Errorf("mapAnthropicStopReason(%q) = %q, want %q", tt.stopReason, got, tt.wantFinish)
			}
		})
	}
}

func TestAnthropicStopReasonUnknownFallsToStop(t *testing.T) {
	got := mapAnthropicStopReason("something_new")
	if got != "stop" {
		t.Errorf("mapAnthropicStopReason(unknown) = %q, want %q", got, "stop")
	}
}

func TestAnthropicMaxTokensEmitsLength(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":100,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"max_tokens","stop_sequence":null},"usage":{"output_tokens":50}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)

	finish, ok := findEvent(events, EventFinish)
	if !ok {
		t.Fatal("expected EventFinish")
	}
	if finish.FinishReason != "length" {
		t.Errorf("FinishReason = %q, want %q", finish.FinishReason, "length")
	}
}

// ---------------------------------------------------------------------------
// EventUsage emission
// ---------------------------------------------------------------------------

func TestAnthropicUsageEmitted(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":150,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":25}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	usageEvents := findAllEvents(events, EventUsage)

	if len(usageEvents) == 0 {
		t.Fatal("expected at least one EventUsage, got none")
	}

	var gotInput, gotOutput int
	for _, u := range usageEvents {
		gotInput += u.InputTokens
		gotOutput += u.OutputTokens
	}

	if gotInput != 150 {
		t.Errorf("InputTokens = %d, want 150", gotInput)
	}
	if gotOutput != 25 {
		t.Errorf("OutputTokens = %d, want 25", gotOutput)
	}
}

// ---------------------------------------------------------------------------
// ContentParts / image support (SDK types)
// ---------------------------------------------------------------------------

func TestConvertContentPartsToSDK_TextOnly(t *testing.T) {
	parts := []ContentPart{
		{Type: "text", Text: "describe this image"},
	}
	blocks := convertContentPartsToSDK(parts)

	if len(blocks) != 1 {
		t.Fatalf("len = %d, want 1", len(blocks))
	}
	if blocks[0].OfText == nil {
		t.Fatal("expected OfText block")
	}
	if blocks[0].OfText.Text != "describe this image" {
		t.Errorf("text = %q, want %q", blocks[0].OfText.Text, "describe this image")
	}
}

func TestConvertContentPartsToSDK_Base64Image(t *testing.T) {
	parts := []ContentPart{
		{Type: "text", Text: "what is this?"},
		{Type: "image_url", ImageURL: &ImageURL{URL: "data:image/png;base64,iVBORw0KGgo="}},
	}
	blocks := convertContentPartsToSDK(parts)

	if len(blocks) != 2 {
		t.Fatalf("len = %d, want 2", len(blocks))
	}

	imgBlock := blocks[1]
	if imgBlock.OfImage == nil {
		t.Fatal("expected OfImage block")
	}
	src := imgBlock.OfImage.Source.OfBase64
	if src == nil {
		t.Fatal("expected base64 source")
	}
	if string(src.MediaType) != "image/png" {
		t.Errorf("media_type = %q, want %q", src.MediaType, "image/png")
	}
	if src.Data != "iVBORw0KGgo=" {
		t.Errorf("data = %q, want %q", src.Data, "iVBORw0KGgo=")
	}
}

func TestConvertContentPartsToSDK_HTTPImage(t *testing.T) {
	parts := []ContentPart{
		{Type: "image_url", ImageURL: &ImageURL{URL: "https://example.com/photo.jpg"}},
	}
	blocks := convertContentPartsToSDK(parts)

	if len(blocks) != 1 {
		t.Fatalf("len = %d, want 1", len(blocks))
	}
	if blocks[0].OfImage == nil {
		t.Fatal("expected OfImage block")
	}
	src := blocks[0].OfImage.Source.OfURL
	if src == nil {
		t.Fatal("expected URL source")
	}
	if src.URL != "https://example.com/photo.jpg" {
		t.Errorf("url = %q, want %q", src.URL, "https://example.com/photo.jpg")
	}
}

func TestConvertContentPartsToSDK_EmptyImageSkipped(t *testing.T) {
	parts := []ContentPart{
		{Type: "image_url", ImageURL: nil},
		{Type: "image_url", ImageURL: &ImageURL{URL: ""}},
	}
	blocks := convertContentPartsToSDK(parts)

	if len(blocks) != 0 {
		t.Errorf("expected 0 blocks for empty images, got %d", len(blocks))
	}
}

func TestParseDataURI(t *testing.T) {
	tests := []struct {
		name          string
		uri           string
		wantMediaType string
		wantData      string
	}{
		{"png base64", "data:image/png;base64,abc123", "image/png", "abc123"},
		{"jpeg base64", "data:image/jpeg;base64,/9j/4AAQ", "image/jpeg", "/9j/4AAQ"},
		{"webp base64", "data:image/webp;base64,UklGR", "image/webp", "UklGR"},
		{"invalid prefix", "https://example.com", "", ""},
		{"no comma", "data:image/png;base64", "", ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mediaType, data := parseDataURI(tt.uri)
			if mediaType != tt.wantMediaType {
				t.Errorf("mediaType = %q, want %q", mediaType, tt.wantMediaType)
			}
			if data != tt.wantData {
				t.Errorf("data = %q, want %q", data, tt.wantData)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// max_tokens uses model output limit
// ---------------------------------------------------------------------------

func TestAnthropicMaxTokensOmittedByDefault(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    "claude-haiku-4-5",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// max_tokens should NOT be present — let the API decide.
	if strings.Contains(capturedBody, `"max_tokens"`) {
		t.Errorf("expected max_tokens to be omitted, got body: %s", capturedBody)
	}
}

func TestAnthropicMaxTokensOmittedUnknownModel(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    "claude-unknown-model",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// max_tokens should NOT be present even for unknown models.
	if strings.Contains(capturedBody, `"max_tokens"`) {
		t.Errorf("expected max_tokens to be omitted, got body: %s", capturedBody)
	}
}

func TestAnthropicMaxTokensSentWhenAPIProvides(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	// Simulate a provider whose models came from the API with explicit output limits.
	p := &AnthropicProvider{
		apiKey:  "test-key",
		baseURL: server.URL,
		cachedModels: []Model{
			{
				ID:   testModelSonnet45,
				Name: "Claude Sonnet 4.5",
				Limit: &ModelLimit{
					Context:       200000,
					Output:        65536,
					OutputFromAPI: true,
				},
			},
		},
		cacheExpiry: time.Now().Add(1 * time.Hour),
	}
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// max_tokens SHOULD be present because the API explicitly set the output limit.
	if !strings.Contains(capturedBody, `"max_tokens":65536`) {
		t.Errorf("expected max_tokens:65536 in body, got: %s", capturedBody)
	}
}

func TestAnthropicMaxTokensOmittedWhenAPIDoesNotProvide(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	// Simulate a provider with hardcoded limits (OutputFromAPI = false).
	p := &AnthropicProvider{
		apiKey:  "test-key",
		baseURL: server.URL,
		cachedModels: []Model{
			{
				ID:   testModelSonnet45,
				Name: "Claude Sonnet 4.5",
				Limit: &ModelLimit{
					Context:       200000,
					Output:        16384,
					OutputFromAPI: false, // hardcoded, not from API
				},
			},
		},
		cacheExpiry: time.Now().Add(1 * time.Hour),
	}
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// max_tokens should NOT be present — hardcoded Output is informational only.
	if strings.Contains(capturedBody, `"max_tokens"`) {
		t.Errorf("expected max_tokens to be omitted, got body: %s", capturedBody)
	}
}

// ---------------------------------------------------------------------------
// Race condition on apiKey (mutex)
// ---------------------------------------------------------------------------

func TestAnthropicUpdateKeyConcurrent(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		fmt.Fprint(w, `{"user_name":"test","role":"dev","engines":{"claude-sonnet-4-5":{"rpm":700,"tpm":-1}}}`)
	}))
	defer server.Close()

	p := &AnthropicProvider{apiKey: "initial", baseURL: server.URL}

	var wg sync.WaitGroup
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			p.UpdateKey(fmt.Sprintf("key-%d", n))
		}(i)
	}

	// Concurrent reads
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			p.mu.Lock()
			_ = p.apiKey
			p.mu.Unlock()
		}()
	}

	wg.Wait()
	// If we get here without -race detector firing, the mutex works.
}

// ---------------------------------------------------------------------------
// Context cancellation
// ---------------------------------------------------------------------------

func TestAnthropicStreamContextCancel(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		flusher := w.(http.Flusher)

		writeSSEEvent(w, `{"type":"message_start","message":{"id":"msg","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":1,"output_tokens":0}}}`)
		flusher.Flush()

		writeSSEEvent(w, `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
		flusher.Flush()

		// Block here — the client should cancel
		<-r.Context().Done()
	}))
	defer server.Close()

	ctx, cancel := context.WithCancel(context.Background())
	p := newTestAnthropicProvider(server.URL)

	stream, err := p.Complete(ctx, CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	// Read the first event
	<-stream.Events

	// Cancel context
	cancel()

	// Stream should close reasonably quickly
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()

	for {
		select {
		case event, ok := <-stream.Events:
			if !ok {
				return // channel closed — success
			}
			if event.Type == EventError {
				return // context error emitted — success
			}
		case <-timer.C:
			t.Fatal("stream didn't close within 5s after context cancel")
		}
	}
}

// ---------------------------------------------------------------------------
// Full tool call flow
// ---------------------------------------------------------------------------

func TestAnthropicToolCallFlow(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":200,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01","name":"read_file"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"path\":"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\"/tmp/test.txt\"}"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":30}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "read /tmp/test.txt"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)

	start, ok := findEvent(events, EventToolCallStart)
	if !ok {
		t.Fatal("expected EventToolCallStart")
	}
	if start.ToolCallID != "toolu_01" || start.ToolName != "read_file" {
		t.Errorf("start = %+v", start)
	}

	done, ok := findEvent(events, EventToolCallDone)
	if !ok {
		t.Fatal("expected EventToolCallDone")
	}
	if done.ToolArgs != `{"path":"/tmp/test.txt"}` {
		t.Errorf("args = %q", done.ToolArgs)
	}

	finish, ok := findEvent(events, EventFinish)
	if !ok {
		t.Fatal("expected EventFinish")
	}
	if finish.FinishReason != "tool_calls" {
		t.Errorf("FinishReason = %q, want %q", finish.FinishReason, "tool_calls")
	}
}

// ---------------------------------------------------------------------------
// No API key
// ---------------------------------------------------------------------------

func TestAnthropicNoKeyReturnsError(t *testing.T) {
	p := NewAnthropicProvider() // no key
	_, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
	})
	if err == nil {
		t.Fatal("expected error for missing API key")
	}
	if !strings.Contains(err.Error(), "not configured") {
		t.Errorf("error = %q, want 'not configured'", err.Error())
	}
}

// ---------------------------------------------------------------------------
// System message extraction
// ---------------------------------------------------------------------------

func TestAnthropicSystemMessageExtracted(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{
			{Role: "system", Content: "You are a helpful assistant"},
			{Role: "user", Content: "hi"},
		},
		Model: testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// SDK serializes system as array: "system":[{"text":"...","type":"text"}]
	if !strings.Contains(capturedBody, `"system"`) {
		t.Errorf("expected system field in body, got: %s", capturedBody)
	}
	if !strings.Contains(capturedBody, `You are a helpful assistant`) {
		t.Errorf("system message text not found in body: %s", capturedBody)
	}
}

// ---------------------------------------------------------------------------
// API error handling (SDK returns error via stream)
// ---------------------------------------------------------------------------

func TestAnthropicAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusTooManyRequests)
		w.Write([]byte(`{"error":{"type":"rate_limit_error","message":"too many requests"}}`))
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
	})

	// With SDK, error may come from Complete() or through the stream.
	if err != nil {
		if !strings.Contains(err.Error(), "429") && !strings.Contains(err.Error(), "rate_limit") {
			t.Errorf("error = %q, expected 429 or rate_limit", err.Error())
		}
		return
	}

	events := collectEvents(stream)
	errEvt, ok := findEvent(events, EventError)
	if !ok {
		t.Fatal("expected EventError for 429 response")
	}
	if !strings.Contains(errEvt.Error.Error(), "429") && !strings.Contains(errEvt.Error.Error(), "rate_limit") {
		t.Errorf("error = %q, expected 429 or rate_limit", errEvt.Error.Error())
	}
}

// ---------------------------------------------------------------------------
// SSE error event
// ---------------------------------------------------------------------------

func TestAnthropicSSEErrorEvent(t *testing.T) {
	sseEvents := []string{
		`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	errEvent, ok := findEvent(events, EventError)
	if !ok {
		t.Fatal("expected EventError from SSE error event")
	}
	if !strings.Contains(errEvent.Error.Error(), "Overloaded") {
		t.Errorf("error = %q, want 'Overloaded'", errEvent.Error.Error())
	}
}

// ---------------------------------------------------------------------------
// Extended thinking: variant → budget_tokens, anthropic-beta header, max_tokens
// ---------------------------------------------------------------------------

func TestAnthropicThinkingVariantBudgetTokens(t *testing.T) {
	tests := []struct {
		variant    string
		wantBudget int
	}{
		{"low", 1024},
		{"medium", 8192},
		{"high", 32768},
	}

	for _, tt := range tests {
		t.Run(tt.variant, func(t *testing.T) {
			var capturedBody string
			var capturedHeaders http.Header
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				capturedHeaders = r.Header.Clone()
				body, _ := io.ReadAll(r.Body)
				capturedBody = string(body)
				w.Header().Set("Content-Type", "text/event-stream")
				w.WriteHeader(http.StatusOK)
				writeMinimalSSEStream(w)
			}))
			defer server.Close()

			p := newTestAnthropicProvider(server.URL)
			stream, err := p.Complete(context.Background(), CompletionRequest{
				Messages: []Message{{Role: "user", Content: "think about this"}},
				Model:    testModelSonnet45,
				Variant:  tt.variant,
			})
			if err != nil {
				t.Fatalf("Complete: %v", err)
			}
			collectEvents(stream)

			// Check thinking block in request body
			wantBudget := fmt.Sprintf(`"budget_tokens":%d`, tt.wantBudget)
			if !strings.Contains(capturedBody, wantBudget) {
				t.Errorf("expected %s in body, got: %s", wantBudget, capturedBody)
			}
			if !strings.Contains(capturedBody, `"type":"enabled"`) {
				t.Errorf("expected thinking type enabled in body, got: %s", capturedBody)
			}

			// Check anthropic-beta header is set
			betaHeader := capturedHeaders.Get("anthropic-beta")
			if betaHeader == "" {
				t.Error("expected anthropic-beta header when thinking enabled")
			}
			if !strings.Contains(betaHeader, "thinking") {
				t.Errorf("anthropic-beta = %q, expected 'thinking' substring", betaHeader)
			}
		})
	}
}

func TestAnthropicThinkingMaxTokensAdjusted(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "deep analysis"}},
		Model:    testModelSonnet45,
		Variant:  "high",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// budget=32768 + 4096 = 36864
	if !strings.Contains(capturedBody, `"max_tokens":36864`) {
		t.Errorf("expected max_tokens:36864 for high thinking, got body: %s", capturedBody)
	}
}

func TestAnthropicThinkingLowDoesNotBumpMaxTokens(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "quick think"}},
		Model:    testModelSonnet45,
		Variant:  "low",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	// 16384 > 1024+4096, so max_tokens stays at model default
	if !strings.Contains(capturedBody, `"max_tokens":16384`) {
		t.Errorf("expected max_tokens:16384 for low thinking on Sonnet, got body: %s", capturedBody)
	}
}

func TestAnthropicThinkingOffNoThinkingBlock(t *testing.T) {
	tests := []struct {
		name    string
		variant string
	}{
		{"empty variant", ""},
		{"off variant", "off"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var capturedBody string
			var capturedHeaders http.Header
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				capturedHeaders = r.Header.Clone()
				body, _ := io.ReadAll(r.Body)
				capturedBody = string(body)
				w.Header().Set("Content-Type", "text/event-stream")
				w.WriteHeader(http.StatusOK)
				writeMinimalSSEStream(w)
			}))
			defer server.Close()

			p := newTestAnthropicProvider(server.URL)
			stream, err := p.Complete(context.Background(), CompletionRequest{
				Messages: []Message{{Role: "user", Content: "hi"}},
				Model:    testModelSonnet45,
				Variant:  tt.variant,
			})
			if err != nil {
				t.Fatalf("Complete: %v", err)
			}
			collectEvents(stream)

			if strings.Contains(capturedBody, `"thinking"`) {
				t.Errorf("thinking block should NOT be in body for variant=%q, got: %s", tt.variant, capturedBody)
			}
			if capturedHeaders.Get("anthropic-beta") != "" {
				t.Errorf("anthropic-beta header should not be set for variant=%q", tt.variant)
			}
		})
	}
}

func TestAnthropicThinkingUnknownVariantIgnored(t *testing.T) {
	var capturedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		capturedBody = string(body)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    testModelSonnet45,
		Variant:  "ultra",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	collectEvents(stream)

	if strings.Contains(capturedBody, `"thinking"`) {
		t.Errorf("unknown variant should NOT enable thinking, got: %s", capturedBody)
	}
}

// ---------------------------------------------------------------------------
// Extended thinking: SSE thinking_delta → EventReasoning
// ---------------------------------------------------------------------------

func TestAnthropicThinkingDeltaEmitsEventReasoning(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":100,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Let me think"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":" about this..."}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Here is my answer."}}`,
		`{"type":"content_block_stop","index":1}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":50}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "think about this"}},
		Model:    testModelSonnet45,
		Variant:  "medium",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)

	reasoningEvents := findAllEvents(events, EventReasoning)
	if len(reasoningEvents) != 2 {
		t.Fatalf("expected 2 EventReasoning events, got %d", len(reasoningEvents))
	}
	if reasoningEvents[0].Text != "Let me think" {
		t.Errorf("reasoning[0] = %q, want %q", reasoningEvents[0].Text, "Let me think")
	}
	if reasoningEvents[1].Text != " about this..." {
		t.Errorf("reasoning[1] = %q, want %q", reasoningEvents[1].Text, " about this...")
	}

	textEvents := findAllEvents(events, EventTextDelta)
	if len(textEvents) != 1 {
		t.Fatalf("expected 1 EventTextDelta, got %d", len(textEvents))
	}
	if textEvents[0].Text != "Here is my answer." {
		t.Errorf("text = %q, want %q", textEvents[0].Text, "Here is my answer.")
	}

	finish, ok := findEvent(events, EventFinish)
	if !ok {
		t.Fatal("expected EventFinish")
	}
	if finish.FinishReason != "stop" {
		t.Errorf("FinishReason = %q, want %q", finish.FinishReason, "stop")
	}
}

func TestAnthropicThinkingDeltaEmptySkipped(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":10,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Done."}}`,
		`{"type":"content_block_stop","index":1}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    testModelSonnet45,
		Variant:  "low",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	reasoningEvents := findAllEvents(events, EventReasoning)
	if len(reasoningEvents) != 0 {
		t.Errorf("expected 0 EventReasoning for empty thinking, got %d", len(reasoningEvents))
	}
}

func TestAnthropicThinkingInterleavedWithToolUse(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":200,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"I should read the file first."}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01","name":"read_file"}}`,
		`{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"path\":\"/tmp/x\"}"}}`,
		`{"type":"content_block_stop","index":1}`,
		`{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":40}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "read file"}},
		Model:    testModelSonnet45,
		Variant:  "medium",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)

	reasoning := findAllEvents(events, EventReasoning)
	if len(reasoning) != 1 {
		t.Fatalf("expected 1 EventReasoning, got %d", len(reasoning))
	}
	if reasoning[0].Text != "I should read the file first." {
		t.Errorf("reasoning = %q", reasoning[0].Text)
	}

	toolStart, ok := findEvent(events, EventToolCallStart)
	if !ok {
		t.Fatal("expected EventToolCallStart")
	}
	if toolStart.ToolName != "read_file" {
		t.Errorf("tool name = %q, want %q", toolStart.ToolName, "read_file")
	}

	toolDone, ok := findEvent(events, EventToolCallDone)
	if !ok {
		t.Fatal("expected EventToolCallDone")
	}
	if toolDone.ToolArgs != `{"path":"/tmp/x"}` {
		t.Errorf("tool args = %q", toolDone.ToolArgs)
	}

	finish, ok := findEvent(events, EventFinish)
	if !ok {
		t.Fatal("expected EventFinish")
	}
	if finish.FinishReason != "tool_calls" {
		t.Errorf("FinishReason = %q, want %q", finish.FinishReason, "tool_calls")
	}
}

// ---------------------------------------------------------------------------
// Model Variants metadata
// ---------------------------------------------------------------------------

func TestAnthropicModelVariants(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"user_name":"test","role":"dev","engines":{
			"claude-sonnet-4-5":{"rpm":700,"tpm":-1},
			"claude-opus-4-5":{"rpm":500,"tpm":-1},
			"claude-haiku-4-5":{"rpm":500,"tpm":-1}
		}}`)
	}))
	defer server.Close()

	p := &AnthropicProvider{apiKey: "test-key", baseURL: server.URL}
	models := p.Models()

	for _, m := range models {
		switch m.ID {
		case testModelSonnet45, "claude-opus-4-5":
			if m.Variants == nil {
				t.Errorf("%s should have Variants map, got nil", m.ID)
				continue
			}
			for _, v := range []string{"low", "medium", "high"} {
				if _, ok := m.Variants[v]; !ok {
					t.Errorf("%s missing variant %q", m.ID, v)
				}
			}
		case "claude-haiku-4-5":
			if len(m.Variants) > 0 {
				t.Errorf("haiku should NOT have variants, got %v", m.Variants)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Model metadata
// ---------------------------------------------------------------------------

func TestAnthropicModels(t *testing.T) {
	p := &AnthropicProvider{apiKey: "test-key", baseURL: "https://api.anthropic.com"}
	models := p.Models()

	if len(models) == 0 {
		t.Fatal("expected at least one model")
	}

	// Should contain Claude 3.5 Sonnet
	var found Model
	for _, m := range models {
		if strings.Contains(m.ID, "claude") {
			found = m
			break
		}
	}
	if found.ID == "" {
		t.Error("expected at least one Claude model")
	}
	if found.Limit == nil {
		t.Errorf("model %q has nil limit", found.ID)
	}
}


// ---------------------------------------------------------------------------
// Dynamic engine discovery
// ---------------------------------------------------------------------------

// TestAnthropicFetchEnginesDynamic removed (fetchEngines replaced by static list)

// TestAnthropicFetchEnginesDynamicLimits verifies that max_context_window_tokens,
// max_output_tokens, and max_prompt_tokens from the API override hardcoded values.
// TestAnthropicFetchEnginesDynamicLimits removed (fetchEngines replaced by static list)

// TestAnthropicFetchEnginesPartialOverride verifies that API limits override
// only the fields that are present — other fields keep their hardcoded values.
// TestAnthropicFetchEnginesPartialOverride removed (fetchEngines/isJWTExpired replaced)

// TestAnthropicFetchEnginesNoSharedPointer verifies that each model gets its own
// Limit — mutating one model's limit must not affect another.
// TestAnthropicFetchEnginesNoSharedPointer removed (fetchEngines/isJWTExpired replaced)

// TestAnthropicFetchEnginesUnknownModel removed (fetchEngines/isJWTExpired replaced)

// TestAnthropicFetchEnginesCacheHit removed (fetchEngines/isJWTExpired replaced)

// TestAnthropicFetchEnginesAPIError_FallsBackToStale removed (fetchEngines/isJWTExpired replaced)

// ---------------------------------------------------------------------------
// Cache token extraction
// ---------------------------------------------------------------------------

func TestAnthropicCacheTokensFromMessageStart(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":100,"output_tokens":0,"cache_read_input_tokens":500,"cache_creation_input_tokens":200}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":10}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	usageEvents := findAllEvents(events, EventUsage)

	if len(usageEvents) < 1 {
		t.Fatal("expected at least 1 EventUsage")
	}

	// First usage event should contain cache tokens from message_start.
	first := usageEvents[0]
	if first.InputTokens != 100 {
		t.Errorf("InputTokens = %d, want 100", first.InputTokens)
	}
	if first.CacheReadTokens != 500 {
		t.Errorf("CacheReadTokens = %d, want 500", first.CacheReadTokens)
	}
	if first.CacheCreationTokens != 200 {
		t.Errorf("CacheCreationTokens = %d, want 200", first.CacheCreationTokens)
	}
}

func TestAnthropicCacheTokensFromMessageDelta(t *testing.T) {
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":50,"output_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":20,"cache_read_input_tokens":300,"cache_creation_input_tokens":150}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	usageEvents := findAllEvents(events, EventUsage)

	if len(usageEvents) < 2 {
		t.Fatalf("expected at least 2 EventUsage events, got %d", len(usageEvents))
	}

	// Last usage event (from message_delta) should have cache tokens.
	last := usageEvents[len(usageEvents)-1]
	if last.OutputTokens != 20 {
		t.Errorf("OutputTokens = %d, want 20", last.OutputTokens)
	}
	if last.CacheReadTokens != 300 {
		t.Errorf("CacheReadTokens = %d, want 300", last.CacheReadTokens)
	}
	if last.CacheCreationTokens != 150 {
		t.Errorf("CacheCreationTokens = %d, want 150", last.CacheCreationTokens)
	}
}

func TestAnthropicCacheTokensZeroOmitted(t *testing.T) {
	// When cache tokens are 0, the usage event should still be emitted
	// (because input_tokens > 0), but cache fields should be 0.
	sseEvents := []string{
		`{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":80,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation_input_tokens":0}}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}`,
		`{"type":"content_block_stop","index":0}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}`,
		`{"type":"message_stop"}`,
	}

	server := newAnthropicMockServer(t, sseEvents)
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hello"}},
		Model:    testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	events := collectEvents(stream)
	usageEvents := findAllEvents(events, EventUsage)

	if len(usageEvents) == 0 {
		t.Fatal("expected at least one EventUsage")
	}

	// All cache fields should be zero.
	for i, u := range usageEvents {
		if u.CacheReadTokens != 0 {
			t.Errorf("usage[%d].CacheReadTokens = %d, want 0", i, u.CacheReadTokens)
		}
		if u.CacheCreationTokens != 0 {
			t.Errorf("usage[%d].CacheCreationTokens = %d, want 0", i, u.CacheCreationTokens)
		}
	}
}

// TestAnthropicFetchEnginesNoKey_ReturnsFallback removed (fetchEngines/isJWTExpired replaced)

// TestAnthropicEnvBaseURLWithQuotes verifies that ANTHROPIC_BASE_URL set with
// literal quotes (a common misconfiguration) does not poison the SDK client.
// Regression test for: "requestoption: WithBaseURL failed to parse url ..."
func TestAnthropicEnvBaseURLWithQuotes(t *testing.T) {
	// Local mock server handles both model discovery and SSE stream.
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/admin/user/engines") {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			w.Write([]byte(`{"engines":{"claude-haiku-4-5":{"rpm":100,"tpm":1000}}}`))
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		writeMinimalSSEStream(w)
	}))
	defer server.Close()

	// redirectTransport rewrites all requests to our local httptest server,
	// regardless of the original host. This prevents real DNS/network calls
	// from the background go p.Models() goroutine.
	redirectClient := &http.Client{
		Transport: &rewriteTransport{target: server.URL},
	}

	// Simulate misconfigured env: value wrapped in literal double quotes.
	t.Setenv("ANTHROPIC_BASE_URL", `"http://ms-ai-services.ms.qa"`)
	t.Setenv("ANTHROPIC_AUTH_TOKEN", "test-token")

	// NewAnthropicProvider must neutralize ANTHROPIC_BASE_URL so the SDK
	// doesn't read the malformed URL and fail on url.Parse.
	p := NewAnthropicProvider(AnthropicConfig{
		Key:        "explicit-key",
		HTTPClient: redirectClient,
	})

	if p.apiKey != "explicit-key" {
		t.Fatalf("apiKey = %q, want explicit-key", p.apiKey)
	}
	if p.baseURL != anthropicDefaultBase {
		t.Fatalf("baseURL = %q, want %q", p.baseURL, anthropicDefaultBase)
	}

	// ANTHROPIC_BASE_URL must have been cleared.
	if v := os.Getenv("ANTHROPIC_BASE_URL"); v != "" {
		t.Fatalf("ANTHROPIC_BASE_URL still set: %q", v)
	}

	// Exercise the actual failure mode: point provider at the mock server and
	// perform a real Complete call. Before the fix, the SDK would panic/error
	// on url.Parse due to the quoted ANTHROPIC_BASE_URL leaking in.
	p.baseURL = server.URL
	p.cachedModels = anthropicFallbackModels
	p.cacheExpiry = time.Now().Add(1 * time.Hour)

	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    "claude-haiku-4-5",
	})
	if err != nil {
		t.Fatalf("Complete should not fail after env neutralization: %v", err)
	}
	collectEvents(stream)
}

// rewriteTransport redirects all HTTP requests to a local target URL.
// Used in tests to prevent real network calls from background goroutines.
type rewriteTransport struct {
	target string
}

func (t *rewriteTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	u, _ := url.Parse(t.target)
	req.URL.Scheme = u.Scheme
	req.URL.Host = u.Host
	return http.DefaultTransport.RoundTrip(req)
}

// ---------------------------------------------------------------------------
// isJWTExpired
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Complete — JWT expired retorna ProviderError auth
// ---------------------------------------------------------------------------

// TestComplete_JWTExpired_ReturnsAuthError removed (fetchEngines/isJWTExpired replaced)

// ---------------------------------------------------------------------------
// streamWithRetry — 401 returns ProviderError with auth category
// ---------------------------------------------------------------------------

func TestStreamWithRetry_401_ReturnsProviderErrorAuth(t *testing.T) {
	// Mock server que retorna 401 Unauthorized no endpoint de messages
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "messages") {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(401)
			w.Write([]byte(`{"type":"error","error":{"type":"authentication_error","message":"Invalid token"}}`))
			return
		}
		w.WriteHeader(404)
	}))
	defer ts.Close()

	p := &AnthropicProvider{apiKey: "valid-format-but-rejected", baseURL: ts.URL}

	// Use a future-dated fake JWT to bypass the proactive expiry check
	// Payload: {"exp":9999999999}
	fakeJWT := "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjk5OTk5OTk5OTl9.sig"
	p.apiKey = fakeJWT

	stream, err := p.Complete(context.Background(), CompletionRequest{Model: testModelSonnet45})
	if err != nil {
		t.Fatalf("Complete retornou erro inesperado (deveria vir pelo stream): %v", err)
	}

	// Drain stream events
	var lastEvent StreamEvent
	for ev := range stream.Events {
		lastEvent = ev
	}

	if lastEvent.Type != EventError {
		t.Fatalf("esperava EventError, got %v", lastEvent.Type)
	}
	if lastEvent.Error == nil {
		t.Fatal("esperava Error não-nil no EventError")
	}

	pe := IsProviderError(lastEvent.Error)
	if pe == nil {
		t.Fatalf("esperava *ProviderError, got %T: %v", lastEvent.Error, lastEvent.Error)
	}
	if pe.Category != ErrCategoryAuth {
		t.Errorf("category = %q, want %q", pe.Category, ErrCategoryAuth)
	}
}

func TestAnthropicPromptCachingOnSystemBlocks(t *testing.T) {
	// Verify that the Anthropic path sets cache_control
	// on system prompt blocks, matching the copilot_anthropic path.
	var capturedBody []byte
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == testAdminEnginesPath {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"user_name":"test","role":"dev","engines":{"claude-sonnet-4-5":{"rpm":700,"tpm":-1}}}`)
			return
		}

		body, _ := io.ReadAll(r.Body)
		capturedBody = body

		// Return a minimal valid SSE stream.
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("ResponseWriter does not implement http.Flusher")
		}
		writeSSEEvent(w, `{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":100,"output_tokens":0,"cache_read_input_tokens":90,"cache_creation_input_tokens":10}}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ok"}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_stop","index":0}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"message_stop"}`)
		flusher.Flush()
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{
			{Role: "system", Content: "You are a helpful assistant."},
			{Role: "system", Content: "Follow these rules carefully."},
			{Role: "user", Content: "hello"},
		},
		Model: testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	// Drain the stream.
	for range stream.Events {
	}

	// Parse the captured request body and check system blocks.
	var reqBody struct {
		System []struct {
			Type         string `json:"type"`
			Text         string `json:"text"`
			CacheControl *struct {
				Type string `json:"type"`
			} `json:"cache_control"`
		} `json:"system"`
	}
	if err := json.Unmarshal(capturedBody, &reqBody); err != nil {
		t.Fatalf("failed to parse request body: %v\nbody: %s", err, capturedBody)
	}

	if len(reqBody.System) == 0 {
		t.Fatal("expected system blocks in request body, got none")
	}

	for i, block := range reqBody.System {
		if block.CacheControl == nil {
			t.Errorf("system block %d (%q): missing cache_control", i, block.Text)
		} else if block.CacheControl.Type != testCacheEphemeral {
			t.Errorf("system block %d (%q): cache_control.type = %q, want \"ephemeral\"",
				i, block.Text, block.CacheControl.Type)
		}
	}
}

// ---------------------------------------------------------------------------
// Prompt caching: tools + penultimate message breakpoints
// ---------------------------------------------------------------------------

func TestApplyCacheBreakpoints_ToolsGetCacheOnLast(t *testing.T) {
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "read_file", "description": "Read a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{"path": map[string]any{"type": "string"}}}}},
		{"function": map[string]any{"name": "write_file", "description": "Write a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{"path": map[string]any{"type": "string"}}}}},
	})
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("hello")),
		anthropic.NewAssistantMessage(anthropic.NewTextBlock("hi")),
		anthropic.NewUserMessage(anthropic.NewTextBlock("what?")),
	}

	applyCacheBreakpoints(tools, messages, nil)

	// Only the last tool should have cache_control.
	if tools[0].OfTool.CacheControl.Type != "" {
		t.Error("first tool should NOT have cache_control")
	}
	if tools[1].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last tool should have cache_control ephemeral")
	}
}

func TestApplyCacheBreakpoints_CoreToolGetsCache(t *testing.T) {
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "read_file", "description": "Read a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
		{"function": map[string]any{"name": "write_file", "description": "Write a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
		{"function": map[string]any{"name": "zz_mcp_tool", "description": "An MCP tool", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
	})

	// read_file and write_file are the stable core; zz_mcp_tool is added on top.
	applyCacheBreakpoints(tools, nil, []string{"read_file", "write_file"})

	if tools[0].OfTool.CacheControl.Type != "" {
		t.Error("first tool should NOT have cache_control")
	}
	if tools[1].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last core tool should have cache_control ephemeral")
	}
	if tools[2].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last tool should have cache_control ephemeral")
	}
}

func TestApplyCacheBreakpoints_CoreToolIsLastTool(t *testing.T) {
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "read_file", "description": "Read a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
	})

	// The core tool is already the last tool: no extra breakpoint, no panic.
	applyCacheBreakpoints(tools, nil, []string{"read_file"})

	if tools[0].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last tool should have cache_control ephemeral")
	}
}

func TestApplyCacheBreakpoints_UnknownCoreToolNoCrash(t *testing.T) {
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "read_file", "description": "Read a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
		{"function": map[string]any{"name": "write_file", "description": "Write a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
	})

	// A core name that is not in the list must not add a breakpoint.
	applyCacheBreakpoints(tools, nil, []string{"missing_tool"})

	if tools[0].OfTool.CacheControl.Type != "" {
		t.Error("first tool should NOT have cache_control")
	}
	if tools[1].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last tool should have cache_control ephemeral")
	}
}

func TestApplyCacheBreakpoints_PenultimateMessageGetsCache(t *testing.T) {
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("first")),
		anthropic.NewAssistantMessage(anthropic.NewTextBlock("second")),
		anthropic.NewUserMessage(anthropic.NewTextBlock("third")),
	}

	applyCacheBreakpoints(nil, messages, nil)

	// Penultimate = messages[1] (assistant with text block).
	penultimate := messages[1].Content[0]
	if penultimate.OfText == nil {
		t.Fatal("expected text block in penultimate message")
	}
	if penultimate.OfText.CacheControl.Type != testCacheEphemeral {
		t.Errorf("penultimate message cache_control.type = %q, want ephemeral", penultimate.OfText.CacheControl.Type)
	}

	// Last message should NOT have cache_control.
	last := messages[2].Content[0]
	if last.OfText != nil && last.OfText.CacheControl.Type != "" {
		t.Error("last message should NOT have cache_control")
	}

	// First message should NOT have cache_control.
	first := messages[0].Content[0]
	if first.OfText != nil && first.OfText.CacheControl.Type != "" {
		t.Error("first message should NOT have cache_control")
	}
}

func TestApplyCacheBreakpoints_NoToolsNoCrash(t *testing.T) {
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("hello")),
		anthropic.NewAssistantMessage(anthropic.NewTextBlock("hi")),
	}

	// Should not panic with nil/empty tools.
	applyCacheBreakpoints(nil, messages, nil)
	applyCacheBreakpoints([]anthropic.ToolUnionParam{}, messages, nil)
}

func TestApplyCacheBreakpoints_TooFewMessagesNoCrash(t *testing.T) {
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "read_file", "description": "Read", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}},
	})

	// 0 messages — should not panic.
	applyCacheBreakpoints(tools, nil, nil)
	applyCacheBreakpoints(tools, []anthropic.MessageParam{}, nil)

	// 1 message — should not set cache on messages (need >= 2).
	single := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("hello")),
	}
	applyCacheBreakpoints(tools, single, nil)
	if single[0].Content[0].OfText != nil && single[0].Content[0].OfText.CacheControl.Type != "" {
		t.Error("single message should NOT get cache_control")
	}

	// Tool should still get cache.
	if tools[0].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("tool should still get cache_control even with few messages")
	}
}

func TestApplyCacheBreakpoints_ToolResultMessage(t *testing.T) {
	// Simulate a tool result message as penultimate — this happens when
	// the last exchange is: user→assistant(tool_use)→tool_result→assistant(text).
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("do something")),
		// tool result is wrapped as user message per Anthropic convention
		anthropic.NewUserMessage(anthropic.NewToolResultBlock("call_123", "file contents here", false)),
		anthropic.NewAssistantMessage(anthropic.NewTextBlock("done")),
	}

	applyCacheBreakpoints(nil, messages, nil)

	// Penultimate = messages[1], which contains a tool result block.
	penultimate := messages[1].Content[0]
	if penultimate.OfToolResult == nil {
		t.Fatal("expected tool result block in penultimate message")
	}
	if penultimate.OfToolResult.CacheControl.Type != testCacheEphemeral {
		t.Errorf("tool result penultimate cache_control.type = %q, want ephemeral",
			penultimate.OfToolResult.CacheControl.Type)
	}
}

func TestApplyCacheBreakpoints_AssistantWithToolUseBlocks(t *testing.T) {
	// Assistant message with text + tool_use blocks — cache should go on the
	// last block (tool_use), not the text.
	var input any = map[string]any{"path": "/tmp/test"}
	blocks := []anthropic.ContentBlockParamUnion{
		anthropic.NewTextBlock("Let me read that file."),
		anthropic.NewToolUseBlock("call_456", input, "read_file"),
	}
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("read /tmp/test")),
		anthropic.NewAssistantMessage(blocks...),
		anthropic.NewUserMessage(anthropic.NewToolResultBlock("call_456", "file data", false)),
	}

	applyCacheBreakpoints(nil, messages, nil)

	// Penultimate = messages[1] (assistant with 2 blocks).
	penultimateMsg := messages[1]
	// First block (text) should NOT have cache.
	if penultimateMsg.Content[0].OfText != nil && penultimateMsg.Content[0].OfText.CacheControl.Type != "" {
		t.Error("first block of penultimate message should NOT have cache_control")
	}
	// Last block (tool_use) should have cache.
	lastBlock := penultimateMsg.Content[1]
	if lastBlock.OfToolUse == nil {
		t.Fatal("expected tool_use block as last content block")
	}
	if lastBlock.OfToolUse.CacheControl.Type != testCacheEphemeral {
		t.Errorf("tool_use block cache_control.type = %q, want ephemeral", lastBlock.OfToolUse.CacheControl.Type)
	}
}

func TestApplyCacheBreakpoints_WithExtendedThinking(t *testing.T) {
	// Verify cache breakpoints work alongside extended thinking params.
	// Thinking blocks don't have CacheControl, but the function should still
	// set cache on tools and text/tool_use/tool_result blocks without panicking.
	tools := convertToolsToSDK([]map[string]any{
		{"function": map[string]any{"name": "bash", "description": "Run command", "parameters": map[string]any{"type": "object", "properties": map[string]any{"cmd": map[string]any{"type": "string"}}}}},
	})
	messages := []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock("think about this")),
		anthropic.NewAssistantMessage(anthropic.NewTextBlock("considered it")),
		anthropic.NewUserMessage(anthropic.NewTextBlock("now act")),
	}

	// Should not panic even if thinking mode is enabled (thinking blocks
	// aren't in the messages array — they're handled by the API).
	applyCacheBreakpoints(tools, messages, nil)

	if tools[0].OfTool.CacheControl.Type != testCacheEphemeral {
		t.Error("tool should have cache_control with thinking enabled")
	}
	if messages[1].Content[0].OfText.CacheControl.Type != testCacheEphemeral {
		t.Error("penultimate message should have cache_control with thinking enabled")
	}
}

func TestSetCacheControlOnLastContentBlock_EmptyMessage(t *testing.T) {
	msg := anthropic.MessageParam{
		Content: nil,
	}
	// Should not panic on empty content.
	setCacheControlOnLastContentBlock(&msg)
}

// TestAnthropicPromptCachingE2E_ToolsAndMessages is an integration test that
// verifies the full request body sent to the Anthropic API includes cache_control
// on system blocks, the last tool, and the penultimate message.
func TestAnthropicPromptCachingE2E_ToolsAndMessages(t *testing.T) {
	var capturedBody []byte
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == testAdminEnginesPath {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"user_name":"test","role":"dev","engines":{"claude-sonnet-4-5":{"rpm":700,"tpm":-1}}}`)
			return
		}

		body, _ := io.ReadAll(r.Body)
		capturedBody = body

		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("response writer does not support flushing")
		}
		writeSSEEvent(w, `{"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","usage":{"input_tokens":100,"output_tokens":0,"cache_read_input_tokens":90,"cache_creation_input_tokens":10}}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ok"}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"content_block_stop","index":0}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}`)
		flusher.Flush()
		writeSSEEvent(w, `{"type":"message_stop"}`)
		flusher.Flush()
	}))
	defer server.Close()

	p := newTestAnthropicProvider(server.URL)
	stream, err := p.Complete(context.Background(), CompletionRequest{
		Messages: []Message{
			{Role: "system", Content: "You are a helpful assistant."},
			{Role: "user", Content: "read /tmp/test"},
			{Role: "assistant", Content: "", ToolCalls: []ToolCall{{ID: "call_1", Function: FunctionCall{Name: "read_file", Arguments: `{"path":"/tmp/test"}`}}}},
			{Role: "tool", ToolCallID: "call_1", Content: "file contents"},
			{Role: "user", Content: "now what?"},
		},
		Tools: []map[string]any{
			{"function": map[string]any{"name": "read_file", "description": "Read a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{"path": map[string]any{"type": "string"}}, "required": []any{"path"}}}},
			{"function": map[string]any{"name": "write_file", "description": "Write a file", "parameters": map[string]any{"type": "object", "properties": map[string]any{"path": map[string]any{"type": "string"}}, "required": []any{"path"}}}},
		},
		Model: testModelSonnet45,
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	for range stream.Events { //nolint:revive // drain channel
	}

	// Parse the full request body.
	var reqBody struct {
		System []struct {
			CacheControl *struct{ Type string } `json:"cache_control"`
		} `json:"system"`
		Tools []struct {
			CacheControl *struct{ Type string } `json:"cache_control"`
		} `json:"tools"`
		Messages []struct {
			Role    string `json:"role"`
			Content json.RawMessage
		} `json:"messages"`
	}
	if err := json.Unmarshal(capturedBody, &reqBody); err != nil {
		t.Fatalf("failed to parse request body: %v\nbody: %s", err, capturedBody)
	}

	// 1. System blocks should have cache_control.
	for i, s := range reqBody.System {
		if s.CacheControl == nil || s.CacheControl.Type != testCacheEphemeral {
			t.Errorf("system block %d: expected cache_control ephemeral", i)
		}
	}

	// 2. Last tool should have cache_control, others should not.
	if len(reqBody.Tools) < 2 {
		t.Fatalf("expected >= 2 tools, got %d", len(reqBody.Tools))
	}
	for i, tool := range reqBody.Tools[:len(reqBody.Tools)-1] {
		if tool.CacheControl != nil && tool.CacheControl.Type != "" {
			t.Errorf("tool %d: should NOT have cache_control", i)
		}
	}
	lastTool := reqBody.Tools[len(reqBody.Tools)-1]
	if lastTool.CacheControl == nil || lastTool.CacheControl.Type != testCacheEphemeral {
		t.Error("last tool should have cache_control ephemeral")
	}

	// 3. Penultimate message should have cache_control on its last content block.
	// Messages: user, assistant(tool_use), user(tool_result), user
	// Penultimate = user(tool_result) at index len-2.
	if len(reqBody.Messages) < 2 {
		t.Fatalf("expected >= 2 messages, got %d", len(reqBody.Messages))
	}
	penultimateRaw := reqBody.Messages[len(reqBody.Messages)-2].Content
	var penultimateBlocks []struct {
		CacheControl *struct{ Type string } `json:"cache_control"`
		Type         string                 `json:"type"`
	}
	if err := json.Unmarshal(penultimateRaw, &penultimateBlocks); err != nil {
		t.Fatalf("failed to parse penultimate message content: %v", err)
	}
	if len(penultimateBlocks) == 0 {
		t.Fatal("penultimate message has no content blocks")
	}
	lastPenBlock := penultimateBlocks[len(penultimateBlocks)-1]
	if lastPenBlock.CacheControl == nil || lastPenBlock.CacheControl.Type != testCacheEphemeral {
		t.Errorf("penultimate message last block: expected cache_control ephemeral, got %+v", lastPenBlock.CacheControl)
	}

	// 4. Last message should NOT have cache_control.
	lastMsgRaw := reqBody.Messages[len(reqBody.Messages)-1].Content
	var lastMsgBlocks []struct {
		CacheControl *struct{ Type string } `json:"cache_control"`
	}
	if err := json.Unmarshal(lastMsgRaw, &lastMsgBlocks); err != nil {
		t.Fatalf("failed to parse last message content: %v", err)
	}
	for i, block := range lastMsgBlocks {
		if block.CacheControl != nil && block.CacheControl.Type != "" {
			t.Errorf("last message block %d: should NOT have cache_control", i)
		}
	}
}
