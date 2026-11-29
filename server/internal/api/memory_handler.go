package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// ── response types ──────────────────────────────────────────────────────────

type memoryResponse struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	Content   string `json:"content"`
	Tags      string `json:"tags,omitempty"`
	SessionID string `json:"sessionID,omitempty"`
	CreatedAt int64  `json:"createdAt"`
}

type memoryTypesResponse struct {
	Types map[string]int `json:"types"`
	Total int            `json:"total"`
}

type memoryContextResponse struct {
	Context string `json:"context"`
	Count   int    `json:"count"`
}

type memoryResetResponse struct {
	Deleted int64  `json:"deleted"`
	Status  string `json:"status"`
}

// memoryPageResponse é a resposta paginada de memórias.
type memoryPageResponse struct {
	Items  []memoryResponse `json:"items"`
	Total  int              `json:"total"`
	Offset int              `json:"offset"`
	Limit  int              `json:"limit"`
}

// memoryExportResponse é o formato de exportação de memórias.
type memoryExportResponse struct {
	Version    int              `json:"version"`
	ExportedAt string           `json:"exportedAt"`
	Count      int              `json:"count"`
	Memories   []memoryResponse `json:"memories"`
}

// memoryImportRequest é o body de importação de memórias.
type memoryImportRequest struct {
	Memories []importMemoryItem `json:"memories"`
}

// importMemoryItem representa uma memória individual no import.
type importMemoryItem struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	Content   string `json:"content"`
	Tags      string `json:"tags"`
	SessionID string `json:"sessionID"`
	CreatedAt int64  `json:"createdAt"`
}

// memoryImportResponse é a resposta da importação de memórias.
type memoryImportResponse struct {
	Imported int    `json:"imported"`
	Total    int    `json:"total"`
	Status   string `json:"status"`
}

// ── request types (para swagger docs) ──────────────────────────────────────

func memoryToResponse(m *session.Memory) memoryResponse {
	return memoryResponse{
		ID:        m.ID,
		Type:      m.Type,
		Content:   m.Content,
		Tags:      m.Tags,
		SessionID: m.SessionID,
		CreatedAt: m.CreatedAt.UnixMilli(),
	}
}

// ── handlers ────────────────────────────────────────────────────────────────

// handleListMemories trata GET /memory
//
//	@Summary		Listar memórias (paginado)
//	@Description	Retorna uma página de memórias persistentes, opcionalmente filtradas por tipo.
//	@Tags			Memory
//	@Produce		json
//	@Param			type	query		string	false	"Filtrar por tipo (fact, decision, preference, observation)"
//	@Param			limit	query		int		false	"Máximo de resultados por página"	default(15)
//	@Param			offset	query		int		false	"Offset para paginação"				default(0)
//	@Success		200		{object}	memoryPageResponse
//	@Failure		500		{object}	object{error=string}
//	@Router			/memory [get]
func handleListMemories(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		memType := r.URL.Query().Get("type")
		limit := parseIntParam(r.URL.Query().Get("limit"), 15)
		offset := parseOffsetParam(r.URL.Query().Get("offset"), 0)

		page, err := store.ListMemoriesPage(memType, limit, offset)
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		items := make([]memoryResponse, 0, len(page.Items))
		for _, m := range page.Items {
			items = append(items, memoryToResponse(m))
		}

		writeJSON(w, http.StatusOK, memoryPageResponse{
			Items:  items,
			Total:  page.Total,
			Offset: page.Offset,
			Limit:  page.Limit,
		})
	}
}

// handleSearchMemories trata GET /memory/search
//
//	@Summary		Buscar memórias (paginado)
//	@Description	Busca memórias por palavra-chave, opcionalmente filtradas por tipo, com paginação.
//	@Tags			Memory
//	@Produce		json
//	@Param			q		query		string	true	"Termo de busca"
//	@Param			type	query		string	false	"Filtrar por tipo (fact, decision, preference, observation)"
//	@Param			limit	query		int		false	"Máximo de resultados por página"	default(15)
//	@Param			offset	query		int		false	"Offset para paginação"				default(0)
//	@Success		200		{object}	memoryPageResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Router			/memory/search [get]
func handleSearchMemories(store MemoryStore, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := strings.TrimSpace(r.URL.Query().Get("q"))
		if query == "" {
			respondError(w, http.StatusBadRequest, "parâmetro 'q' é obrigatório")
			return
		}

		memType := r.URL.Query().Get("type")
		limit := parseIntParam(r.URL.Query().Get("limit"), 15)
		offset := parseOffsetParam(r.URL.Query().Get("offset"), 0)

		page, err := store.SearchMemoriesPage(query, memType, limit, offset)
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		items := make([]memoryResponse, 0, len(page.Items))
		for _, m := range page.Items {
			items = append(items, memoryToResponse(m))
		}

		if tc != nil {
			attrs := map[string]string{
				"results":      fmt.Sprintf("%d", len(items)),
				"query_length": fmt.Sprintf("%d", len(query)),
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventMemorySearched,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: attrs,
			})
			tc.Count("feature.memory.search", 1, attrs)
		}

		writeJSON(w, http.StatusOK, memoryPageResponse{
			Items:  items,
			Total:  page.Total,
			Offset: page.Offset,
			Limit:  page.Limit,
		})
	}
}

// handleGetMemoryTypes trata GET /memory/types
//
//	@Summary		Contagem de memórias por tipo
//	@Description	Retorna a contagem de memórias agrupadas por tipo e o total.
//	@Tags			Memory
//	@Produce		json
//	@Success		200	{object}	memoryTypesResponse
//	@Failure		500	{object}	object{error=string}
//	@Router			/memory/types [get]
func handleGetMemoryTypes(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		counts, err := store.CountMemoriesByType()
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		total := 0
		for _, c := range counts {
			total += c
		}

		writeJSON(w, http.StatusOK, memoryTypesResponse{
			Types: counts,
			Total: total,
		})
	}
}

// handleGetMemoryContext trata GET /memory/context
// Retorna o bloco formatado que é auto-injetado no system prompt.
//
//	@Summary		Bloco de contexto de memórias
//	@Description	Retorna o bloco <long-term-memory> formatado que é injetado no system prompt.
//	@Tags			Memory
//	@Produce		json
//	@Success		200	{object}	memoryContextResponse
//	@Failure		500	{object}	object{error=string}
//	@Router			/memory/context [get]
func handleGetMemoryContext(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		memories, err := store.GetRecentMemories(30)
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		if len(memories) == 0 {
			writeJSON(w, http.StatusOK, memoryContextResponse{
				Context: "",
				Count:   0,
			})
			return
		}

		var sb strings.Builder
		sb.WriteString("<long-term-memory>\n")
		sb.WriteString("Below are persistent memories from previous sessions. Use them for context continuity.\n")
		sb.WriteString("You can save new memories with the memory_save tool, search with memory_search, and list with memory_list.\n\n")

		for _, m := range memories {
			date := m.CreatedAt.Format("2006-01-02")
			tags := ""
			if m.Tags != "" {
				tags = " [" + m.Tags + "]"
			}
			fmt.Fprintf(&sb, "- (%s) %s%s: %s\n", m.Type, date, tags, m.Content)
		}

		sb.WriteString("</long-term-memory>")

		writeJSON(w, http.StatusOK, memoryContextResponse{
			Context: sb.String(),
			Count:   len(memories),
		})
	}
}

// handleCreateMemory trata POST /memory
//
//	@Summary		Criar memória
//	@Description	Salva uma nova entrada de memória persistente.
//	@Tags			Memory
//	@Accept			json
//	@Produce		json
//	@Param			body	body		createMemoryRequest	true	"Memory to create"
//	@Success		201		{object}	memoryResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Router			/memory [post]
func handleCreateMemory(store MemoryStore, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Type      string `json:"type"`
			Content   string `json:"content"`
			Tags      string `json:"tags"`
			SessionID string `json:"sessionID"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		if body.Content == "" {
			respondError(w, http.StatusBadRequest, "missing required field 'content'")
			return
		}

		memType := body.Type
		if memType == "" {
			memType = memoryObservation
		}

		m := &session.Memory{
			ID:        uuid.New().String(),
			Type:      memType,
			Content:   body.Content,
			Tags:      body.Tags,
			SessionID: body.SessionID,
			CreatedAt: time.Now().UTC(),
		}

		if err := store.SaveMemory(m); err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventMemoryCreated,
				Severity: telemetry.SeverityInfo,
				Module:   "api",
				Attributes: map[string]string{"type": memType},
			})
			tc.Count("feature.memory.create", 1, map[string]string{"type": memType})
		}

		writeJSON(w, http.StatusCreated, memoryToResponse(m))
	}
}

// handleDeleteMemory trata DELETE /memory/{id}
//
//	@Summary		Deletar memória
//	@Description	Deleta uma entrada de memória por ID.
//	@Tags			Memory
//	@Produce		json
//	@Param			id	path		string	true	"Memory ID"
//	@Success		200	{object}	object{status=string}
//	@Failure		400	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Router			/memory/{id} [delete]
func handleDeleteMemory(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			respondError(w, http.StatusBadRequest, "missing memory id")
			return
		}

		if err := store.DeleteMemory(id); err != nil {
			respondError(w, http.StatusNotFound, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleResetMemories trata DELETE /memory
//
//	@Summary		Resetar todas as memórias
//	@Description	Deleta todas as memórias persistentes e retorna a contagem de exclusões.
//	@Tags			Memory
//	@Produce		json
//	@Success		200	{object}	memoryResetResponse
//	@Failure		500	{object}	object{error=string}
//	@Router			/memory [delete]
func handleResetMemories(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		deleted, err := store.ResetMemories()
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, memoryResetResponse{
			Deleted: deleted,
			Status:  "ok",
		})
	}
}

// ── helpers ─────────────────────────────────────────────────────────────────

func parseIntParam(s string, fallback int) int {
	if s == "" {
		return fallback
	}
	v, err := strconv.Atoi(s)
	if err != nil || v <= 0 {
		return fallback
	}
	return v
}

// parseOffsetParam converte o parâmetro de offset (aceita 0 como válido).
func parseOffsetParam(s string, fallback int) int {
	if s == "" {
		return fallback
	}
	v, err := strconv.Atoi(s)
	if err != nil || v < 0 {
		return fallback
	}
	return v
}

// ── export / import ────────────────────────────────────────────────────────

// handleExportMemories trata GET /memory/export
//
//	@Summary		Exportar memórias
//	@Description	Retorna todas as memórias em formato JSON para backup/exportação.
//	@Tags			Memory
//	@Produce		json
//	@Success		200	{object}	memoryExportResponse
//	@Failure		500	{object}	object{error=string}
//	@Router			/memory/export [get]
func handleExportMemories(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		memories, err := store.GetAllMemories()
		if err != nil {
			respondError(w, http.StatusInternalServerError, "erro ao exportar memórias")
			return
		}

		items := make([]memoryResponse, 0, len(memories))
		for _, m := range memories {
			items = append(items, memoryToResponse(m))
		}

		writeJSON(w, http.StatusOK, memoryExportResponse{
			Version:    1,
			ExportedAt: time.Now().UTC().Format(time.RFC3339),
			Count:      len(items),
			Memories:   items,
		})
	}
}

// handleImportMemories trata POST /memory/import
//
//	@Summary		Importar memórias
//	@Description	Importa memórias a partir de JSON (merge, não substitui existentes).
//	@Tags			Memory
//	@Accept			json
//	@Produce		json
//	@Param			body	body		memoryImportRequest	true	"Memórias para importar"
//	@Success		200		{object}	memoryImportResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Router			/memory/import [post]
func handleImportMemories(store MemoryStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Limitar tamanho do body a 10MB para evitar DoS
		const maxImportSize = 10 << 20 // 10MB
		r.Body = http.MaxBytesReader(w, r.Body, maxImportSize)

		var body memoryImportRequest
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			respondError(w, http.StatusBadRequest, "corpo da requisição inválido")
			return
		}

		if len(body.Memories) == 0 {
			respondError(w, http.StatusBadRequest, "nenhuma memória para importar")
			return
		}

		// Converter para session.Memory
		memories := make([]*session.Memory, 0, len(body.Memories))
		for _, item := range body.Memories {
			if item.Content == "" {
				continue
			}
			memType := item.Type
			if memType == "" {
				memType = memoryObservation
			}
			m := &session.Memory{
				ID:        item.ID,
				Type:      memType,
				Content:   item.Content,
				Tags:      item.Tags,
				SessionID: item.SessionID,
			}
			if item.CreatedAt > 0 {
				m.CreatedAt = time.UnixMilli(item.CreatedAt)
			} else {
				m.CreatedAt = time.Now().UTC()
			}
			// Gerar ID se não informado
			if m.ID == "" {
				m.ID = uuid.New().String()
			}
			memories = append(memories, m)
		}

		imported, err := store.BulkSaveMemories(memories)
		if err != nil {
			respondError(w, http.StatusInternalServerError, "erro ao importar memórias")
			return
		}

		writeJSON(w, http.StatusOK, memoryImportResponse{
			Imported: imported,
			Total:    len(body.Memories),
			Status:   "ok",
		})
	}
}
