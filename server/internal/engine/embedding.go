package engine

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

const (
	// embeddingModel is the model used for generating embeddings.
	embeddingModel = "text-embedding-3-small"

	// embeddingDimensions is the reduced dimension count (saves space, still accurate).
	embeddingDimensions = 512

	// embeddingBatchSize is the max number of texts per API call.
	embeddingBatchSize = 64

	// ollamaEmbeddingModel is the default model for Ollama embeddings.
	ollamaEmbeddingModel = "nomic-embed-text"
)

// embeddingBackend identifies which provider is being used for embeddings.
type embeddingBackend string

const (
	backendNone    embeddingBackend = "none"
	backendCopilot embeddingBackend = "copilot"
	backendOpenAI  embeddingBackend = "openai"
	backendOllama  embeddingBackend = "ollama"
)

// EmbeddingService generates and manages vector embeddings for semantic search.
// Tries providers in priority order: Copilot → OpenAI → Ollama → disabled.
// Falls back gracefully when no provider is available.
type EmbeddingService struct {
	mu       sync.RWMutex
	store    EmbeddingStore        // bound store for async operations
	registry *provider.Registry    // provider registry for discovering backends
	backend  embeddingBackend      // resolved backend
	openaiKey string               // cached OpenAI API key
}

// NewEmbeddingService creates a new embedding service.
// Call BindStore and BindProviders to configure before use.
func NewEmbeddingService() *EmbeddingService {
	return &EmbeddingService{
		openaiKey: os.Getenv("OPENAI_API_KEY"),
		backend:   backendNone,
	}
}

// BindStore sets the store used for async embedding operations.
func (s *EmbeddingService) BindStore(store EmbeddingStore) {
	s.store = store
}

// BindProviders sets the provider registry for discovering embedding backends.
// Resolves the best available backend on first call.
func (s *EmbeddingService) BindProviders(reg *provider.Registry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.registry = reg
	s.resolveBackend()
}

// resolveBackend determines which embedding backend to use.
// Priority: Copilot → OpenAI → Ollama → none.
// Must be called with s.mu held.
func (s *EmbeddingService) resolveBackend() {
	// 1. Copilot: uses OpenAI-compatible /embeddings endpoint
	if s.registry != nil {
		if prov, ok := s.registry.Get("github-copilot"); ok {
			if cp, ok := prov.(*provider.GitHubCopilotProvider); ok && cp.Token() != "" {
				s.backend = backendCopilot
				slog.Info("embedding: using GitHub Copilot backend")
				return
			}
		}
	}

	// 2. OpenAI: direct API key
	if s.openaiKey != "" {
		s.backend = backendOpenAI
		slog.Info("embedding: using OpenAI backend")
		return
	}

	// 3. Ollama: local, no key needed — probe if running
	if s.registry != nil {
		if _, ok := s.registry.Get("ollama"); ok {
			s.backend = backendOllama
			slog.Info("embedding: using Ollama backend")
			return
		}
	}

	s.backend = backendNone
	slog.Debug("embedding: no backend available (embeddings disabled)")
}

// Available returns true if any embedding backend is configured.
func (s *EmbeddingService) Available() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.backend != backendNone
}

// Backend returns which embedding backend is active.
func (s *EmbeddingService) Backend() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return string(s.backend)
}

// Embed generates an embedding vector for a single text.
// Returns nil without error if no backend is available.
func (s *EmbeddingService) Embed(ctx context.Context, text string) ([]float64, error) {
	results, err := s.EmbedBatch(ctx, []string{text})
	if err != nil {
		return nil, err
	}
	if len(results) == 0 {
		return nil, nil
	}
	return results[0], nil
}

// EmbedBatch generates embeddings for multiple texts.
// Routes to the active backend. Returns nil if no backend is available.
func (s *EmbeddingService) EmbedBatch(ctx context.Context, texts []string) ([][]float64, error) {
	s.mu.RLock()
	backend := s.backend
	s.mu.RUnlock()

	if len(texts) == 0 {
		return nil, nil
	}

	switch backend {
	case backendCopilot:
		return s.embedViaCopilot(ctx, texts)
	case backendOpenAI:
		return s.embedViaOpenAI(ctx, texts)
	case backendOllama:
		return s.embedViaOllama(ctx, texts)
	default:
		return nil, nil
	}
}

// ---------------------------------------------------------------------------
// Backend: Copilot (OpenAI-compatible /embeddings)
// ---------------------------------------------------------------------------

func (s *EmbeddingService) embedViaCopilot(ctx context.Context, texts []string) ([][]float64, error) {
	s.mu.RLock()
	reg := s.registry
	s.mu.RUnlock()

	if reg == nil {
		return nil, fmt.Errorf("embedding: no provider registry")
	}

	prov, ok := reg.Get("github-copilot")
	if !ok {
		return nil, fmt.Errorf("embedding: copilot provider not found")
	}
	cp, ok := prov.(*provider.GitHubCopilotProvider)
	if !ok {
		return nil, fmt.Errorf("embedding: copilot provider wrong type")
	}
	token := cp.Token()
	if token == "" {
		return nil, fmt.Errorf("embedding: copilot token empty")
	}

	return s.embedViaOpenAICompat(ctx, texts, "https://api.githubcopilot.com", token, map[string]string{
		"Copilot-Integration-Id": "vscode-chat",
		"Editor-Version":         "vscode/1.100.0",
		"Editor-Plugin-Version":  "copilot-chat/0.25.0",
	})
}

// ---------------------------------------------------------------------------
// Backend: OpenAI (direct API)
// ---------------------------------------------------------------------------

func (s *EmbeddingService) embedViaOpenAI(ctx context.Context, texts []string) ([][]float64, error) {
	s.mu.RLock()
	key := s.openaiKey
	s.mu.RUnlock()

	if key == "" {
		return nil, fmt.Errorf("embedding: no OpenAI API key")
	}

	return s.embedViaOpenAICompat(ctx, texts, "https://api.openai.com", key, nil)
}

// ---------------------------------------------------------------------------
// OpenAI-compatible embeddings (shared by Copilot + OpenAI + any compatible)
// ---------------------------------------------------------------------------

type openaiEmbeddingRequest struct {
	Model      string   `json:"model"`
	Input      []string `json:"input"`
	Dimensions int      `json:"dimensions,omitempty"`
}

type openaiEmbeddingResponse struct {
	Data []struct {
		Embedding []float64 `json:"embedding"`
	} `json:"data"`
}

func (s *EmbeddingService) embedViaOpenAICompat(ctx context.Context, texts []string, baseURL, token string, extraHeaders map[string]string) ([][]float64, error) {
	var all [][]float64

	for i := 0; i < len(texts); i += embeddingBatchSize {
		end := i + embeddingBatchSize
		if end > len(texts) {
			end = len(texts)
		}
		batch := texts[i:end]

		body, err := json.Marshal(openaiEmbeddingRequest{
			Model:      embeddingModel,
			Input:      batch,
			Dimensions: embeddingDimensions,
		})
		if err != nil {
			return nil, fmt.Errorf("embedding: marshal: %w", err)
		}

		req, err := http.NewRequestWithContext(ctx, "POST", baseURL+"/embeddings", bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("embedding: build request: %w", err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		for k, v := range extraHeaders {
			req.Header.Set(k, v)
		}

		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("embedding: request failed: %w", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != 200 {
			errBody, _ := io.ReadAll(resp.Body)
			return nil, fmt.Errorf("embedding: API returned %d: %s", resp.StatusCode, string(errBody))
		}

		var result openaiEmbeddingResponse
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return nil, fmt.Errorf("embedding: decode response: %w", err)
		}

		for _, d := range result.Data {
			all = append(all, d.Embedding)
		}
	}

	return all, nil
}

// ---------------------------------------------------------------------------
// Backend: Ollama (/api/embed)
// ---------------------------------------------------------------------------

type ollamaEmbedRequest struct {
	Model string   `json:"model"`
	Input []string `json:"input"`
}

type ollamaEmbedResponse struct {
	Embeddings [][]float64 `json:"embeddings"`
}

func (s *EmbeddingService) embedViaOllama(ctx context.Context, texts []string) ([][]float64, error) {
	// Ollama doesn't have a batch limit but we keep reasonable chunks
	var all [][]float64

	for i := 0; i < len(texts); i += embeddingBatchSize {
		end := i + embeddingBatchSize
		if end > len(texts) {
			end = len(texts)
		}
		batch := texts[i:end]

		body, err := json.Marshal(ollamaEmbedRequest{
			Model: ollamaEmbeddingModel,
			Input: batch,
		})
		if err != nil {
			return nil, fmt.Errorf("embedding: marshal: %w", err)
		}

		req, err := http.NewRequestWithContext(ctx, "POST", "http://localhost:11434/api/embed", bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("embedding: build request: %w", err)
		}
		req.Header.Set("Content-Type", "application/json")

		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("embedding: ollama request failed: %w", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != 200 {
			errBody, _ := io.ReadAll(resp.Body)
			return nil, fmt.Errorf("embedding: ollama returned %d: %s", resp.StatusCode, string(errBody))
		}

		var result ollamaEmbedResponse
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return nil, fmt.Errorf("embedding: decode ollama response: %w", err)
		}

		all = append(all, result.Embeddings...)
	}

	return all, nil
}

// ---------------------------------------------------------------------------
// EmbeddingStore — interface for persistence
// ---------------------------------------------------------------------------

// EmbeddingStore is the interface the embedding service needs from the store.
type EmbeddingStore interface {
	GetMemoriesWithoutEmbedding() ([]session.MemoryRef, error)
	SaveEmbedding(id string, embedding []byte) error
	GetAllEmbeddings() ([]session.EmbeddingRow, error)
}

// ---------------------------------------------------------------------------
// Backfill + async embed
// ---------------------------------------------------------------------------

// BackfillEmbeddings generates embeddings for memories that don't have one yet.
func (s *EmbeddingService) BackfillEmbeddings(ctx context.Context, store EmbeddingStore) (int, error) {
	if !s.Available() {
		return 0, fmt.Errorf("no embedding backend available")
	}

	memories, err := store.GetMemoriesWithoutEmbedding()
	if err != nil {
		return 0, fmt.Errorf("get memories without embedding: %w", err)
	}

	if len(memories) == 0 {
		return 0, nil
	}

	slog.Info("backfilling embeddings", "count", len(memories), "backend", s.Backend())

	var texts []string
	var ids []string
	for _, m := range memories {
		texts = append(texts, m.Content)
		ids = append(ids, m.ID)
	}

	embeddings, err := s.EmbedBatch(ctx, texts)
	if err != nil {
		return 0, fmt.Errorf("embed batch: %w", err)
	}

	saved := 0
	for i, emb := range embeddings {
		blob := session.EncodeEmbedding(emb)
		if err := store.SaveEmbedding(ids[i], blob); err != nil {
			slog.Warn("failed to save embedding", "id", ids[i], "err", err)
			continue
		}
		saved++
	}

	slog.Info("backfill complete", "saved", saved, "total", len(memories))
	return saved, nil
}

// EmbedAndStore generates an embedding for text and saves it to the bound store.
// Non-blocking: runs in a goroutine, logs errors but doesn't fail.
func (s *EmbeddingService) EmbedAndStore(id, text string) {
	if !s.Available() || s.store == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		vec, err := s.Embed(ctx, text)
		if err != nil {
			slog.Warn("failed to generate embedding", "id", id, "backend", s.Backend(), "err", err)
			return
		}
		if vec == nil {
			return
		}
		blob := session.EncodeEmbedding(vec)
		if err := s.store.SaveEmbedding(id, blob); err != nil {
			slog.Warn("failed to save embedding", "id", id, "err", err)
		}
	}()
}

// ---------------------------------------------------------------------------
// Auto-embed timer (async, non-blocking)
// ---------------------------------------------------------------------------

// StartBackfillLoop runs a background goroutine that periodically backfills
// embeddings for memories that don't have them yet.
func (s *EmbeddingService) StartBackfillLoop(ctx context.Context, store EmbeddingStore, interval time.Duration) {
	go func() {
		// Initial backfill after short delay (let the server boot).
		select {
		case <-time.After(10 * time.Second):
		case <-ctx.Done():
			return
		}

		for {
			if s.Available() {
				n, err := s.BackfillEmbeddings(ctx, store)
				if err != nil {
					slog.Warn("embedding backfill failed", "err", err)
				} else if n > 0 {
					slog.Info("embedding backfill completed", "count", n)
				}
			}

			select {
			case <-time.After(interval):
			case <-ctx.Done():
				return
			}
		}
	}()
}
