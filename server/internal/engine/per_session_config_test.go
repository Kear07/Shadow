package engine

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
)

// testFlagReader implements flags.FlagReader for engine tests.
// Each flag can be individually configured via the enabled map.
type testFlagReader struct {
	enabled map[flags.FlagName]bool
}

func newTestFlagReader(perSession bool) *testFlagReader {
	return &testFlagReader{
		enabled: map[flags.FlagName]bool{
			flags.FlagIsEnablePerSessionConfig: perSession,
		},
	}
}

func (r *testFlagReader) IsEnabled(name flags.FlagName) bool {
	v, ok := r.enabled[name]
	if !ok {
		return false
	}
	return v
}

func (r *testFlagReader) StringValue(_ flags.FlagName) string {
	return ""
}

func (r *testFlagReader) GetAll() flags.FlagsSnapshot {
	return flags.FlagsSnapshot{}
}

func (r *testFlagReader) GetFlag(_ flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}

func (r *testFlagReader) BannedPlugins() []string { return nil }

// ---------------------------------------------------------------------------
// sanitizeBlocklists extracts the flag-gating logic from run() into a
// testable helper. This mirrors the exact branch at the top of run():
//   - flag ON  → store blocklists, return originals
//   - flag OFF → nil blocklists, nothing stored
//   - nil reader → nil blocklists, nothing stored
// ---------------------------------------------------------------------------

func sanitizeBlocklistsForTest(
	e *Engine,
	sessionID string,
	mcpDisabled []string,
	skillsDisabled []string,
) (resultMcp []string, resultSkills []string) {
	if e.flagReader != nil && e.flagReader.IsEnabled(flags.FlagIsEnablePerSessionConfig) {
		e.storeMcpDisabled(sessionID, mcpDisabled)
		e.storeSkillsDisabled(sessionID, skillsDisabled)
		return mcpDisabled, skillsDisabled
	}
	// Flag OFF or nil reader: zero out blocklists
	return nil, nil
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

func TestPerSessionBlocklists_FlagON_PreserveBlocklists(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.flagReader = newTestFlagReader(true)

	mcp, skills := sanitizeBlocklistsForTest(e, "s1", []string{testServerA}, []string{"skill-b"})

	if len(mcp) != 1 || mcp[0] != testServerA {
		t.Errorf("flag ON: esperava McpDisabled=[server-a], obteve %v", mcp)
	}
	if len(skills) != 1 || skills[0] != "skill-b" {
		t.Errorf("flag ON: esperava SkillsDisabled=[skill-b], obteve %v", skills)
	}

	// Verify stored in sync.Map
	stored := e.getMcpDisabled("s1")
	if len(stored) != 1 || stored[0] != testServerA {
		t.Errorf("flag ON: storeMcpDisabled não persistiu, obteve %v", stored)
	}
	storedSkills := e.getSkillsDisabled("s1")
	if len(storedSkills) != 1 || storedSkills[0] != "skill-b" {
		t.Errorf("flag ON: storeSkillsDisabled não persistiu, obteve %v", storedSkills)
	}
}

func TestPerSessionBlocklists_FlagOFF_SanitizesBlocklists(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.flagReader = newTestFlagReader(false)

	// Even though client sends blocklists, they must be zeroed when flag is OFF
	mcp, skills := sanitizeBlocklistsForTest(e, "s1", []string{testServerA}, []string{"skill-b"})

	if mcp != nil {
		t.Errorf("flag OFF: esperava McpDisabled=nil, obteve %v", mcp)
	}
	if skills != nil {
		t.Errorf("flag OFF: esperava SkillsDisabled=nil, obteve %v", skills)
	}

	// Verify nothing was stored
	if stored := e.getMcpDisabled("s1"); stored != nil {
		t.Errorf("flag OFF: não deveria armazenar McpDisabled, obteve %v", stored)
	}
	if stored := e.getSkillsDisabled("s1"); stored != nil {
		t.Errorf("flag OFF: não deveria armazenar SkillsDisabled, obteve %v", stored)
	}
}

func TestPerSessionBlocklists_NilFlagReader_SanitizesBlocklists(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	// No flagReader set — same as flag OFF

	mcp, skills := sanitizeBlocklistsForTest(e, "s1", []string{testServerA}, []string{"skill-b"})

	if mcp != nil {
		t.Errorf("nil reader: esperava McpDisabled=nil, obteve %v", mcp)
	}
	if skills != nil {
		t.Errorf("nil reader: esperava SkillsDisabled=nil, obteve %v", skills)
	}
}

func TestPerSessionBlocklists_FlagON_EmptyBlocklists(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.flagReader = newTestFlagReader(true)

	// Flag ON with empty blocklists — empty slices pass through as-is
	// (storeMcpDisabled/storeSkillsDisabled delete the entry when len==0,
	// which is correct: empty means "nothing disabled")
	mcp, skills := sanitizeBlocklistsForTest(e, "s1", []string{}, []string{})

	if mcp == nil {
		t.Error("flag ON: esperava McpDisabled=[] (não nil)")
	}
	if skills == nil {
		t.Error("flag ON: esperava SkillsDisabled=[] (não nil)")
	}
}

func TestPerSessionBlocklists_FlagON_NilBlocklists(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.flagReader = newTestFlagReader(true)

	// Flag ON with nil blocklists — pass through as-is
	mcp, skills := sanitizeBlocklistsForTest(e, "s1", nil, nil)

	if mcp != nil {
		t.Errorf("flag ON + nil input: esperava nil, obteve %v", mcp)
	}
	if skills != nil {
		t.Errorf("flag ON + nil input: esperava nil, obteve %v", skills)
	}
}

// ---------------------------------------------------------------------------
// storeMcpDisabled / storeSkillsDisabled / getMcpDisabled / getSkillsDisabled
// ---------------------------------------------------------------------------

func TestStoreMcpDisabled_StoreAndRetrieve(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.storeMcpDisabled("s1", []string{testServerA, "server-b"})
	got := e.getMcpDisabled("s1")
	if len(got) != 2 || got[0] != testServerA {
		t.Errorf("expected [server-a server-b], got %v", got)
	}
}

func TestStoreMcpDisabled_NilCleansUp(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.storeMcpDisabled("s1", []string{testServerA})
	e.storeMcpDisabled("s1", nil)
	got := e.getMcpDisabled("s1")
	if got != nil {
		t.Errorf("expected nil after cleanup, got %v", got)
	}
}

func TestStoreMcpDisabled_EmptyCleansUp(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.storeMcpDisabled("s1", []string{testServerA})
	e.storeMcpDisabled("s1", []string{})
	got := e.getMcpDisabled("s1")
	if got != nil {
		t.Errorf("expected nil after empty cleanup, got %v", got)
	}
}

func TestStoreSkillsDisabled_StoreAndRetrieve(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.storeSkillsDisabled("s1", []string{"agent:skill-a"})
	got := e.getSkillsDisabled("s1")
	if len(got) != 1 || got[0] != "agent:skill-a" {
		t.Errorf("expected [agent:skill-a], got %v", got)
	}
}

func TestStoreSkillsDisabled_NilCleansUp(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	e.storeSkillsDisabled("s1", []string{"agent:skill-a"})
	e.storeSkillsDisabled("s1", nil)
	got := e.getSkillsDisabled("s1")
	if got != nil {
		t.Errorf("expected nil after cleanup, got %v", got)
	}
}

func TestGetMcpDisabled_MissingSession(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	got := e.getMcpDisabled("nonexistent")
	if got != nil {
		t.Errorf("expected nil for missing session, got %v", got)
	}
}

func TestGetSkillsDisabled_MissingSession(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	got := e.getSkillsDisabled("nonexistent")
	if got != nil {
		t.Errorf("expected nil for missing session, got %v", got)
	}
}

// ---------------------------------------------------------------------------
// Sub-agent blocklist propagation
// ---------------------------------------------------------------------------

func TestSubAgentBlocklistPropagation(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	parentID := testParentID
	childID := "child-1"

	// Set parent blocklists
	e.storeMcpDisabled(parentID, []string{"srv-a"})
	e.storeSkillsDisabled(parentID, []string{"agent:skill-x"})

	// Simulate propagation (same logic as RunSubAgent)
	if parentMcp := e.getMcpDisabled(parentID); len(parentMcp) > 0 {
		e.storeMcpDisabled(childID, parentMcp)
	}
	if parentSkills := e.getSkillsDisabled(parentID); len(parentSkills) > 0 {
		e.storeSkillsDisabled(childID, parentSkills)
	}

	// Verify child inherited
	childMcp := e.getMcpDisabled(childID)
	if len(childMcp) != 1 || childMcp[0] != "srv-a" {
		t.Errorf("child MCP: expected [srv-a], got %v", childMcp)
	}
	childSkills := e.getSkillsDisabled(childID)
	if len(childSkills) != 1 || childSkills[0] != "agent:skill-x" {
		t.Errorf("child skills: expected [agent:skill-x], got %v", childSkills)
	}

	// Simulate cleanup (defer in RunSubAgent)
	e.storeMcpDisabled(childID, nil)
	e.storeSkillsDisabled(childID, nil)

	if e.getMcpDisabled(childID) != nil {
		t.Error("child MCP should be nil after cleanup")
	}
	if e.getSkillsDisabled(childID) != nil {
		t.Error("child skills should be nil after cleanup")
	}

	// Parent should be unaffected
	if len(e.getMcpDisabled(parentID)) != 1 {
		t.Error("parent MCP should be unaffected")
	}
}

func TestSubAgentBlocklistPropagation_EmptyParent(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}
	parentID := "parent-2"
	childID := "child-2"

	// Parent has no blocklists — nothing should propagate
	if parentMcp := e.getMcpDisabled(parentID); len(parentMcp) > 0 {
		e.storeMcpDisabled(childID, parentMcp)
	}
	if parentSkills := e.getSkillsDisabled(parentID); len(parentSkills) > 0 {
		e.storeSkillsDisabled(childID, parentSkills)
	}

	if e.getMcpDisabled(childID) != nil {
		t.Error("child should not have MCP blocklist when parent has none")
	}
	if e.getSkillsDisabled(childID) != nil {
		t.Error("child should not have skills blocklist when parent has none")
	}
}

// ---------------------------------------------------------------------------
// buildSystemPromptV2 with skills blocklist (covers prompt_template.go branches)
// ---------------------------------------------------------------------------

// extractSection returns the content between <tag> and </tag> (exclusive).
// Returns empty string if the tag is not found.
func extractSection(s, tag string) string {
	open := "<" + tag + ">"
	close := "</" + tag + ">"
	start := strings.Index(s, open)
	if start < 0 {
		return ""
	}
	start += len(open)
	end := strings.Index(s[start:], close)
	if end < 0 {
		return s[start:]
	}
	return s[start : start+end]
}

func newSkillsManager(t *testing.T, slugs ...string) *skills.Manager {
	t.Helper()
	baseDir := t.TempDir()
	skillsDir := filepath.Join(baseDir, "skills")
	for _, slug := range slugs {
		dir := filepath.Join(skillsDir, slug)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		content := fmt.Sprintf("---\nname: %s\nslug: %s\ndescription: \"%s skill\"\n---\n# %s\nContent of %s\n", slug, slug, slug, slug, slug)
		if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	mgr := skills.NewManager(skillsDir)
	if err := mgr.LoadAll(); err != nil {
		t.Fatal(err)
	}
	return mgr
}

// ---------------------------------------------------------------------------
// buildSystemPromptV2 with agent slugs + skills blocklist
// (covers prompt_template.go agent branches)
// ---------------------------------------------------------------------------

func TestBuildSystemPromptV2_WithAgentSlugs(t *testing.T) {
	prov := &mockProvider{id: testProviderID}
	eng, _, _ := newTestEngine(t, prov)
	eng.flagReader = newTestFlagReader(true)
	eng.skillsMgr = newSkillsManager(t, "in-scope", "out-scope")

	agent := &resolvedAgent{
		Agent:        session.Agent{Name: "Test", SkillSlugs: []string{"in-scope"}},
		resolvedPath: "test",
	}

	got := eng.buildSystemPromptV2("s1", "/tmp", agent)

	if !strings.Contains(got, "in-scope") {
		t.Error("V2 should contain agent-allowed skill 'in-scope'")
	}
	if strings.Contains(got, "out-scope") {
		t.Error("V2 should NOT contain skill 'out-scope' not in agent slugs")
	}
}

func TestBuildSystemPromptV2_WithAgentSlugsAndSkillsDisabled(t *testing.T) {
	prov := &mockProvider{id: testProviderID}
	eng, _, _ := newTestEngine(t, prov)
	eng.flagReader = newTestFlagReader(true)
	eng.skillsMgr = newSkillsManager(t, "keep", "drop", "extra")

	agent := &resolvedAgent{
		Agent:        session.Agent{Name: "Test", SkillSlugs: []string{"keep", "drop"}},
		resolvedPath: "test",
	}
	eng.storeSkillsDisabled("s1", []string{"agent:drop"})

	got := eng.buildSystemPromptV2("s1", "/tmp", agent)

	// Extract just the <skills> section to avoid false matches in <available_suggestions>
	skillsSection := extractSection(got, "skills")

	if !strings.Contains(skillsSection, "keep") {
		t.Error("V2 <skills> should contain skill 'keep' (agent-allowed, not blocked)")
	}
	if strings.Contains(skillsSection, "drop") {
		t.Error("V2 <skills> should NOT contain skill 'drop' (session-blocked)")
	}
	if strings.Contains(skillsSection, "extra") {
		t.Error("V2 <skills> should NOT contain skill 'extra' (not in agent slugs)")
	}
}

func TestBuildSystemPromptV2_LazyLoading_WithAgentSlugsAndSkillsDisabled(t *testing.T) {
	prov := &mockProvider{id: testProviderID}
	eng, _, _ := newTestEngine(t, prov)

	fr := newTestFlagReader(true)
	fr.enabled[flags.FlagIsEnableSkillLazyLoading] = true
	eng.flagReader = fr
	eng.skillsMgr = newSkillsManager(t, "visible", "hidden", "outside")

	agent := &resolvedAgent{
		Agent:        session.Agent{Name: "Test", SkillSlugs: []string{"visible", "hidden"}},
		resolvedPath: "test",
	}
	eng.storeSkillsDisabled("s2", []string{"agent:hidden"})

	got := eng.buildSystemPromptV2("s2", "/tmp", agent)

	// Extract just the <skills> section to avoid false matches in <available_suggestions>
	skillsSection := extractSection(got, "skills")

	if !strings.Contains(skillsSection, "visible") {
		t.Error("catalog should contain agent-allowed skill 'visible'")
	}
	if strings.Contains(skillsSection, "hidden") {
		t.Error("catalog should NOT contain session-blocked skill 'hidden'")
	}
	if strings.Contains(skillsSection, "outside") {
		t.Error("catalog should NOT contain skill 'outside' not in agent slugs")
	}
}

// ---------------------------------------------------------------------------
// buildSystemPromptV2 with skills blocklist — original tests
// ---------------------------------------------------------------------------

func TestBuildSystemPromptV2_WithSkillsDisabled(t *testing.T) {
	prov := &mockProvider{id: testProviderID}
	eng, _, _ := newTestEngine(t, prov)

	fr := newTestFlagReader(true)
	eng.flagReader = fr
	eng.skillsMgr = newSkillsManager(t, "keep", "drop")

	// Disable "drop" skill for this session
	eng.storeSkillsDisabled("s1", []string{"agent:drop"})

	got := eng.buildSystemPromptV2("s1", "/tmp", nil)

	if !strings.Contains(got, "keep") {
		t.Error("prompt should contain non-excluded skill 'keep'")
	}
	if strings.Contains(got, "## drop") {
		t.Error("prompt should NOT contain excluded skill 'drop'")
	}
}

func TestBuildSystemPromptV2_WithSkillsDisabledLazyLoading(t *testing.T) {
	prov := &mockProvider{id: testProviderID}
	eng, _, _ := newTestEngine(t, prov)

	fr := newTestFlagReader(true)
	fr.enabled[flags.FlagIsEnableSkillLazyLoading] = true
	eng.flagReader = fr
	eng.skillsMgr = newSkillsManager(t, "visible", "hidden")

	// Disable "hidden" skill for this session
	eng.storeSkillsDisabled("s2", []string{"agent:hidden"})

	got := eng.buildSystemPromptV2("s2", "/tmp", nil)

	if !strings.Contains(got, "visible") {
		t.Error("catalog should contain non-excluded skill 'visible'")
	}
	if strings.Contains(got, "hidden") {
		t.Error("catalog should NOT contain excluded skill 'hidden'")
	}
}
