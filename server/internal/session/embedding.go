package session

import (
	"encoding/binary"
	"math"
)

// EmbeddingRow is a memory ID with its embedding vector (binary-encoded).
type EmbeddingRow struct {
	ID        string
	Embedding []byte
}

// MemoryRef is a lightweight reference to a memory for backfilling.
type MemoryRef struct {
	ID      string
	Content string
}

// ScoredResult is a memory ID with its cosine similarity score.
type ScoredResult struct {
	ID         string
	Similarity float64
}

// ---------------------------------------------------------------------------
// Vector math — cosine similarity + binary encoding
// ---------------------------------------------------------------------------

// CosineSimilarity computes cosine similarity between two float64 vectors.
// Returns a value between -1 and 1 (1 = identical, 0 = orthogonal, -1 = opposite).
func CosineSimilarity(a, b []float64) float64 {
	if len(a) != len(b) || len(a) == 0 {
		return 0
	}
	var dot, normA, normB float64
	for i := range a {
		dot += a[i] * b[i]
		normA += a[i] * a[i]
		normB += b[i] * b[i]
	}
	denom := math.Sqrt(normA) * math.Sqrt(normB)
	if denom == 0 {
		return 0
	}
	return dot / denom
}

// EncodeEmbedding converts a float64 slice to a compact binary representation
// (little-endian float64). 512 dims * 8 bytes = 4096 bytes per embedding.
func EncodeEmbedding(embedding []float64) []byte {
	buf := make([]byte, len(embedding)*8)
	for i, v := range embedding {
		binary.LittleEndian.PutUint64(buf[i*8:], math.Float64bits(v))
	}
	return buf
}

// DecodeEmbedding converts binary representation back to float64 slice.
func DecodeEmbedding(data []byte) []float64 {
	if len(data) == 0 || len(data)%8 != 0 {
		return nil
	}
	n := len(data) / 8
	vec := make([]float64, n)
	for i := 0; i < n; i++ {
		vec[i] = math.Float64frombits(binary.LittleEndian.Uint64(data[i*8:]))
	}
	return vec
}

// SemanticSearch finds the top-K most similar memories to a query embedding.
// Returns memory IDs sorted by similarity (highest first).
func SemanticSearch(queryEmbedding []float64, rows []EmbeddingRow, topK int) []ScoredResult {
	type scored struct {
		id    string
		score float64
	}

	var results []scored
	for _, row := range rows {
		vec := DecodeEmbedding(row.Embedding)
		if vec == nil {
			continue
		}
		sim := CosineSimilarity(queryEmbedding, vec)
		results = append(results, scored{id: row.ID, score: sim})
	}

	// Sort by score descending
	for i := 0; i < len(results); i++ {
		for j := i + 1; j < len(results); j++ {
			if results[j].score > results[i].score {
				results[i], results[j] = results[j], results[i]
			}
		}
	}

	if topK > len(results) {
		topK = len(results)
	}

	out := make([]ScoredResult, topK)
	for i := 0; i < topK; i++ {
		out[i] = ScoredResult{ID: results[i].id, Similarity: results[i].score}
	}
	return out
}
