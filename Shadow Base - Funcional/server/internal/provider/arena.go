package provider

import (
	"context"
	"fmt"
	"sync"
	"time"
)

// ArenaTarget defines one competitor in a parallel Godmode Arena run.
type ArenaTarget struct {
	ProviderID string
	Model      string
}

// ArenaEvent wraps a StreamEvent with the specific arena contender identifier.
type ArenaEvent struct {
	ContenderID string
	ProviderID  string
	Model       string
	Event       StreamEvent
}

// ArenaStream delivers merged streaming events from all parallel contenders.
type ArenaStream struct {
	Events <-chan ArenaEvent
}

// RunArena executes req concurrently across all targets using the given Registry.
func RunArena(ctx context.Context, reg *Registry, targets []ArenaTarget, req CompletionRequest) (*ArenaStream, error) {
	if reg == nil {
		return nil, fmt.Errorf("arena: registry is nil")
	}
	if len(targets) == 0 {
		return nil, fmt.Errorf("arena: at least one target is required")
	}

	out := make(chan ArenaEvent, len(targets)*16)
	var wg sync.WaitGroup

	for _, target := range targets {
		prov, ok := reg.Get(target.ProviderID)
		if !ok || prov == nil {
			out <- ArenaEvent{
				ContenderID: target.ProviderID + ":" + target.Model,
				ProviderID:  target.ProviderID,
				Model:       target.Model,
				Event: StreamEvent{
					Type:      EventError,
					Error:     fmt.Errorf("arena: provider %q not registered", target.ProviderID),
					ModelUsed: target.Model,
				},
			}
			continue
		}

		wg.Add(1)
		go func(t ArenaTarget, p Provider) {
			defer wg.Done()

			contenderID := t.ProviderID + ":" + t.Model
			subReq := req
			subReq.Model = t.Model
			start := time.Now()

			stream, err := p.Complete(ctx, subReq)
			if err != nil {
				select {
				case out <- ArenaEvent{
					ContenderID: contenderID,
					ProviderID:  t.ProviderID,
					Model:       t.Model,
					Event: StreamEvent{
						Type:       EventError,
						Error:      err,
						DurationMS: float64(time.Since(start).Milliseconds()),
						ModelUsed:  t.Model,
					},
				}:
				case <-ctx.Done():
				}
				return
			}

			for ev := range stream.Events {
				if ev.ModelUsed == "" {
					ev.ModelUsed = t.Model
				}
				if ev.DurationMS == 0 && (ev.Type == EventFinish || ev.Type == EventUsage) {
					ev.DurationMS = float64(time.Since(start).Milliseconds())
				}
				select {
				case out <- ArenaEvent{
					ContenderID: contenderID,
					ProviderID:  t.ProviderID,
					Model:       t.Model,
					Event:       ev,
				}:
				case <-ctx.Done():
					return
				}
			}
		}(target, prov)
	}

	go func() {
		wg.Wait()
		close(out)
	}()

	return &ArenaStream{Events: out}, nil
}