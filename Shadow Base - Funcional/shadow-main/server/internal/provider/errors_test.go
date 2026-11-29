package provider

import (
	"errors"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func TestProviderError_Error(t *testing.T) {
	tests := []struct {
		name     string
		err      *ProviderError
		contains []string
	}{
		{
			name: "with status code",
			err: &ProviderError{
				Provider:   "anthropic",
				StatusCode: 429,
				Category:   ErrCategoryRateLimit,
				Message:    "Too Many Requests",
			},
			contains: []string{"anthropic", "429", "rate_limit", "Too Many Requests"},
		},
		{
			name: "without status code",
			err: &ProviderError{
				Provider: "copilot",
				Category: ErrCategoryTimeout,
				Message:  "stream idle timeout",
			},
			contains: []string{"copilot", "timeout", "stream idle timeout"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			msg := tt.err.Error()
			for _, s := range tt.contains {
				if !containsStr(msg, s) {
					t.Errorf("Error() = %q, want to contain %q", msg, s)
				}
			}
		})
	}
}

func TestProviderError_Unwrap(t *testing.T) {
	cause := errors.New("connection refused")
	pe := &ProviderError{
		Provider: "openai",
		Category: ErrCategoryUnknown,
		Message:  "HTTP request failed",
		Cause:    cause,
	}
	if pe.Unwrap() != cause {
		t.Errorf("Unwrap() should return the original cause")
	}
}

func TestIsProviderError(t *testing.T) {
	t.Run("nil error", func(t *testing.T) {
		if IsProviderError(nil) != nil {
			t.Error("expected nil for nil error")
		}
	})

	t.Run("direct ProviderError", func(t *testing.T) {
		pe := &ProviderError{Provider: "test", Category: ErrCategoryRateLimit}
		got := IsProviderError(pe)
		if got != pe {
			t.Error("expected same ProviderError back")
		}
	})

	t.Run("wrapped ProviderError", func(t *testing.T) {
		pe := &ProviderError{Provider: "test", Category: ErrCategoryAuth}
		wrapped := fmt.Errorf("outer: %w", pe)
		got := IsProviderError(wrapped)
		if got != pe {
			t.Error("expected unwrapped ProviderError")
		}
	})

	t.Run("not a ProviderError", func(t *testing.T) {
		err := errors.New("random error")
		if IsProviderError(err) != nil {
			t.Error("expected nil for non-ProviderError")
		}
	})
}

func TestClassifyHTTPStatus(t *testing.T) {
	tests := []struct {
		status    int
		category  ErrorCategory
		retryable bool
	}{
		{http.StatusTooManyRequests, ErrCategoryRateLimit, true},
		{http.StatusUnauthorized, ErrCategoryAuth, false},
		{http.StatusForbidden, ErrCategoryAuth, false},
		{http.StatusInternalServerError, ErrCategoryServerError, true},
		{http.StatusBadGateway, ErrCategoryServerError, true},
		{http.StatusServiceUnavailable, ErrCategoryServerError, true},
		{http.StatusRequestEntityTooLarge, ErrCategoryContextLength, false},
		{http.StatusBadRequest, ErrCategoryUnknown, false},
		{http.StatusOK, ErrCategoryUnknown, false},
	}

	for _, tt := range tests {
		t.Run(fmt.Sprintf("status_%d", tt.status), func(t *testing.T) {
			cat, retry := ClassifyHTTPStatus(tt.status)
			if cat != tt.category {
				t.Errorf("ClassifyHTTPStatus(%d) category = %q, want %q", tt.status, cat, tt.category)
			}
			if retry != tt.retryable {
				t.Errorf("ClassifyHTTPStatus(%d) retryable = %v, want %v", tt.status, retry, tt.retryable)
			}
		})
	}
}

func TestClassifyErrorMessage(t *testing.T) {
	tests := []struct {
		msg       string
		category  ErrorCategory
		retryable bool
	}{
		// Padrões de context length
		{"max_prompt_tokens_exceeded", ErrCategoryContextLength, false},
		{"This model's maximum context length is 128000", ErrCategoryContextLength, false},
		{"context_length_exceeded: 200000 tokens", ErrCategoryContextLength, false},
		// Databricks/litellm: "prompt is too long: N tokens > M maximum"
		{`litellm.BadRequestError: DatabricksException - {"error_code":"BAD_REQUEST","message":"{\"message\":\"prompt is too long: 200990 tokens > 200000 maximum\"}"}`, ErrCategoryContextLength, false},
		{"prompt is too long: 50000 tokens > 32000 maximum", ErrCategoryContextLength, false},

		// Padrões de rate limit
		{"rate_limit_error: too many requests", ErrCategoryRateLimit, true},
		{"overloaded_error: the server is overloaded", ErrCategoryRateLimit, true},
		{"Too Many Requests", ErrCategoryRateLimit, true},

		// Padrões de auth
		{"unauthorized: invalid API key", ErrCategoryAuth, false},
		{"API key not configured", ErrCategoryAuth, false},
		{"Forbidden: insufficient permissions", ErrCategoryAuth, false},

		// Padrões de erro de servidor
		{`copilot: API returned status 500: {"error":{"type":"server_error"}}`, ErrCategoryServerError, true},
		{"copilot-responses: server_error: The server had an error", ErrCategoryServerError, true},
		{"internal_server_error: something went wrong", ErrCategoryServerError, true},
		{`copilot: API returned status 500: internal server error`, ErrCategoryServerError, true},
		{`copilot: API returned status 502: Bad Gateway`, ErrCategoryServerError, true},
		{`copilot: API returned status 503: Service Unavailable`, ErrCategoryServerError, true},
		{`copilot: API returned status 529: Overloaded`, ErrCategoryRateLimit, true},

		// Padrões de timeout
		{"context canceled", ErrCategoryTimeout, true},
		{"deadline exceeded", ErrCategoryTimeout, true},
		{"stream idle timeout (15m0s without data)", ErrCategoryTimeout, true},
		{"copilot: stream idle timeout (5m0s without data)", ErrCategoryTimeout, true},

		// Desconhecido
		{"something random happened", ErrCategoryUnknown, false},
	}

	for _, tt := range tests {
		t.Run(tt.msg, func(t *testing.T) {
			cat, retry := ClassifyErrorMessage(tt.msg)
			if cat != tt.category {
				t.Errorf("ClassifyErrorMessage(%q) category = %q, want %q", tt.msg, cat, tt.category)
			}
			if retry != tt.retryable {
				t.Errorf("ClassifyErrorMessage(%q) retryable = %v, want %v", tt.msg, retry, tt.retryable)
			}
		})
	}
}

func TestNewProviderError(t *testing.T) {
	t.Run("429 rate limit", func(t *testing.T) {
		pe := NewProviderError("anthropic", 429, `{"error":{"type":"rate_limit_error"}}`)
		if pe.Category != ErrCategoryRateLimit {
			t.Errorf("expected rate_limit, got %q", pe.Category)
		}
		if !pe.Retryable {
			t.Error("429 should be retryable")
		}
		if pe.Provider != "anthropic" {
			t.Errorf("expected provider anthropic, got %q", pe.Provider)
		}
	})

	t.Run("400 with context_length in body", func(t *testing.T) {
		pe := NewProviderError("copilot", 400, "context_length_exceeded")
		if pe.Category != ErrCategoryContextLength {
			t.Errorf("expected context_length, got %q", pe.Category)
		}
	})

	t.Run("500 server error", func(t *testing.T) {
		pe := NewProviderError("openai", 500, "internal server error")
		if pe.Category != ErrCategoryServerError {
			t.Errorf("expected server_error, got %q", pe.Category)
		}
		if !pe.Retryable {
			t.Error("500 should be retryable")
		}
	})
}

func TestNewStreamError(t *testing.T) {
	err := errors.New("overloaded_error: server is busy")
	pe := NewStreamError("anthropic", err)
	if pe.Category != ErrCategoryRateLimit {
		t.Errorf("expected rate_limit from overloaded, got %q", pe.Category)
	}
	if pe.Cause != err {
		t.Error("Cause should be the original error")
	}
}

func TestNewTimeoutError(t *testing.T) {
	pe := NewTimeoutError("copilot", 15*time.Minute)
	if pe.Category != ErrCategoryTimeout {
		t.Errorf("expected timeout, got %q", pe.Category)
	}
	if !pe.Retryable {
		t.Error("timeout should be retryable")
	}
	if pe.Provider != "copilot" {
		t.Errorf("expected copilot, got %q", pe.Provider)
	}
}

// ---------------------------------------------------------------------------
// TestCopilotProviderErrorClassification valida que as strings de erro reais
// emitidas por cada sub-provider Copilot (copilot_openai, copilot_anthropic,
// copilot_responses) são corretamente classificadas por ClassifyErrorMessage.
// Isso é crítico porque esses providers retornam fmt.Errorf puro (não
// *ProviderError), então o engine faz fallback pra classificação por string.
// ---------------------------------------------------------------------------

func TestCopilotProviderErrorClassification(t *testing.T) {
	tests := []struct {
		name     string
		errStr   string
		category ErrorCategory
	}{
		// --- copilot_openai.go: fmt.Errorf("copilot: API returned status %d: %s") ---
		{
			name:     "copilot_openai 500 with JSON body",
			errStr:   `copilot: API returned status 500: {"error":{"message":"Internal Server Error","type":"server_error","code":"internal_error"}}`,
			category: ErrCategoryServerError,
		},
		{
			name:     "copilot_openai 502 bad gateway",
			errStr:   `copilot: API returned status 502: Bad Gateway`,
			category: ErrCategoryServerError,
		},
		{
			name:     "copilot_openai 503 service unavailable",
			errStr:   `copilot: API returned status 503: Service Unavailable`,
			category: ErrCategoryServerError,
		},
		{
			name:     "copilot_openai 529 overloaded",
			errStr:   `copilot: API returned status 529: Overloaded`,
			category: ErrCategoryRateLimit, // "overloaded" casa com rate_limit antes dos padrões de server_error
		},
		{
			name:     "copilot_openai 429 rate limit",
			errStr:   `copilot: API returned status 429: {"error":{"message":"Rate limit exceeded","type":"rate_limit_error"}}`,
			category: ErrCategoryRateLimit,
		},
		{
			name:     "copilot_openai 401 unauthorized",
			errStr:   `copilot: API returned status 401: {"error":{"message":"Unauthorized"}}`,
			category: ErrCategoryAuth,
		},
		{
			name:     "copilot_openai 400 context length",
			errStr:   `copilot: API returned status 400: {"error":{"message":"prompt token count of 200000 exceeds the limit of 128000","code":"model_max_prompt_tokens_exceeded"}}`,
			category: ErrCategoryContextLength,
		},
		// fmt.Errorf("copilot: stream idle timeout (%s without data)")
		{
			name:     "copilot_openai stream idle timeout",
			errStr:   `copilot: stream idle timeout (15m0s without data)`,
			category: ErrCategoryTimeout,
		},
		// fmt.Errorf("copilot: HTTP request failed: %w")
		{
			name:     "copilot_openai connection refused",
			errStr:   `copilot: HTTP request failed: dial tcp 127.0.0.1:443: connect: connection refused`,
			category: ErrCategoryUnknown, // erro de rede, sem match de padrão → retentável via unknown
		},

		// --- copilot_anthropic.go: fmt.Errorf("copilot-anthropic stream error: %w") ---
		{
			name:     "copilot_anthropic overloaded",
			errStr:   `copilot-anthropic stream error: overloaded_error: the server is overloaded`,
			category: ErrCategoryRateLimit, // "overloaded" casa com rate_limit
		},
		{
			name:     "copilot_anthropic unexpected EOF",
			errStr:   `copilot-anthropic stream error: unexpected EOF`,
			category: ErrCategoryUnknown,
		},
		{
			name:     "copilot_anthropic after retries EOF",
			errStr:   `copilot-anthropic stream error after 2 retries: unexpected EOF`,
			category: ErrCategoryUnknown,
		},
		{
			name:     "copilot_anthropic 529",
			errStr:   `copilot-anthropic stream error: 529 Overloaded`,
			category: ErrCategoryRateLimit, // "overloaded" casa com rate_limit antes de server_error
		},

		// --- Databricks/litellm errors ---
		{
			name:     "databricks prompt too long",
			errStr:   `litellm.BadRequestError: DatabricksException - {"error_code":"BAD_REQUEST","message":"{\"message\":\"prompt is too long: 200990 tokens > 200000 maximum\"}"}`,
			category: ErrCategoryContextLength,
		},

		// --- copilot_responses.go erros ---
		{
			name:     "copilot_responses server_error",
			errStr:   `copilot-responses: server_error: The server had an error processing your request`,
			category: ErrCategoryServerError,
		},
		{
			name:     "copilot_responses unexpected EOF",
			errStr:   `copilot-responses stream error: unexpected EOF`,
			category: ErrCategoryUnknown,
		},
		{
			name:     "copilot_responses after retries",
			errStr:   `copilot-responses stream error after 2 retries: connection reset by peer`,
			category: ErrCategoryUnknown,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cat, _ := ClassifyErrorMessage(tt.errStr)
			if cat != tt.category {
				t.Errorf("ClassifyErrorMessage(%q)\n  got category  = %q\n  want category = %q", tt.errStr, cat, tt.category)
			}
		})
	}
}

// TestCopilotErrorRetryDecision verifica que todos os erros de providers
// Copilot recebem a decisão de retry correta no engine. O engine considera
// auth, context_length e not_configured como não retentáveis; todo o resto
// (incluindo rate_limit, timeout, server_error, unknown) é retentável.
func TestCopilotErrorRetryDecision(t *testing.T) {
	// isRetryableEngineError espelha a closure em engine.go run().
	isRetryableEngineError := func(category string) bool {
		switch category {
		case string(ErrCategoryAuth),
			string(ErrCategoryContextLength),
			string(ErrCategoryNotConfigured):
			return false
		default:
			return true
		}
	}

	tests := []struct {
		name      string
		errStr    string
		wantRetry bool
	}{
		// Erros retentáveis
		{"server_error 500", `copilot: API returned status 500: {"error":{"type":"server_error"}}`, true},
		{"server_error 502", `copilot: API returned status 502: Bad Gateway`, true},
		{"network error", `copilot: HTTP request failed: connection refused`, true},
		{"overloaded (rate_limit)", `copilot-anthropic stream error: overloaded_error`, true},
		{"429 rate_limit", `copilot: API returned status 429: rate_limit_error`, true},
		{"stream idle timeout", `copilot: stream idle timeout (5m0s without data)`, true},
		{"unexpected EOF", `copilot-responses stream error: unexpected EOF`, true},
		{"response.failed server_error", `copilot-responses: server_error: internal error`, true},

		// Erros não retentáveis
		{"auth 401", `copilot: API returned status 401: Unauthorized`, false},
		{"context length exceeded", `copilot: API returned status 400: model_max_prompt_tokens_exceeded`, false},
		{"prompt do databricks muito longo", `litellm.BadRequestError: DatabricksException - {"error_code":"BAD_REQUEST","message":"{\"message\":\"prompt is too long: 200990 tokens > 200000 maximum\"}"}`, false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cat, _ := ClassifyErrorMessage(tt.errStr)
			category := string(cat)
			got := isRetryableEngineError(category)
			if got != tt.wantRetry {
				t.Errorf("isRetryableEngineError(%q) = %v, want %v (category=%q)",
					tt.errStr, got, tt.wantRetry, category)
			}
		})
	}
}

func containsStr(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(s) > 0 && containsSubstring(s, sub))
}

func containsSubstring(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
