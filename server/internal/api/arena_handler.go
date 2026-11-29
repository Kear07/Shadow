package api

import (
    "encoding/json"
    "net/http"
    "strings"
    "time"

    "github.com/kear07/ghost-server/internal/provider"
)

type arenaRunRequest struct {
    Prompt  string                 `json:"prompt"`
    System  string                 `json:"system,omitempty"`
    Variant string                 `json:"variant,omitempty"`
    Targets []provider.ArenaTarget `json:"targets"`
}

type arenaContenderResult struct {
    ContenderID string  `json:"contender_id"`
    ProviderID  string  `json:"provider_id"`
    Model       string  `json:"model"`
    Text        string  `json:"text"`
    Reasoning   string  `json:"reasoning,omitempty"`
    Error       string  `json:"error,omitempty"`
    TtftMS      float64 `json:"ttft_ms"`
    DurationMS  float64 `json:"duration_ms"`
}

type arenaRunResponse struct {
    TotalDurationMS float64                `json:"total_duration_ms"`
    Results         []arenaContenderResult `json:"results"`
}

func handleArenaRun(reg *provider.Registry) http.HandlerFunc {
    return func(w http.ResponseWriter, r *http.Request) {
        if r.Method != http.MethodPost {
            http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
            return
        }
        if reg == nil {
            http.Error(w, "provider registry not available", http.StatusServiceUnavailable)
            return
        }

        var req arenaRunRequest
        if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
            http.Error(w, "invalid json payload", http.StatusBadRequest)
            return
        }
        if strings.TrimSpace(req.Prompt) == "" {
            http.Error(w, "prompt is required", http.StatusBadRequest)
            return
        }
        if len(req.Targets) == 0 {
            http.Error(w, "targets is required", http.StatusBadRequest)
            return
        }

        msgs := make([]provider.Message, 0, 2)
        if strings.TrimSpace(req.System) != "" {
            msgs = append(msgs, provider.Message{
                Role:    "system",
                Content: req.System,
            })
        }
        msgs = append(msgs, provider.Message{
            Role:    "user",
            Content: req.Prompt,
        })

        start := time.Now()
        stream, err := provider.RunArena(r.Context(), reg, req.Targets, provider.CompletionRequest{
            Messages: msgs,
            Variant:  req.Variant,
        })
        if err != nil {
            http.Error(w, err.Error(), http.StatusBadRequest)
            return
        }

        acc := make(map[string]*arenaContenderResult, len(req.Targets))
        order := make([]string, 0, len(req.Targets))

        for _, t := range req.Targets {
            id := t.ProviderID + ":" + t.Model
            if _, exists := acc[id]; !exists {
                acc[id] = &arenaContenderResult{
                    ContenderID: id,
                    ProviderID:  t.ProviderID,
                    Model:       t.Model,
                }
                order = append(order, id)
            }
        }

        for ev := range stream.Events {
            res, exists := acc[ev.ContenderID]
            if !exists {
                res = &arenaContenderResult{
                    ContenderID: ev.ContenderID,
                    ProviderID:  ev.ProviderID,
                    Model:       ev.Model,
                }
                acc[ev.ContenderID] = res
                order = append(order, ev.ContenderID)
            }

            switch ev.Event.Type {
            case provider.EventTextDelta:
                res.Text += ev.Event.Text
                if ev.Event.TtftMS > 0 && res.TtftMS == 0 {
                    res.TtftMS = ev.Event.TtftMS
                }
            case provider.EventReasoning:
                res.Reasoning += ev.Event.Text
            case provider.EventError:
                if ev.Event.Error != nil {
                    res.Error = ev.Event.Error.Error()
                }
            case provider.EventFinish, provider.EventUsage:
                if ev.Event.DurationMS > 0 {
                    res.DurationMS = ev.Event.DurationMS
                }
            }
        }

        results := make([]arenaContenderResult, 0, len(order))
        for _, id := range order {
            item := *acc[id]
            if item.DurationMS == 0 {
                item.DurationMS = float64(time.Since(start).Milliseconds())
            }
            results = append(results, item)
        }

        w.Header().Set("Content-Type", "application/json")
        _ = json.NewEncoder(w).Encode(arenaRunResponse{
            TotalDurationMS: float64(time.Since(start).Milliseconds()),
            Results:         results,
        })
    }
}
