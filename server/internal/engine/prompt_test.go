package engine

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// Tests for agentSummary
// ---------------------------------------------------------------------------

func TestAgentSummaryEmpty(t *testing.T) {
	if got := agentSummary("", 100); got != "" {
		t.Errorf("expected empty, got %q", got)
	}
}

func TestAgentSummarySkipsHeaders(t *testing.T) {
	behavior := "# Objetivo\n## Sub-heading\n---\nActual summary line"
	got := agentSummary(behavior, 100)
	if got != "Actual summary line" {
		t.Errorf("expected 'Actual summary line', got %q", got)
	}
}

func TestAgentSummaryStripsListMarkers(t *testing.T) {
	behavior := "- First bullet point"
	got := agentSummary(behavior, 100)
	if got != "First bullet point" {
		t.Errorf("expected 'First bullet point', got %q", got)
	}

	behavior = "* Asterisk item"
	got = agentSummary(behavior, 100)
	if got != "Asterisk item" {
		t.Errorf("expected 'Asterisk item', got %q", got)
	}
}

func TestAgentSummaryTruncatesLongLine(t *testing.T) {
	behavior := "This is a very long line that should be truncated at the specified maximum length boundary"
	got := agentSummary(behavior, 20)
	if got != "This is a very long …" {
		t.Errorf("expected truncated string, got %q", got)
	}
}

func TestAgentSummaryUTF8Safe(t *testing.T) {
	// Portuguese text with multi-byte characters
	behavior := "Especialista em análise de código e revisão de segurança"
	got := agentSummary(behavior, 30)

	// Should truncate at rune boundary, not byte boundary
	if len([]rune(got)) > 31 { // 30 runes + "…"
		t.Errorf("truncation exceeded max runes: %q (len=%d runes)", got, len([]rune(got)))
	}
	// Must end with ellipsis since original is longer than 30 runes
	if !strings.HasSuffix(got, "…") {
		t.Errorf("expected ellipsis suffix, got %q", got)
	}
	// Verify no broken UTF-8
	for i, r := range got {
		if r == '\uFFFD' {
			t.Errorf("invalid UTF-8 replacement character at position %d in %q", i, got)
		}
	}
}

func TestAgentSummaryExactMaxLen(t *testing.T) {
	behavior := "Exactly ten"
	got := agentSummary(behavior, 11) // len("Exactly ten") == 11
	if got != "Exactly ten" {
		t.Errorf("expected 'Exactly ten', got %q", got)
	}
}

func TestAgentSummaryOnlyHeaders(t *testing.T) {
	behavior := "# Title\n## Subtitle\n---\n\n"
	got := agentSummary(behavior, 100)
	if got != "" {
		t.Errorf("expected empty for headers-only, got %q", got)
	}
}

func TestAgentSummaryFirstContentLine(t *testing.T) {
	behavior := "\n\n# Heading\n\nThis is the actual content\nThis should be ignored"
	got := agentSummary(behavior, 100)
	if got != "This is the actual content" {
		t.Errorf("expected first content line, got %q", got)
	}
}

// ---------------------------------------------------------------------------
// Tests for buildAvailableAgentsContext
// ---------------------------------------------------------------------------

func TestBuildAvailableAgentsContextNoAgents(t *testing.T) {
	prov := &mockProvider{
		id:     "test-prov",
		models: nil,
	}
	eng, _, store := newTestEngine(t, prov)
	_ = store

	got := eng.buildAvailableAgentsContext()
	if got != "" {
		t.Errorf("expected empty for no agents, got %q", got)
	}
}

func TestBuildAvailableAgentsContextWithAgents(t *testing.T) {
	prov := &mockProvider{
		id:     "test-prov",
		models: nil,
	}
	eng, _, store := newTestEngine(t, prov)

	// Create test agents
	agent1 := &session.Agent{
		ID:       "agent-1",
		Name:     "Code Reviewer",
		Role:     "reviewer",
		Behavior: "# Objetivo\nRevisar código com foco em segurança",
	}
	agent2 := &session.Agent{
		ID:       "agent-2",
		Name:     "Writer",
		Role:     "",
		Behavior: "Escrever documentação técnica clara",
	}
	if err := store.CreateAgent(agent1); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}
	if err := store.CreateAgent(agent2); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	got := eng.buildAvailableAgentsContext()

	if !strings.Contains(got, "<available-agents>") {
		t.Error("missing <available-agents> opening tag")
	}
	if !strings.Contains(got, "</available-agents>") {
		t.Error("missing </available-agents> closing tag")
	}
	if !strings.Contains(got, "**Code Reviewer** (reviewer)") {
		t.Error("missing agent1 name and role")
	}
	if !strings.Contains(got, "id: `agent-1`") {
		t.Error("missing agent1 id")
	}
	if !strings.Contains(got, "**Writer**") {
		t.Error("missing agent2 name")
	}
	// Agent2 has no role — should not have parentheses
	if strings.Contains(got, "**Writer** (") {
		t.Error("agent2 should not have role parentheses")
	}
	if !strings.Contains(got, "Revisar código com foco em segurança") {
		t.Error("missing agent1 behavior summary")
	}
	if !strings.Contains(got, "Escrever documentação técnica clara") {
		t.Error("missing agent2 behavior summary")
	}
}

func TestBuildAvailableAgentsContextExcludesArchived(t *testing.T) {
	prov := &mockProvider{
		id:     "test-prov",
		models: nil,
	}
	eng, _, store := newTestEngine(t, prov)

	active := &session.Agent{
		ID:   "active-1",
		Name: "Active Agent",
	}
	archived := &session.Agent{
		ID:       "archived-1",
		Name:     "Archived Agent",
		Archived: true,
	}
	if err := store.CreateAgent(active); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}
	if err := store.CreateAgent(archived); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	got := eng.buildAvailableAgentsContext()

	if !strings.Contains(got, "Active Agent") {
		t.Error("active agent should be included")
	}
	if strings.Contains(got, "Archived Agent") {
		t.Error("archived agent should be excluded")
	}
}

// ---------------------------------------------------------------------------
// Tests for emitSessionCreated with AgentInfo
// ---------------------------------------------------------------------------

func TestEmitSessionCreatedWithAgent(t *testing.T) {
	prov := &mockProvider{
		id:     "test-prov",
		models: nil,
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-session-created"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitSessionCreated(dir, "child-1", "parent-1", "Test task", "toolu_abc123", AgentInfo{
		ID:     "agent-x",
		Name:   "Bingo Master",
		Emoji:  "🎯",
		Avatar: "https://example.com/avatar.png",
	})

	evt := <-ch
	if evt.Type != "session.created" {
		t.Errorf("expected type=session.created, got %s", evt.Type)
	}
	info, ok := evt.Properties.(map[string]any)["info"].(map[string]any)
	if !ok {
		t.Fatal("properties.info is not a map")
	}
	if info["id"] != "child-1" {
		t.Errorf("id expected=child-1, got %v", info["id"])
	}
	if info["parentID"] != "parent-1" {
		t.Errorf("parentID expected=parent-1, got %v", info["parentID"])
	}
	if info["agentId"] != nil {
		t.Errorf("agentId should not be a flat field, got %v", info["agentId"])
	}
	agentMap, ok := info["agent"].(map[string]any)
	if !ok {
		t.Fatal("info.agent is not a map")
	}
	if agentMap["id"] != "agent-x" {
		t.Errorf("agent.id expected=agent-x, got %v", agentMap["id"])
	}
	if agentMap["name"] != "Bingo Master" {
		t.Errorf("agent.name expected=Bingo Master, got %v", agentMap["name"])
	}
	if agentMap["emoji"] != "🎯" {
		t.Errorf("agent.emoji expected=🎯, got %v", agentMap["emoji"])
	}
	if agentMap["avatar"] != "https://example.com/avatar.png" {
		t.Errorf("agent.avatar expected url, got %v", agentMap["avatar"])
	}
	if info["toolCallId"] != "toolu_abc123" {
		t.Errorf("toolCallId expected=toolu_abc123, got %v", info["toolCallId"])
	}
}

func TestEmitSessionCreatedWithoutAgent(t *testing.T) {
	prov := &mockProvider{
		id:     "test-prov",
		models: nil,
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-session-no-agent"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitSessionCreated(dir, "child-2", "parent-2", "Default task", "", AgentInfo{})

	evt := <-ch
	info, ok := evt.Properties.(map[string]any)["info"].(map[string]any)
	if !ok {
		t.Fatal("properties.info is not a map")
	}
	if _, exists := info["agentId"]; exists {
		t.Error("agentId should not be present for empty AgentInfo")
	}
	if _, exists := info["agentName"]; exists {
		t.Error("agentName should not be present for empty AgentInfo")
	}
	if _, exists := info["agent"]; exists {
		t.Error("agent should not be present for empty AgentInfo")
	}
	if _, exists := info["toolCallId"]; exists {
		t.Error("toolCallId should not be present when empty")
	}
}

// ---------------------------------------------------------------------------
// Tests for loadProjectInstructions
// ---------------------------------------------------------------------------

func TestLoadProjectInstructions_ReadsAGENTSmd(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte("# My Project Rules\nUse tabs."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Use tabs.") {
		t.Errorf("expected AGENTS.md content, got %q", result)
	}
	if !strings.Contains(result, "AGENTS.md") {
		t.Errorf("expected file label, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsCLAUDEmd(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "CLAUDE.md"), []byte("Use 2-space indent."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Use 2-space indent.") {
		t.Errorf("expected CLAUDE.md content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsCursorrules(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, ".cursorrules"), []byte("Never use any."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Never use any.") {
		t.Errorf("expected .cursorrules content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsGlobPatterns(t *testing.T) {
	dir := t.TempDir()
	instrDir := filepath.Join(dir, ".github", "instructions")
	os.MkdirAll(instrDir, 0o755)
	os.WriteFile(filepath.Join(instrDir, "go.md"), []byte("Use gofmt."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Use gofmt.") {
		t.Errorf("expected .github/instructions/go.md content, got %q", result)
	}
}

func TestLoadProjectInstructions_DeduplicatesSameDir(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte("Project rules."), 0o644)

	result := loadProjectInstructions(dir, dir)
	count := strings.Count(result, "Project rules.")
	if count != 1 {
		t.Errorf("expected content once, found %d times", count)
	}
}

func TestLoadProjectInstructions_MultipleRoots(t *testing.T) {
	homeDir := t.TempDir()
	projectDir := t.TempDir()

	os.WriteFile(filepath.Join(homeDir, "AGENTS.md"), []byte("Home rules."), 0o644)
	os.WriteFile(filepath.Join(projectDir, "AGENTS.md"), []byte("Project rules."), 0o644)

	result := loadProjectInstructions(homeDir, projectDir)
	if !strings.Contains(result, "Home rules.") {
		t.Error("expected home AGENTS.md content")
	}
	if !strings.Contains(result, "Project rules.") {
		t.Error("expected project AGENTS.md content")
	}
}

func TestLoadProjectInstructions_EmptyFilesIgnored(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte("   \n  "), 0o644)

	result := loadProjectInstructions(dir)
	if result != "" {
		t.Errorf("expected empty result for whitespace-only file, got %q", result)
	}
}

func TestLoadProjectInstructions_MissingFilesIgnored(t *testing.T) {
	dir := t.TempDir()
	result := loadProjectInstructions(dir)
	if result != "" {
		t.Errorf("expected empty result, got %q", result)
	}
}

func TestLoadProjectInstructions_NoRoots(t *testing.T) {
	result := loadProjectInstructions()
	if result != "" {
		t.Errorf("expected empty result, got %q", result)
	}
}

func TestLoadProjectInstructions_SizeCap(t *testing.T) {
	dir := t.TempDir()
	bigContent := strings.Repeat("x", maxProjectInstructionsBytes+1000)
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte(bigContent), 0o644)

	result := loadProjectInstructions(dir)
	if len(result) > maxProjectInstructionsBytes+500 {
		t.Errorf("result exceeds cap: %d bytes", len(result))
	}
	if !strings.Contains(result, "truncated") {
		t.Error("expected truncation notice")
	}
}

func TestLoadProjectInstructions_SizeCapExceededByMultipleFiles(t *testing.T) {
	dir := t.TempDir()
	// First file fills the cap entirely
	fullContent := strings.Repeat("a", maxProjectInstructionsBytes)
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte(fullContent), 0o644)
	// Second file should be completely skipped (remaining <= 0)
	os.WriteFile(filepath.Join(dir, "CLAUDE.md"), []byte("Should not appear."), 0o644)

	result := loadProjectInstructions(dir)
	if strings.Contains(result, "Should not appear.") {
		t.Error("second file should be skipped when cap already reached")
	}
}

func TestLoadProjectInstructions_EmptyRootSkipped(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte("Rules here."), 0o644)

	// Empty string root should be skipped, non-empty should work
	result := loadProjectInstructions("", dir, "")
	if !strings.Contains(result, "Rules here.") {
		t.Error("expected content from non-empty root")
	}
}

func TestLoadProjectInstructions_ReadsClaudeDotClaudeSubpath(t *testing.T) {
	dir := t.TempDir()
	claudeDir := filepath.Join(dir, ".claude")
	os.MkdirAll(claudeDir, 0o755)
	os.WriteFile(filepath.Join(claudeDir, "CLAUDE.md"), []byte("Nested claude rules."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Nested claude rules.") {
		t.Errorf("expected .claude/CLAUDE.md content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsCLAUDELocalMd(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "CLAUDE.local.md"), []byte("Local only prefs."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Local only prefs.") {
		t.Errorf("expected CLAUDE.local.md content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsCursorRulesGlob(t *testing.T) {
	dir := t.TempDir()
	rulesDir := filepath.Join(dir, ".cursor", "rules")
	os.MkdirAll(rulesDir, 0o755)
	os.WriteFile(filepath.Join(rulesDir, "ts-style.md"), []byte("Use strict TS."), 0o644)
	os.WriteFile(filepath.Join(rulesDir, "go.mdc"), []byte("Use go vet."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Use strict TS.") {
		t.Error("expected .cursor/rules/*.md content")
	}
	if !strings.Contains(result, "Use go vet.") {
		t.Error("expected .cursor/rules/*.mdc content")
	}
}

func TestLoadProjectInstructions_ReadsWindsurfrules(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, ".windsurfrules"), []byte("Windsurf specific."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Windsurf specific.") {
		t.Errorf("expected .windsurfrules content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsCopilotInstructions(t *testing.T) {
	dir := t.TempDir()
	ghDir := filepath.Join(dir, ".github")
	os.MkdirAll(ghDir, 0o755)
	os.WriteFile(filepath.Join(ghDir, "copilot-instructions.md"), []byte("Copilot style."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Copilot style.") {
		t.Errorf("expected copilot-instructions.md content, got %q", result)
	}
}

func TestLoadProjectInstructions_ReadsClinerules(t *testing.T) {
	dir := t.TempDir()
	clineDir := filepath.Join(dir, ".clinerules")
	os.MkdirAll(clineDir, 0o755)
	os.WriteFile(filepath.Join(clineDir, "rules.md"), []byte("Cline rules."), 0o644)

	result := loadProjectInstructions(dir)
	if !strings.Contains(result, "Cline rules.") {
		t.Errorf("expected .clinerules/*.md content, got %q", result)
	}
}

// ---------------------------------------------------------------------------
// Tests for buildProjectInstructionsBlock
// ---------------------------------------------------------------------------

func TestBuildProjectInstructionsBlock_WrapsInTag(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "AGENTS.md"), []byte("Use strict mode."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock("", dir)
	if !strings.HasPrefix(block, "<project_instructions>") {
		t.Error("expected <project_instructions> wrapper")
	}
	if !strings.HasSuffix(block, "</project_instructions>") {
		t.Error("expected closing tag")
	}
	if !strings.Contains(block, "Use strict mode.") {
		t.Error("expected file content in block")
	}
}

func TestBuildProjectInstructionsBlock_EmptyWhenNoFiles(t *testing.T) {
	dir := t.TempDir()
	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock("", dir)
	if block != "" {
		t.Errorf("expected empty block, got %q", block)
	}
}

func TestBuildProjectInstructionsBlock_HomeDirUsesAgentsSubdir(t *testing.T) {
	fakeHome := t.TempDir()
	agentsDir := filepath.Join(fakeHome, ".agents")
	os.MkdirAll(agentsDir, 0o755)
	os.WriteFile(filepath.Join(agentsDir, "AGENTS.md"), []byte("Global rules from ~/.agents."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, "")
	if !strings.Contains(block, "Global rules from ~/.agents.") {
		t.Errorf("expected content from ~/.agents/AGENTS.md, got %q", block)
	}
}

func TestBuildProjectInstructionsBlock_HomeDirUsesClaudeSubdir(t *testing.T) {
	fakeHome := t.TempDir()
	claudeDir := filepath.Join(fakeHome, ".claude")
	os.MkdirAll(claudeDir, 0o755)
	os.WriteFile(filepath.Join(claudeDir, "CLAUDE.md"), []byte("User-level Claude rules."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, "")
	if !strings.Contains(block, "User-level Claude rules.") {
		t.Errorf("expected content from ~/.claude/CLAUDE.md, got %q", block)
	}
}

func TestBuildProjectInstructionsBlock_BothUserLevelRoots(t *testing.T) {
	fakeHome := t.TempDir()

	agentsDir := filepath.Join(fakeHome, ".agents")
	os.MkdirAll(agentsDir, 0o755)
	os.WriteFile(filepath.Join(agentsDir, "AGENTS.md"), []byte("Agents user rules."), 0o644)

	claudeDir := filepath.Join(fakeHome, ".claude")
	os.MkdirAll(claudeDir, 0o755)
	os.WriteFile(filepath.Join(claudeDir, "CLAUDE.md"), []byte("Claude user rules."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, "")
	if !strings.Contains(block, "Agents user rules.") {
		t.Error("expected ~/.agents/AGENTS.md content")
	}
	if !strings.Contains(block, "Claude user rules.") {
		t.Error("expected ~/.claude/CLAUDE.md content")
	}
}

func TestBuildProjectInstructionsBlock_ClaudeRulesGlob(t *testing.T) {
	fakeHome := t.TempDir()
	rulesDir := filepath.Join(fakeHome, ".claude", "rules")
	os.MkdirAll(rulesDir, 0o755)
	os.WriteFile(filepath.Join(rulesDir, "go-style.md"), []byte("Use gofmt always."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, "")
	if !strings.Contains(block, "Use gofmt always.") {
		t.Errorf("expected ~/.claude/rules/go-style.md content, got %q", block)
	}
}

func TestBuildProjectInstructionsBlock_HomePlusWorkDir(t *testing.T) {
	fakeHome := t.TempDir()
	agentsDir := filepath.Join(fakeHome, ".agents")
	os.MkdirAll(agentsDir, 0o755)
	os.WriteFile(filepath.Join(agentsDir, "AGENTS.md"), []byte("Home rules."), 0o644)

	projectDir := t.TempDir()
	os.WriteFile(filepath.Join(projectDir, "AGENTS.md"), []byte("Project rules."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, projectDir)
	if !strings.Contains(block, "Home rules.") {
		t.Error("expected home AGENTS.md content")
	}
	if !strings.Contains(block, "Project rules.") {
		t.Error("expected project AGENTS.md content")
	}
}

func TestBuildProjectInstructionsBlock_SkipsDuplicateWhenWorkDirIsAgentsDir(t *testing.T) {
	fakeHome := t.TempDir()
	agentsDir := filepath.Join(fakeHome, ".agents")
	os.MkdirAll(agentsDir, 0o755)
	os.WriteFile(filepath.Join(agentsDir, "AGENTS.md"), []byte("Rules."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, agentsDir)
	count := strings.Count(block, "Rules.")
	if count != 1 {
		t.Errorf("expected content once, found %d times", count)
	}
}

func TestBuildProjectInstructionsBlock_SkipsDuplicateWhenWorkDirIsClaudeDir(t *testing.T) {
	fakeHome := t.TempDir()
	claudeDir := filepath.Join(fakeHome, ".claude")
	os.MkdirAll(claudeDir, 0o755)
	os.WriteFile(filepath.Join(claudeDir, "CLAUDE.md"), []byte("Claude rules."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, claudeDir)
	count := strings.Count(block, "Claude rules.")
	if count != 1 {
		t.Errorf("expected content once, found %d times", count)
	}
}

func TestBuildProjectInstructionsBlock_SkipsWorkDirWhenHome(t *testing.T) {
	fakeHome := t.TempDir()
	os.WriteFile(filepath.Join(fakeHome, "AGENTS.md"), []byte("Home root file."), 0o644)

	agentsDir := filepath.Join(fakeHome, ".agents")
	os.MkdirAll(agentsDir, 0o755)
	os.WriteFile(filepath.Join(agentsDir, "AGENTS.md"), []byte("Agents dir file."), 0o644)

	eng := &Engine{}
	block := eng.buildProjectInstructionsBlock(fakeHome, fakeHome)
	if strings.Contains(block, "Home root file.") {
		t.Error("should NOT scan $HOME as workDir")
	}
	if !strings.Contains(block, "Agents dir file.") {
		t.Error("should still scan $HOME/.agents/")
	}
}
