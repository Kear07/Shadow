package api

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"

	"github.com/kear07/ghost-server/internal/heartbeat"
)

// handleGetHeartbeatStatus retorna o status atual do heartbeat.
//
//	@Summary      Retorna status do heartbeat
//	@Description  Retorna config do heartbeat, última execução e próxima execução agendada.
//	@Tags         Heartbeat
//	@Produce      json
//	@Success      200  {object} heartbeat.HeartbeatStatus
//	@Router       /heartbeat/status [get]
func handleGetHeartbeatStatus(scheduler *heartbeat.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status := scheduler.Status()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(status)
	}
}

// handleRunHeartbeat dispara uma execução manual do heartbeat.
//
//	@Summary      Executa heartbeat agora
//	@Description  Dispara uma execução imediata do heartbeat e retorna o resultado.
//	@Tags         Heartbeat
//	@Produce      json
//	@Success      200  {object} heartbeat.HeartbeatRun
//	@Router       /heartbeat/run [post]
func handleRunHeartbeat(scheduler *heartbeat.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		run := scheduler.RunNow(r.Context())
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(run)
	}
}

// handleGetHeartbeatHistory retorna o histórico recente de execuções do heartbeat.
//
//	@Summary      Retorna histórico do heartbeat
//	@Description  Retorna as últimas N execuções do heartbeat (padrão 20, máx 100).
//	@Tags         Heartbeat
//	@Produce      json
//	@Param        limit  query  int  false  "Número de entradas a retornar"  default(20)
//	@Success      200  {array} heartbeat.HeartbeatRun
//	@Router       /heartbeat/history [get]
func handleGetHeartbeatHistory(scheduler *heartbeat.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		limit := 20
		if l := r.URL.Query().Get("limit"); l != "" {
			if n, err := strconv.Atoi(l); err == nil && n > 0 {
				limit = n
			}
		}

		history := scheduler.History(limit)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(history)
	}
}

// handlePutHeartbeatChecklist substitui o checklist inteiro do HEARTBEAT.md.
//
//	@Summary      Atualiza checklist
//	@Description  Substitui o HEARTBEAT.md com os itens de checklist fornecidos.
//	@Tags         Heartbeat
//	@Accept       json
//	@Produce      json
//	@Param        body  body  []heartbeat.ChecklistItem  true  "Itens da checklist"
//	@Success      200  {object} heartbeat.HeartbeatStatus
//	@Failure      400  {object} map[string]string
//	@Router       /heartbeat/checklist [put]
func handlePutHeartbeatChecklist(scheduler *heartbeat.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(io.LimitReader(r.Body, 64*1024))
		if err != nil {
			http.Error(w, `{"error":"failed to read body"}`, http.StatusBadRequest)
			return
		}
		defer r.Body.Close()

		var items []heartbeat.ChecklistItem
		err = json.Unmarshal(body, &items)
		if err != nil {
			http.Error(w, `{"error":"invalid JSON"}`, http.StatusBadRequest)
			return
		}

		err = scheduler.WriteChecklist(items)
		if err != nil {
			http.Error(w, `{"error":"failed to write checklist"}`, http.StatusInternalServerError)
			return
		}

		// Retorna status atualizado pro caller
		status := scheduler.Status()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(status)
	}
}
