package api

import "sync"

// RingBuffer é um buffer circular thread-safe com capacidade fixa.
// Quando cheio, sobrescreve os eventos mais antigos (FIFO).
// Usado pelo SSEHub pra armazenar os últimos N eventos pra replay no reconnect.
type RingBuffer struct {
	mu    sync.RWMutex
	items []SSEEvent
	head  int  // próxima posição de escrita
	size  int  // quantos itens válidos existem (≤ cap)
	cap   int  // capacidade total
}

// NewRingBuffer cria um ring buffer com a capacidade informada.
func NewRingBuffer(capacity int) *RingBuffer {
	if capacity <= 0 {
		capacity = 512
	}
	return &RingBuffer{
		items: make([]SSEEvent, capacity),
		cap:   capacity,
	}
}

// Push adiciona um evento ao buffer. Se cheio, sobrescreve o mais antigo.
func (rb *RingBuffer) Push(event SSEEvent) {
	rb.mu.Lock()
	defer rb.mu.Unlock()

	rb.items[rb.head] = event
	rb.head = (rb.head + 1) % rb.cap
	if rb.size < rb.cap {
		rb.size++
	}
}

// Since retorna todos os eventos com ID estritamente maior que afterID.
// Os eventos são retornados em ordem cronológica (mais antigo primeiro).
// Se afterID for 0, retorna todos os eventos no buffer.
func (rb *RingBuffer) Since(afterID uint64) []SSEEvent {
	rb.mu.RLock()
	defer rb.mu.RUnlock()

	if rb.size == 0 {
		return nil
	}

	// Calcular posição de início de leitura (o item mais antigo)
	start := 0
	if rb.size == rb.cap {
		start = rb.head // head aponta pro mais antigo quando buffer está cheio
	}

	result := make([]SSEEvent, 0, rb.size)
	for i := 0; i < rb.size; i++ {
		idx := (start + i) % rb.cap
		if rb.items[idx].ID > afterID {
			result = append(result, rb.items[idx])
		}
	}
	return result
}

// Len retorna o número de eventos armazenados.
func (rb *RingBuffer) Len() int {
	rb.mu.RLock()
	defer rb.mu.RUnlock()
	return rb.size
}

// Cap retorna a capacidade do buffer.
func (rb *RingBuffer) Cap() int {
	return rb.cap
}
