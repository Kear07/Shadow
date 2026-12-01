package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/engine"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/plugin"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
	"github.com/kear07/ghost-server/internal/workflow"
)

type pluginRegistryAdapter struct {
	cache *plugin.RegistryCache
}

func (a *pluginRegistryAdapter) GetByID(id string) *tool.PluginInfo {
	rp := a.cache.GetByID(id)
	if rp == nil {
		return nil
	}
	return &tool.PluginInfo{
		ID:          rp.ID,
		Name:        rp.Name,
		Version:     rp.Version,
		Description: rp.Description,
		Author:      rp.Author,
		DownloadURL: rp.DownloadURL,
	}
}

func (a *pluginRegistryAdapter) InstalledPluginIDs() map[string]bool {
	return a.cache.InstalledPluginIDs()
}

// enginePluginAdapter adapts plugin.RegistryCache to engine.PluginRegistryReader.
type enginePluginAdapter struct {
	cache *plugin.RegistryCache
}

func (a *enginePluginAdapter) GetAvailablePlugins() []engine.AvailablePlugin {
	available := a.cache.GetAvailable()
	out := make([]engine.AvailablePlugin, len(available))
	for i, p := range available {
		out[i] = engine.AvailablePlugin{
			ID:          p.ID,
			Name:        p.Name,
			Description: p.Description,
			Keywords:    p.Keywords,
		}
	}
	return out
}

// skillRegistryAdapter adapts skills.RegistryCache to tool.SkillRegistry.
type skillRegistryAdapter struct {
	cache *skills.RegistryCache
}

// skillContentAdapter adapts skills.Manager to tool.SkillContentProvider.
type skillContentAdapter struct {
	mgr *skills.Manager
}

func (a *skillContentAdapter) FindSkillContent(query string) (string, string, string, bool) {
	return a.mgr.FindSkillContent(query)
}

func (a *skillRegistryAdapter) GetByID(id string) *tool.SkillInfo {
	rs := a.cache.GetByID(id)
	if rs == nil {
		return nil
	}
	return &tool.SkillInfo{
		ID:          rs.ID,
		Name:        rs.Name,
		Version:     rs.Version,
		Description: rs.Description,
		Author:      rs.Author,
		Category:    rs.Category,
		DownloadURL: rs.DownloadURL,
	}
}

func (a *skillRegistryAdapter) InstalledSkillSlugs() map[string]bool {
	return a.cache.InstalledSkillSlugs()
}

// engineSkillAdapter adapts skills.RegistryCache to engine.SkillRegistryReader.
type engineSkillAdapter struct {
	cache *skills.RegistryCache
}

func (a *engineSkillAdapter) GetAvailableSkills() []engine.AvailableSkill {
	available := a.cache.GetAvailable()
	out := make([]engine.AvailableSkill, len(available))
	for i, s := range available {
		out[i] = engine.AvailableSkill{
			ID:          s.ID,
			Name:        s.Name,
			Description: s.Description,
			Keywords:    s.Keywords,
		}
	}
	return out
}

// agentLookupAdapter adapts session.Store to tool.AgentLookup.
type agentLookupAdapter struct {
	store session.Store
}

func (a *agentLookupAdapter) GetAgent(id string) (*tool.AgentInfo, error) {
	ag, err := a.store.GetAgent(id)
	if err != nil {
		return nil, err
	}
	return &tool.AgentInfo{
		ID:         ag.ID,
		Name:       ag.Name,
		Role:       ag.Role,
		Emoji:      ag.Emoji,
		Avatar:     ag.Avatar,
		Tone:       ag.Tone,
		Behavior:   ag.Behavior,
		SkillSlugs: ag.SkillSlugs,
		Metadata:   ag.Metadata,
	}, nil
}

func (a *agentLookupAdapter) ListAgents() ([]tool.AgentInfo, error) {
	agents, err := a.store.ListAgents(false) // exclude archived
	if err != nil {
		return nil, err
	}
	out := make([]tool.AgentInfo, len(agents))
	for i, ag := range agents {
		out[i] = tool.AgentInfo{
			ID:         ag.ID,
			Name:       ag.Name,
			Role:       ag.Role,
			Emoji:      ag.Emoji,
			Avatar:     ag.Avatar,
			Tone:       ag.Tone,
			Behavior:   ag.Behavior,
			SkillSlugs: ag.SkillSlugs,
			Metadata:   ag.Metadata,
		}
	}
	return out, nil
}

// delegateSessionAdapter implements tool.DelegateSessionRunner.
// Creates an independent session in the target agent and prompts it.
type delegateSessionAdapter struct {
	store  session.Store
	engine *engine.Engine
}

func (a *delegateSessionAdapter) CreateAgentSessionAndPrompt(
	ctx context.Context,
	agentID, title, prompt, directory, providerID, modelID string,
) (string, error) {
	// 1. Verify agent exists and get its config.
	ag, err := a.store.GetAgent(agentID)
	if err != nil {
		return "", fmt.Errorf("agent %q not found: %w", agentID, err)
	}

	// 2. Build legacy agent config for backward compatibility (Path 2 fallback).
	agentCfg := map[string]interface{}{
		"id":       ag.ID,
		"name":     ag.Name,
		"role":     ag.Role,
		"emoji":    ag.Emoji,
		"tone":     ag.Tone,
		"behavior": ag.Behavior,
	}
	if len(ag.SkillSlugs) > 0 {
		agentCfg["skillSlugs"] = ag.SkillSlugs
	}
	cfgJSON, _ := json.Marshal(agentCfg)

	// 3. Create a new session linked to the agent (NO parent — independent session).
	now := time.Now().UTC()
	sess := &session.Session{
		ID:          uuid.New().String(),
		Title:       title,
		AgentConfig: string(cfgJSON),
		ProviderID:  providerID,
		ModelID:     modelID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	if err := a.store.CreateAgentSession(sess, agentID, "primary"); err != nil {
		return "", fmt.Errorf("create agent session: %w", err)
	}

	// 4. Build the prompt request body (same shape as frontend POST /session/{id}/prompt_async).
	promptBody, _ := json.Marshal(map[string]interface{}{
		"parts": []map[string]interface{}{
			{"type": "text", "text": prompt},
		},
		"model": map[string]string{
			"providerID": providerID,
			"modelID":    modelID,
		},
	})

	// 5. Fire and forget — engine.PromptRaw runs in a goroutine internally.
	// CRITICAL: use context.Background(), NOT the caller's ctx.
	// The delegated session is independent — it must NOT be cancelled when the
	// parent session/tool finishes. The caller's ctx comes from the delegate tool's
	// Execute(), which is tied to the parent session's agentic loop.
	if err := a.engine.PromptRaw(context.Background(), sess.ID, directory, json.RawMessage(promptBody)); err != nil { // background ctx intentional — delegate session outlives parent
		return sess.ID, fmt.Errorf("prompt session: %w", err)
	}

	return sess.ID, nil
}

// loadEnvFileIfSet loads a .env file if SHADOW_ENV_FILE is set (dev only).
// Does NOT override existing env vars — process env always wins.
func loadEnvFileIfSet() {
	envFile := os.Getenv("SHADOW_ENV_FILE")
	if envFile == "" {
		return
	}
	telemetry.LoadEnvFile(envFile)
	slog.Info("loaded env file", "path", envFile)
}


// heartbeatTelemetryAdapter adapts telemetry.Collector to heartbeat.TelemetryTracker.
type heartbeatTelemetryAdapter struct {
	c *telemetry.Collector
}

func (a *heartbeatTelemetryAdapter) TrackHeartbeat(event string, attrs map[string]string) {
	a.c.TrackLog(telemetry.LogEvent{
		Message:    event,
		Severity:   telemetry.SeverityInfo,
		Module:     "heartbeat",
		Attributes: attrs,
	})
}

func (a *heartbeatTelemetryAdapter) CountHeartbeat(metric string, value float64, attrs map[string]string) {
	a.c.Count(metric, value, attrs)
}

// heartbeatFlagAdapter adapts flags.Manager to heartbeat.FlagChecker.
type heartbeatFlagAdapter struct {
	m *flags.Manager
}

func (a *heartbeatFlagAdapter) IsEnabled(name string) bool {
	return a.m.IsEnabled(flags.FlagName(name))
}

// workflowSessionAdapter adapts session.Store to workflow.SessionCreator.
type workflowSessionAdapter struct {
	store session.Store
}

func (a *workflowSessionAdapter) CreateSession(s *session.Session) error {
	return a.store.CreateSession(s)
}

func (a *workflowSessionAdapter) CreateAgentSession(sess *session.Session, agentID, role string) error {
	return a.store.CreateAgentSession(sess, agentID, role)
}

func (a *workflowSessionAdapter) GetAgent(id string) (*session.Agent, error) {
	return a.store.GetAgent(id)
}

func (a *workflowSessionAdapter) GetMessages(sessionID string) ([]*session.Message, error) {
	return a.store.GetMessages(sessionID)
}

func (a *workflowSessionAdapter) GetParts(messageID string) ([]*session.Part, error) {
	return a.store.GetParts(messageID)
}

// workflowBroadcastAdapter adapts api.SSEHub to workflow.Broadcaster.
type workflowBroadcastAdapter struct {
	hub *api.SSEHub
	dir string
}

func (a *workflowBroadcastAdapter) BroadcastEvent(directory, eventType string, properties map[string]any) {
	a.hub.Broadcast(directory, api.SSEEvent{
		Type:       eventType,
		Properties: properties,
	})
}

// workflowMemoryAdapter adapts session.Store to workflow.MemoryStore.
type workflowMemoryAdapter struct {
	store session.Store
}

func (a *workflowMemoryAdapter) SaveMemory(sessionID, memType, content, tags string) error {
	return a.store.SaveMemory(&session.Memory{
		ID:        fmt.Sprintf("mem_%d", time.Now().UnixNano()),
		Type:      memType,
		Content:   content,
		Tags:      tags,
		SessionID: sessionID,
		CreatedAt: time.Now().UTC(),
	})
}

func (a *workflowMemoryAdapter) SearchMemories(query, memType string, limit int) ([]workflow.MemoryEntry, error) {
	mems, err := a.store.SearchMemories(query, memType, limit)
	if err != nil {
		return nil, err
	}
	entries := make([]workflow.MemoryEntry, len(mems))
	for i, m := range mems {
		entries[i] = workflow.MemoryEntry{Content: m.Content, Type: m.Type, Tags: m.Tags}
	}
	return entries, nil
}

// defaultDir returns the default data directory (~/.shadow/).
func defaultDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(".", ".shadow")
	}
	return filepath.Join(home, ".shadow")
}
