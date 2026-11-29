package engine

import (
	"fmt"
	"sync"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// noopBroadcaster — satisfies api.Broadcaster with zero overhead.
// Replaces api.NewSSEHub() in tests that don't assert on SSE events.
// ---------------------------------------------------------------------------

type noopBroadcaster struct{}

func (noopBroadcaster) Broadcast(string, api.SSEEvent) {}

// ---------------------------------------------------------------------------
// memoryCompactionStore — in-memory CompactionStore for compaction tests.
// Avoids creating a real SQLite database per test (~2-5ms each × 26 tests
// in compaction_bugs_test.go alone).
// ---------------------------------------------------------------------------

type memoryCompactionStore struct {
	mu       sync.RWMutex
	messages map[string][]*session.Message // sessionID -> messages
	parts    map[string][]*session.Part    // messageID -> parts
}

func newMemoryCompactionStore() *memoryCompactionStore {
	return &memoryCompactionStore{
		messages: make(map[string][]*session.Message),
		parts:    make(map[string][]*session.Part),
	}
}

func (s *memoryCompactionStore) GetMessages(sessionID string) ([]*session.Message, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	msgs := s.messages[sessionID]
	// Return a copy to avoid mutation.
	out := make([]*session.Message, len(msgs))
	for i, m := range msgs {
		cp := *m
		out[i] = &cp
	}
	return out, nil
}

func (s *memoryCompactionStore) UpdateMessage(m *session.Message) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	msgs := s.messages[m.SessionID]
	for i, existing := range msgs {
		if existing.ID == m.ID {
			msgs[i] = m
			return nil
		}
	}
	return fmt.Errorf("message %s not found", m.ID)
}

func (s *memoryCompactionStore) AddMessage(m *session.Message) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.messages[m.SessionID] = append(s.messages[m.SessionID], m)
	return nil
}

func (s *memoryCompactionStore) AddPart(p *session.Part) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.parts[p.MessageID] = append(s.parts[p.MessageID], p)
	return nil
}

// GetParts returns parts for a given messageID (test-only accessor,
// not part of CompactionStore interface).
func (s *memoryCompactionStore) GetParts(messageID string) []*session.Part {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.parts[messageID]
}
