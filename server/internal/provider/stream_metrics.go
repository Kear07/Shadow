package provider

import (
	"sync"
	"time"
)

// streamMetrics tracks TTFT and inter-token latency during streaming.
// Thread-safe — designed to be used from a single goroutine but safe
// for concurrent reads (e.g. emitting the final usage event).
type streamMetrics struct {
	mu            sync.Mutex
	streamStart   time.Time
	firstTokenAt  time.Time
	lastTokenAt   time.Time
	tokenCount    int
	totalInterval time.Duration
}

// newStreamMetrics creates a metrics tracker anchored to the stream start time.
func newStreamMetrics() *streamMetrics {
	return &streamMetrics{streamStart: time.Now()}
}

// RecordToken records a token arrival. Call this for each text/reasoning delta.
func (m *streamMetrics) RecordToken() {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	if m.tokenCount == 0 {
		m.firstTokenAt = now
	} else {
		m.totalInterval += now.Sub(m.lastTokenAt)
	}
	m.lastTokenAt = now
	m.tokenCount++
}

// TTFT returns the time to first token in milliseconds.
// Returns 0 if no tokens were recorded.
func (m *streamMetrics) TTFT() float64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.tokenCount == 0 {
		return 0
	}
	return float64(m.firstTokenAt.Sub(m.streamStart).Microseconds()) / 1000.0
}

// InterTokenLatencyMS returns the average inter-token latency in milliseconds.
// Returns 0 if fewer than 2 tokens were recorded.
func (m *streamMetrics) InterTokenLatencyMS() float64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.tokenCount < 2 {
		return 0
	}
	return float64(m.totalInterval.Microseconds()) / 1000.0 / float64(m.tokenCount-1)
}
