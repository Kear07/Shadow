package provider

import (
	"fmt"
	"net/http"
	"strings"
	"time"
)

// ErrorCategory classifies provider errors for telemetry and retry logic.
type ErrorCategory string

const (
	ErrCategoryRateLimit     ErrorCategory = "rate_limit"
	ErrCategoryAuth          ErrorCategory = "auth"
	ErrCategoryServerError   ErrorCategory = "server_error"
	ErrCategoryTimeout       ErrorCategory = "timeout"
	ErrCategoryContextLength ErrorCategory = "context_length"
	ErrCategoryStream        ErrorCategory = "stream"
	ErrCategoryNotConfigured ErrorCategory = "not_configured"
	ErrCategoryNetwork       ErrorCategory = "network"
	ErrCategoryAPI           ErrorCategory = "api_error"
	ErrCategoryUnknown       ErrorCategory = "unknown"
)

// ProviderError is a structured error returned by providers, carrying
// metadata useful for telemetry, retry logic, and user-facing messages.
type ProviderError struct {
	// Provider is the ID of the provider that returned the error (e.g. "anthropic").
	Provider string

	// StatusCode is the HTTP status code returned by the API (0 if not applicable).
	StatusCode int

	// Category classifies the error for telemetry and automatic recovery.
	Category ErrorCategory

	// Retryable indicates whether the caller should retry.
	Retryable bool

	// RetryAfter is the suggested wait time before retrying (from Retry-After header).
	// Zero means no suggestion.
	RetryAfter time.Duration

	// Message is a human-readable description of the error.
	Message string

	// Detail is raw error body or extra context (may be large, truncate for telemetry).
	Detail string

	// Cause is the underlying error, if any.
	Cause error
}

func (e *ProviderError) Error() string {
	if e.StatusCode > 0 {
		return fmt.Sprintf("%s: API error %d (%s): %s", e.Provider, e.StatusCode, e.Category, e.Message)
	}
	return fmt.Sprintf("%s: %s (%s)", e.Provider, e.Message, e.Category)
}

func (e *ProviderError) Unwrap() error {
	return e.Cause
}

// IsProviderError extracts a *ProviderError from an error chain.
// Returns nil if the error is not a ProviderError.
func IsProviderError(err error) *ProviderError {
	if err == nil {
		return nil
	}
	var pe *ProviderError
	// Check direct type first (most common case).
	if p, ok := err.(*ProviderError); ok {
		return p
	}
	// Check wrapped errors.
	type unwrapper interface{ Unwrap() error }
	if u, ok := err.(unwrapper); ok {
		return IsProviderError(u.Unwrap())
	}
	_ = pe
	return nil
}

// ClassifyHTTPStatus maps an HTTP status code to an ErrorCategory and retryable flag.
func ClassifyHTTPStatus(statusCode int) (ErrorCategory, bool) {
	switch {
	case statusCode == http.StatusTooManyRequests: // 429
		return ErrCategoryRateLimit, true
	case statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden: // 401, 403
		return ErrCategoryAuth, false
	case statusCode >= 500: // 5xx
		return ErrCategoryServerError, true
	case statusCode == http.StatusRequestEntityTooLarge: // 413
		return ErrCategoryContextLength, false
	default:
		return ErrCategoryUnknown, false
	}
}

// ClassifyErrorMessage inspects an error string for known patterns.
// Used as fallback when HTTP status is not available (e.g. OpenAI SDK errors).
func ClassifyErrorMessage(msg string) (ErrorCategory, bool) {
	lower := strings.ToLower(msg)

	// Context length / token limit patterns.
	contextPatterns := []string{
		"max_prompt_tokens_exceeded",
		"context_length_exceeded",
		"maximum context length",
		"max_tokens",
		"token limit",
		"prompt is too long",
	}
	for _, p := range contextPatterns {
		if strings.Contains(lower, p) {
			return ErrCategoryContextLength, false
		}
	}

	// Rate limit patterns.
	rateLimitPatterns := []string{
		"rate_limit",
		"rate limit",
		"too many requests",
		"overloaded",
	}
	for _, p := range rateLimitPatterns {
		if strings.Contains(lower, p) {
			return ErrCategoryRateLimit, true
		}
	}

	// Auth patterns.
	authPatterns := []string{
		"unauthorized",
		"forbidden",
		"invalid api key",
		"not authenticated",
		"api key not configured",
	}
	for _, p := range authPatterns {
		if strings.Contains(lower, p) {
			return ErrCategoryAuth, false
		}
	}

	// Server error patterns — catches errors from providers that embed
	// the error type in the message string (Copilot, OpenAI JSON bodies).
	serverErrorPatterns := []string{
		"server_error",
		"internal_server_error",
		"internal_error",
		"internal server error",
		"status 500",
		"status 502",
		"status 503",
		// Note: "status 529" removed — 529 is Anthropic "Overloaded" which
		// already matches "overloaded" in rateLimitPatterns (checked first).
	}
	for _, p := range serverErrorPatterns {
		if strings.Contains(lower, p) {
			return ErrCategoryServerError, true
		}
	}

	// Timeout patterns.
	timeoutPatterns := []string{
		"timeout",
		"deadline exceeded",
		"context canceled",
	}
	for _, p := range timeoutPatterns {
		if strings.Contains(lower, p) {
			return ErrCategoryTimeout, true
		}
	}

	return ErrCategoryUnknown, false
}

// NewProviderError creates a ProviderError from an HTTP response status.
func NewProviderError(provider string, statusCode int, body string) *ProviderError {
	category, retryable := ClassifyHTTPStatus(statusCode)

	// Override with message-based classification if HTTP status is generic.
	if category == ErrCategoryUnknown {
		if msgCat, msgRetry := ClassifyErrorMessage(body); msgCat != ErrCategoryUnknown {
			category = msgCat
			retryable = msgRetry
		}
	}

	return &ProviderError{
		Provider:   provider,
		StatusCode: statusCode,
		Category:   category,
		Retryable:  retryable,
		Message:    http.StatusText(statusCode),
		Detail:     body,
	}
}

// NewStreamError creates a ProviderError for errors during stream consumption.
func NewStreamError(provider string, err error) *ProviderError {
	msg := err.Error()
	category, retryable := ClassifyErrorMessage(msg)

	if category == ErrCategoryUnknown {
		category = ErrCategoryStream
	}

	return &ProviderError{
		Provider:  provider,
		Category:  category,
		Retryable: retryable,
		Message:   msg,
		Cause:     err,
	}
}

// NewTimeoutError creates a ProviderError for stream idle timeouts.
func NewTimeoutError(provider string, timeout time.Duration) *ProviderError {
	return &ProviderError{
		Provider:  provider,
		Category:  ErrCategoryTimeout,
		Retryable: true,
		Message:   fmt.Sprintf("stream idle timeout (%s without data)", timeout),
	}
}
