package skills

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestManager_LoadAll(t *testing.T) {
	agentDir := t.TempDir()
	projectDir := t.TempDir()

	// Create agent skill
	createTestSkill(t, agentDir, "code-review", "Code Review", "Review code.")
	// Create project skill
	createTestSkill(t, projectDir, "deploy", "Deploy", "Deploy scripts.")

	mgr := NewManager(agentDir)
	if err := mgr.SetProjectDirs([]string{projectDir}); err != nil {
		t.Fatalf("SetProjectDirs failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 2 {
		t.Fatalf("expected 2 skills, got %d", len(skills))
	}

	// Check sources
	found := map[string]SkillSource{}
	for _, s := range skills {
		found[s.Slug] = s.Source
	}
	if found["code-review"] != SourceAgent {
		t.Errorf("code-review source = %q, want agent", found["code-review"])
	}
	if found["deploy"] != SourceProject {
		t.Errorf("deploy source = %q, want project", found["deploy"])
	}
}

func TestManager_Toggle(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "my-skill", "My Skill", "Test.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()
	skills := mgr.List()
	if len(skills) != 1 || !skills[0].Enabled {
		t.Fatal("skill should be enabled by default")
	}

	// Disable
	mgr.Toggle("agent:my-skill", false)
	skills = mgr.List()
	if skills[0].Enabled {
		t.Error("skill should be disabled after toggle(false)")
	}

	// Check disabled IDs
	disabled := mgr.GetDisabledIDs()
	if len(disabled) != 1 || disabled[0] != "agent:my-skill" {
		t.Errorf("disabled = %v", disabled)
	}

	// Enable
	mgr.Toggle("agent:my-skill", true)
	skills = mgr.List()
	if !skills[0].Enabled {
		t.Error("skill should be enabled after toggle(true)")
	}
}

func TestManager_UpdateDisabled(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "a", "A", "Test A.")
	createTestSkill(t, agentDir, "b", "B", "Test B.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()

	// Both should be enabled initially
	active := mgr.GetActive()
	if len(active) != 2 {
		t.Fatalf("expected 2 active, got %d", len(active))
	}

	// Disable 'a'
	mgr.UpdateDisabled([]string{"agent:a"})
	active = mgr.GetActive()
	if len(active) != 1 || active[0].Slug != "b" {
		t.Errorf("only 'b' should be active, got %v", active)
	}
}

func TestManager_BuildPromptSection_Empty(t *testing.T) {
	agentDir := t.TempDir()
	mgr := NewManager(agentDir)

	prompt := mgr.BuildPromptSection()
	if prompt != "" {
		t.Errorf("empty manager should return empty prompt, got %q", prompt)
	}
}

func TestManager_BuildPromptSection_Content(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "test", "Test Skill", "Follow best practices.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()
	prompt := mgr.BuildPromptSection()

	if !strings.Contains(prompt, "<skills>") {
		t.Error("should contain <skills> tag")
	}
	if !strings.Contains(prompt, "Test Skill") {
		t.Error("should contain skill name")
	}
	if !strings.Contains(prompt, "Follow best practices.") {
		t.Error("should contain skill content")
	}
	if !strings.Contains(prompt, "</skills>") {
		t.Error("should contain </skills> tag")
	}
}

func TestManager_BuildPromptSection_ProjectShadows(t *testing.T) {
	agentDir := t.TempDir()
	projectDir := t.TempDir()

	createTestSkill(t, agentDir, "shared", "Shared Agent", "Agent instructions.")
	createTestSkill(t, projectDir, "shared", "Shared Project", "Project instructions.")

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projectDir})

	prompt := mgr.BuildPromptSection()

	// Project version should be included
	if !strings.Contains(prompt, "Project instructions.") {
		t.Error("should contain project skill content")
	}
	// Agent version should be shadowed
	if strings.Contains(prompt, "Agent instructions.") {
		t.Error("agent skill should be shadowed by project skill with same slug")
	}
}

func TestManager_Create(t *testing.T) {
	agentDir := t.TempDir()
	mgr := NewManager(agentDir)

	skill, err := mgr.Create("new-skill", "New Skill", "A fresh skill", "Do the thing.")
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}

	if skill.Slug != "new-skill" {
		t.Errorf("Slug = %q", skill.Slug)
	}
	if skill.Source != SourceAgent {
		t.Errorf("Source = %q", skill.Source)
	}

	// Verify file exists
	skillMd := filepath.Join(agentDir, "new-skill", "SKILL.md")
	if _, err := os.Stat(skillMd); err != nil {
		t.Errorf("SKILL.md should exist: %v", err)
	}

	// Verify it's in the list
	skills := mgr.List()
	found := false
	for _, s := range skills {
		if s.Slug == "new-skill" {
			found = true
		}
	}
	if !found {
		t.Error("created skill not found in list")
	}
}

func TestManager_Create_DuplicateSlug(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "existing", "Existing", "Already here.")

	mgr := NewManager(agentDir)
	_, err := mgr.Create("existing", "Existing 2", "", "")
	if err == nil {
		t.Error("should error on duplicate slug")
	}
	if !strings.Contains(err.Error(), "already exists") {
		t.Errorf("error = %q, should contain 'already exists'", err.Error())
	}
}

func TestManager_Create_InvalidSlug(t *testing.T) {
	agentDir := t.TempDir()
	mgr := NewManager(agentDir)

	_, err := mgr.Create("../bad", "Bad", "", "")
	if err == nil {
		t.Error("should reject invalid slug")
	}
}

func TestManager_Remove(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "to-remove", "Remove Me", "Goodbye.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()
	if len(mgr.List()) != 1 {
		t.Fatal("expected 1 skill before remove")
	}

	err := mgr.Remove("to-remove", SourceAgent)
	if err != nil {
		t.Fatalf("Remove failed: %v", err)
	}

	if len(mgr.List()) != 0 {
		t.Error("expected 0 skills after remove")
	}

	// Verify it's in trash
	trashDir := filepath.Join(agentDir, ".trash", "to-remove")
	if _, err := os.Stat(trashDir); err != nil {
		t.Errorf("skill should be in trash: %v", err)
	}
}

func TestManager_Remove_NotFound(t *testing.T) {
	agentDir := t.TempDir()
	mgr := NewManager(agentDir)

	err := mgr.Remove("nonexistent", SourceAgent)
	if err == nil {
		t.Error("should error on nonexistent skill")
	}
}

func TestManager_GetSkillTools_WithScripts(t *testing.T) {
	agentDir := t.TempDir()

	// Create skill with scripts
	skillDir := filepath.Join(agentDir, "tool-skill")
	scriptsDir := filepath.Join(skillDir, "scripts")
	os.MkdirAll(scriptsDir, 0o755)
	os.WriteFile(filepath.Join(skillDir, "SKILL.md"),
		[]byte("---\nname: tool-skill\ndescription: Has tools\n---\nContent."), 0o644)
	os.WriteFile(filepath.Join(scriptsDir, "run.sh"),
		[]byte("#!/bin/bash\necho hello"), 0o755)

	// Create skill without scripts
	createTestSkill(t, agentDir, "no-scripts", "No Scripts", "Just prompt.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()
	tools := mgr.GetSkillTools()

	// Only the skill with scripts should have a tool
	if len(tools) != 1 {
		t.Fatalf("expected 1 skill tool, got %d", len(tools))
	}
	if tools[0].Name() != "skill_tool-skill" {
		t.Errorf("tool name = %q", tools[0].Name())
	}
}

func TestManager_GetSkillTools_Cached(t *testing.T) {
	agentDir := t.TempDir()
	skillDir := filepath.Join(agentDir, "cached")
	scriptsDir := filepath.Join(skillDir, "scripts")
	os.MkdirAll(scriptsDir, 0o755)
	os.WriteFile(filepath.Join(skillDir, "SKILL.md"),
		[]byte("---\nname: cached\n---\nContent."), 0o644)
	os.WriteFile(filepath.Join(scriptsDir, "run.sh"),
		[]byte("#!/bin/bash"), 0o755)

	mgr := NewManager(agentDir)
	mgr.LoadAll()

	// First call builds cache
	tools1 := mgr.GetSkillTools()
	// Second call should return cached
	tools2 := mgr.GetSkillTools()

	if len(tools1) != len(tools2) {
		t.Error("cached tools should be identical")
	}
}

func TestManager_GetSkillTools_ProjectShadowsAgent(t *testing.T) {
	agentDir := t.TempDir()
	projectDir := t.TempDir()

	// Create agent skill with scripts
	createTestSkillWithScripts(t, agentDir, "shared", "Shared Agent")
	// Create project skill with scripts (same slug)
	createTestSkillWithScripts(t, projectDir, "shared", "Shared Project")

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projectDir})

	tools := mgr.GetSkillTools()
	if len(tools) != 1 {
		t.Fatalf("expected 1 tool (dedup), got %d", len(tools))
	}

	// Should be the project version
	if tools[0].skill.Source != SourceProject {
		t.Errorf("tool source = %q, want project", tools[0].skill.Source)
	}
}

func TestManager_Remove_InvalidSlug(t *testing.T) {
	mgr := NewManager(t.TempDir())
	err := mgr.Remove("../evil", SourceAgent)
	if err == nil {
		t.Error("should reject invalid slug")
	}
}

func TestManager_Remove_ProjectWithoutDir(t *testing.T) {
	mgr := NewManager(t.TempDir())
	err := mgr.Remove("something", SourceProject)
	if err == nil {
		t.Error("should error when project dir not set")
	}
}

func TestManager_ConcurrentAccess(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkillWithScripts(t, agentDir, "concurrent", "Concurrent")
	mgr := NewManager(agentDir)
	mgr.LoadAll()

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(3)
		go func() { defer wg.Done(); mgr.List() }()
		go func() { defer wg.Done(); mgr.GetSkillTools() }()
		go func() { defer wg.Done(); mgr.BuildPromptSection() }()
	}
	wg.Wait()
}

func TestManager_MultipleAgentDirs(t *testing.T) {
	shadowDir := t.TempDir()
	agentsDir := t.TempDir()
	claudeDir := t.TempDir()

	createTestSkill(t, shadowDir, "shadow-skill", "Shadow Skill", "From shadow.")
	createTestSkill(t, agentsDir, "agents-skill", "Agents Skill", "From agents.")
	createTestSkill(t, claudeDir, "claude-skill", "Claude Skill", "From claude.")

	mgr := NewManager(shadowDir, agentsDir, claudeDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 3 {
		t.Fatalf("expected 3 skills, got %d", len(skills))
	}

	slugs := map[string]bool{}
	for _, s := range skills {
		slugs[s.Slug] = true
		if s.Source != SourceAgent {
			t.Errorf("skill %q source = %q, want agent", s.Slug, s.Source)
		}
	}
	for _, expected := range []string{"shadow-skill", "agents-skill", "claude-skill"} {
		if !slugs[expected] {
			t.Errorf("missing skill %q", expected)
		}
	}
}

func TestManager_MultipleProjectDirs(t *testing.T) {
	agentDir := t.TempDir()
	projectAgents := t.TempDir()
	projectClaude := t.TempDir()

	createTestSkill(t, agentDir, "base", "Base", "Base skill.")
	createTestSkill(t, projectAgents, "proj-agents", "Proj Agents", "From .agents.")
	createTestSkill(t, projectClaude, "proj-claude", "Proj Claude", "From .claude.")

	mgr := NewManager(agentDir)
	mgr.LoadAll()
	mgr.SetProjectDirs([]string{projectAgents, projectClaude})

	skills := mgr.List()
	if len(skills) != 3 {
		t.Fatalf("expected 3 skills, got %d", len(skills))
	}

	found := map[string]SkillSource{}
	for _, s := range skills {
		found[s.Slug] = s.Source
	}
	if found["base"] != SourceAgent {
		t.Errorf("base source = %q, want agent", found["base"])
	}
	if found["proj-agents"] != SourceProject {
		t.Errorf("proj-agents source = %q, want project", found["proj-agents"])
	}
	if found["proj-claude"] != SourceProject {
		t.Errorf("proj-claude source = %q, want project", found["proj-claude"])
	}
}

func TestManager_MultipleAgentDirs_DedupInPrompt(t *testing.T) {
	dir1 := t.TempDir()
	dir2 := t.TempDir()

	// Same slug in two agent dirs — first one wins, second is skipped
	createTestSkill(t, dir1, "shared", "Shared V1", "Version one.")
	createTestSkill(t, dir2, "shared", "Shared V2", "Version two.")

	mgr := NewManager(dir1, dir2)
	mgr.LoadAll()

	// Only one should appear (first dir wins)
	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill (dedup), got %d", len(skills))
	}
	if skills[0].Name != "Shared V1" {
		t.Errorf("expected V1 (first dir wins), got %q", skills[0].Name)
	}

	// Prompt should only contain V1
	prompt := mgr.BuildPromptSection()
	if !strings.Contains(prompt, "Version one.") {
		t.Error("prompt should contain V1")
	}
	if strings.Contains(prompt, "Version two.") {
		t.Error("prompt should NOT contain V2 (dedup)")
	}
}

func TestManager_MultipleProjectDirs_Dedup(t *testing.T) {
	agentDir := t.TempDir()
	projDir1 := t.TempDir()
	projDir2 := t.TempDir()

	createTestSkill(t, agentDir, "base", "Base", "Base.")
	// Same slug in two project dirs — first dir wins
	createTestSkill(t, projDir1, "lint", "Lint V1", "First.")
	createTestSkill(t, projDir2, "lint", "Lint V2", "Second.")

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projDir1, projDir2})

	skills := mgr.List()
	lintCount := 0
	for _, s := range skills {
		if s.Slug == "lint" {
			lintCount++
			if s.Name != "Lint V1" {
				t.Errorf("expected V1 (first dir), got %q", s.Name)
			}
		}
	}
	if lintCount != 1 {
		t.Errorf("expected 1 lint skill (dedup), got %d", lintCount)
	}
}

func TestManager_UpdateDisabled_ReEnable(t *testing.T) {
	agentDir := t.TempDir()
	createTestSkill(t, agentDir, "a", "A", "Test A.")
	mgr := NewManager(agentDir)
	mgr.LoadAll()

	// Disable
	mgr.UpdateDisabled([]string{"agent:a"})
	if len(mgr.GetActive()) != 0 {
		t.Fatal("should have 0 active after disabling")
	}

	// Re-enable all
	mgr.UpdateDisabled([]string{})
	if len(mgr.GetActive()) != 1 {
		t.Error("should have 1 active after re-enabling all")
	}
}

func TestToolFromDir(t *testing.T) {
	tests := []struct {
		name string
		dir  string
		want string
	}{
		{"shadow dir", "/home/user/.shadow/skills", "shadow"},
		{"claude dir", "/home/user/.claude/skills", "claude"},
		{"agents dir", "/home/user/.agents/skills", "agents"},
		{"openai dir", "/home/user/.openai/skills", "openai"},
		{"copilot dir", "/home/user/.copilot/skills", "copilot"},
		{"cursor dir", "/home/user/.cursor/skills", "cursor"},
		{"windsurf dir", "/home/user/.windsurf/skills", "windsurf"},
		{"project agents dir", "/projects/my-app/.agents/skills", "agents"},
		{"project claude dir", "/projects/my-app/.claude/skills", "claude"},
		{"project openai dir", "/projects/my-app/.openai/skills", "openai"},
		{"unknown dir", "/some/random/skills", "other"},
		{"empty dir", "", "other"},
		{"nested shadow dir", "/home/user/.shadow/skills/sub", "shadow"},
		// Segment-based matching: partial names in other segments should NOT match
		{"partial name in segment", "/home/user/my.shadow.project/skills", "other"},
		{"dot-shadow suffix", "/home/user/not.shadow/skills", "other"},
		{"dot-shadow prefix", "/home/user/.shadowx/skills", "other"},
		// Bare tool dir without /skills suffix
		{"bare shadow dir", "/home/user/.shadow", "shadow"},
		{"bare claude dir", "/home/user/.claude", "claude"},
		// Root-level tool dir
		{"root shadow dir", "/.shadow/skills", "shadow"},
		// Trailing slash
		{"trailing slash", "/home/user/.agents/skills/", "agents"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := toolFromDir(tt.dir)
			if got != tt.want {
				t.Errorf("toolFromDir(%q) = %q, want %q", tt.dir, got, tt.want)
			}
		})
	}
}

func TestManager_SourceDirAndSourceTool(t *testing.T) {
	// Create dirs that look like real tool dirs
	baseDir := t.TempDir()
	shadowDir := filepath.Join(baseDir, ".shadow", "skills")
	claudeDir := filepath.Join(baseDir, ".claude", "skills")
	openaiDir := filepath.Join(baseDir, ".openai", "skills")

	os.MkdirAll(shadowDir, 0o755)
	os.MkdirAll(claudeDir, 0o755)
	os.MkdirAll(openaiDir, 0o755)

	createTestSkill(t, shadowDir, "skill-a", "Skill A", "From shadow.")
	createTestSkill(t, claudeDir, "skill-b", "Skill B", "From claude.")
	createTestSkill(t, openaiDir, "skill-c", "Skill C", "From openai.")

	mgr := NewManager(shadowDir, claudeDir, openaiDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 3 {
		t.Fatalf("expected 3 skills, got %d", len(skills))
	}

	found := map[string]Skill{}
	for _, s := range skills {
		found[s.Slug] = s
	}

	// Check SourceDir
	if found["skill-a"].SourceDir != shadowDir {
		t.Errorf("skill-a SourceDir = %q, want %q", found["skill-a"].SourceDir, shadowDir)
	}
	if found["skill-b"].SourceDir != claudeDir {
		t.Errorf("skill-b SourceDir = %q, want %q", found["skill-b"].SourceDir, claudeDir)
	}
	if found["skill-c"].SourceDir != openaiDir {
		t.Errorf("skill-c SourceDir = %q, want %q", found["skill-c"].SourceDir, openaiDir)
	}

	// Check SourceTool
	if found["skill-a"].SourceTool != "shadow" {
		t.Errorf("skill-a SourceTool = %q, want shadow", found["skill-a"].SourceTool)
	}
	if found["skill-b"].SourceTool != "claude" {
		t.Errorf("skill-b SourceTool = %q, want claude", found["skill-b"].SourceTool)
	}
	if found["skill-c"].SourceTool != "openai" {
		t.Errorf("skill-c SourceTool = %q, want openai", found["skill-c"].SourceTool)
	}
}

func TestManager_Remove_NonPrimaryAgentDir(t *testing.T) {
	// Primary dir (shadow) and secondary dir (claude)
	baseDir := t.TempDir()
	shadowDir := filepath.Join(baseDir, ".shadow", "skills")
	claudeDir := filepath.Join(baseDir, ".claude", "skills")
	os.MkdirAll(shadowDir, 0o755)
	os.MkdirAll(claudeDir, 0o755)

	createTestSkill(t, shadowDir, "shadow-skill", "Shadow Skill", "From shadow.")
	createTestSkill(t, claudeDir, "claude-skill", "Claude Skill", "From claude.")

	mgr := NewManager(shadowDir, claudeDir)
	mgr.LoadAll()

	if len(mgr.List()) != 2 {
		t.Fatalf("expected 2 skills, got %d", len(mgr.List()))
	}

	// Remove from secondary (claude) dir
	err := mgr.Remove("claude-skill", SourceAgent)
	if err != nil {
		t.Fatalf("Remove from non-primary dir failed: %v", err)
	}

	// Should only have shadow-skill now
	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill after remove, got %d", len(skills))
	}
	if skills[0].Slug != "shadow-skill" {
		t.Errorf("remaining skill = %q, want shadow-skill", skills[0].Slug)
	}

	// Verify it's in claude's trash, not shadow's trash
	claudeTrash := filepath.Join(claudeDir, ".trash", "claude-skill")
	if _, err := os.Stat(claudeTrash); err != nil {
		t.Errorf("skill should be in claude trash (%s): %v", claudeTrash, err)
	}
	shadowTrash := filepath.Join(shadowDir, ".trash", "claude-skill")
	if _, err := os.Stat(shadowTrash); !os.IsNotExist(err) {
		t.Error("skill should NOT be in shadow trash")
	}
}

func TestManager_Remove_ProjectDir(t *testing.T) {
	agentDir := t.TempDir()
	baseProject := t.TempDir()
	projectDir := filepath.Join(baseProject, ".agents", "skills")
	os.MkdirAll(projectDir, 0o755)

	createTestSkill(t, agentDir, "base", "Base", "Agent skill.")
	createTestSkill(t, projectDir, "proj-skill", "Project Skill", "Project skill.")

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projectDir})

	if len(mgr.List()) != 2 {
		t.Fatalf("expected 2 skills, got %d", len(mgr.List()))
	}

	// Remove project skill
	err := mgr.Remove("proj-skill", SourceProject)
	if err != nil {
		t.Fatalf("Remove project skill failed: %v", err)
	}

	// Should only have base skill now
	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill, got %d", len(skills))
	}

	// Verify it's in project dir's trash
	projTrash := filepath.Join(projectDir, ".trash", "proj-skill")
	if _, err := os.Stat(projTrash); err != nil {
		t.Errorf("skill should be in project trash (%s): %v", projTrash, err)
	}
}

// ── Symlink Tests ─────────────────────────────────────────────────

func TestManager_ScanDir_SymlinkedSkill(t *testing.T) {
	// Real skill lives outside the scan directory
	realDir := t.TempDir()
	createTestSkill(t, realDir, "linked-skill", "Linked Skill", "From symlink.")

	// Scan dir with a symlink pointing to the real skill
	scanDir := t.TempDir()
	src := filepath.Join(realDir, "linked-skill")
	dst := filepath.Join(scanDir, "linked-skill")
	if err := os.Symlink(src, dst); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}

	mgr := NewManager(scanDir)
	if err := mgr.LoadAll(); err != nil {
		t.Fatalf("LoadAll failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill from symlink, got %d", len(skills))
	}
	if skills[0].Slug != "linked-skill" {
		t.Errorf("slug = %q, want linked-skill", skills[0].Slug)
	}
	if skills[0].Name != "Linked Skill" {
		t.Errorf("name = %q, want Linked Skill", skills[0].Name)
	}
}

func TestManager_ScanDir_MixedRealAndSymlinked(t *testing.T) {
	// Real skill dir
	realSource := t.TempDir()
	createTestSkill(t, realSource, "remote-skill", "Remote Skill", "Remote content.")

	// Scan dir with one real skill and one symlinked
	scanDir := t.TempDir()
	createTestSkill(t, scanDir, "local-skill", "Local Skill", "Local content.")
	if err := os.Symlink(
		filepath.Join(realSource, "remote-skill"),
		filepath.Join(scanDir, "remote-skill"),
	); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}

	mgr := NewManager(scanDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 2 {
		t.Fatalf("expected 2 skills (1 real + 1 symlink), got %d", len(skills))
	}

	slugs := map[string]bool{}
	for _, s := range skills {
		slugs[s.Slug] = true
	}
	if !slugs["local-skill"] {
		t.Error("missing local-skill")
	}
	if !slugs["remote-skill"] {
		t.Error("missing remote-skill (symlinked)")
	}
}

func TestManager_ScanDir_BrokenSymlink(t *testing.T) {
	scanDir := t.TempDir()

	// Create a symlink pointing to a non-existent target
	if err := os.Symlink("/nonexistent/path/broken-skill", filepath.Join(scanDir, "broken-skill")); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}

	// Also add a valid skill so we can confirm it still loads
	createTestSkill(t, scanDir, "valid-skill", "Valid Skill", "Works fine.")

	mgr := NewManager(scanDir)
	if err := mgr.LoadAll(); err != nil {
		t.Fatalf("LoadAll failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill (broken symlink skipped), got %d", len(skills))
	}
	if skills[0].Slug != "valid-skill" {
		t.Errorf("slug = %q, want valid-skill", skills[0].Slug)
	}
}

func TestManager_ScanDir_SymlinkToFile(t *testing.T) {
	scanDir := t.TempDir()

	// Create a symlink that points to a file, not a directory
	tmpFile := filepath.Join(t.TempDir(), "not-a-dir.txt")
	os.WriteFile(tmpFile, []byte("hello"), 0o644)
	if err := os.Symlink(tmpFile, filepath.Join(scanDir, "file-link")); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}

	createTestSkill(t, scanDir, "real-skill", "Real Skill", "Content.")

	mgr := NewManager(scanDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill (symlink to file skipped), got %d", len(skills))
	}
}

func TestManager_SymlinkedSkill_WithScripts(t *testing.T) {
	// Real skill with scripts lives elsewhere
	realDir := t.TempDir()
	createTestSkillWithScripts(t, realDir, "scripted", "Scripted Skill")

	// Symlink it into the scan dir
	scanDir := t.TempDir()
	if err := os.Symlink(
		filepath.Join(realDir, "scripted"),
		filepath.Join(scanDir, "scripted"),
	); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}

	mgr := NewManager(scanDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill, got %d", len(skills))
	}
	if !skills[0].HasScripts {
		t.Error("symlinked skill should detect scripts/ directory")
	}

	tools := mgr.GetSkillTools()
	if len(tools) != 1 {
		t.Fatalf("expected 1 skill tool from symlink, got %d", len(tools))
	}
	if tools[0].Name() != "skill_scripted" {
		t.Errorf("tool name = %q, want skill_scripted", tools[0].Name())
	}
}

func TestManager_SymlinkedSkill_Dedup(t *testing.T) {
	// Real skill
	realDir := t.TempDir()
	createTestSkill(t, realDir, "shared", "Shared Real", "Real version.")

	// Primary dir has the real skill, secondary has a symlink to same slug
	primaryDir := t.TempDir()
	secondaryDir := t.TempDir()
	createTestSkill(t, primaryDir, "shared", "Shared Primary", "Primary version.")
	os.Symlink(filepath.Join(realDir, "shared"), filepath.Join(secondaryDir, "shared"))

	mgr := NewManager(primaryDir, secondaryDir)
	mgr.LoadAll()

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill (dedup), got %d", len(skills))
	}
	if skills[0].Name != "Shared Primary" {
		t.Errorf("expected primary to win dedup, got %q", skills[0].Name)
	}
}

// ── Helpers ────────────────────────────────────────────────────────

func createTestSkill(t *testing.T, baseDir, slug, name, content string) {
	t.Helper()
	skillDir := filepath.Join(baseDir, slug)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatalf("failed to create skill dir: %v", err)
	}

	md := "---\nname: " + name + "\ndescription: " + name + " skill\n---\n" + content
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(md), 0o644); err != nil {
		t.Fatalf("failed to write SKILL.md: %v", err)
	}
}

func createTestSkillWithScripts(t *testing.T, baseDir, slug, name string) {
	t.Helper()
	createTestSkill(t, baseDir, slug, name, "Content.")

	scriptsDir := filepath.Join(baseDir, slug, "scripts")
	if err := os.MkdirAll(scriptsDir, 0o755); err != nil {
		t.Fatalf("failed to create scripts dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(scriptsDir, "run.sh"),
		[]byte("#!/bin/bash\necho test"), 0o755); err != nil {
		t.Fatalf("failed to write run.sh: %v", err)
	}
}

// createTestSkillFull creates a skill with all metadata fields for catalog tests.
func createTestSkillFull(t *testing.T, baseDir, slug, name, description, content string, activation string, tags, keywords []string) {
	t.Helper()
	skillDir := filepath.Join(baseDir, slug)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatalf("failed to create skill dir: %v", err)
	}

	var md strings.Builder
	md.WriteString("---\n")
	md.WriteString("name: " + name + "\n")
	md.WriteString("description: " + description + "\n")
	if activation != "" {
		md.WriteString("activation: " + activation + "\n")
	}
	if len(tags) > 0 {
		md.WriteString("tags: " + strings.Join(tags, ", ") + "\n")
	}
	if len(keywords) > 0 {
		md.WriteString("keywords: " + strings.Join(keywords, ", ") + "\n")
	}
	md.WriteString("---\n")
	md.WriteString(content)

	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(md.String()), 0o644); err != nil {
		t.Fatalf("failed to write SKILL.md: %v", err)
	}
}

// ── Catalog Tests ────────────────────────────────────────────────

func TestManager_BuildCatalogSection_AutoOnly(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "pm-shadow", "PM Nitro", "Gerencia issues Jira", "## Workflow\n\n**Ready to Dev**", "auto", []string{"jira", "pm"}, nil)
	createTestSkillFull(t, dir, "debugging", "Debugging", "Método científico para debug", "## Processo\n\n**Reproduzir** bug.", "auto", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	if !strings.Contains(catalog, "PM Nitro") {
		t.Error("catalog should contain PM Nitro")
	}
	if !strings.Contains(catalog, "Debugging") {
		t.Error("catalog should contain Debugging")
	}
	if !strings.Contains(catalog, "`pm-shadow`") {
		t.Error("catalog should contain slug pm-shadow")
	}
	if !strings.Contains(catalog, "load_skill") {
		t.Error("catalog should contain load_skill preamble")
	}
}

func TestManager_BuildCatalogSection_ManualExcluded(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "visible", "Visible", "Visible skill", "Body.", "auto", nil, nil)
	createTestSkillFull(t, dir, "hidden", "Hidden", "Hidden skill", "Body.", "manual", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	// Visible should be in the main catalog
	if !strings.Contains(catalog, "Visible") {
		t.Error("catalog should contain auto skill")
	}
	// Hidden should NOT be in the main catalog entries
	if strings.Contains(catalog, "Hidden") {
		t.Error("manual skill should not appear in main catalog")
	}
}

func TestManager_BuildCatalogSection_ManualListed(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "hidden", "Hidden", "Hidden skill", "Body.", "manual", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	if !strings.Contains(catalog, "Manual-only skills") {
		t.Error("catalog should contain manual-only section")
	}
	if !strings.Contains(catalog, "- hidden") {
		t.Error("manual skill slug should be listed")
	}
}

func TestManager_BuildCatalogSection_MixedActivation(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "auto-skill", "Auto Skill", "Auto desc", "Body.", "auto", nil, nil)
	createTestSkillFull(t, dir, "manual-skill", "Manual Skill", "Manual desc", "Body.", "manual", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	if !strings.Contains(catalog, "Auto Skill") {
		t.Error("auto skill should be in catalog")
	}
	if strings.Contains(catalog, "Manual Skill") {
		t.Error("manual skill should not be in main entries")
	}
	if !strings.Contains(catalog, "- manual-skill") {
		t.Error("manual skill should be in manual-only section")
	}
}

func TestManager_BuildCatalogSection_Format(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "test", "Test Skill", "Does testing things", "Body.", "auto", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	// New format: - Name (`slug`) — description
	if !strings.Contains(catalog, "- Test Skill (`test`) — Does testing things") {
		t.Errorf("catalog should use new format, got: %s", catalog)
	}
}

func TestManager_BuildCatalogSection_NoDescription(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "bare", "Bare Skill", "", "Body.", "auto", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	// Without description: - **Name** (`slug`) with no dash separator
	if !strings.Contains(catalog, "- Bare Skill (`bare`)") {
		t.Errorf("catalog should contain skill without description, got: %s", catalog)
	}
	// The entry line itself should not have the em-dash separator
	for _, line := range strings.Split(catalog, "\n") {
		if strings.Contains(line, "bare") && strings.Contains(line, "—") {
			t.Error("no dash separator when description is empty")
		}
	}
}

func TestManager_BuildCatalogSection_ProjectShadows(t *testing.T) {
	agentDir := t.TempDir()
	projectDir := t.TempDir()

	createTestSkillFull(t, agentDir, "shared", "Shared Agent", "Agent version", "Body.", "auto", nil, nil)
	createTestSkillFull(t, projectDir, "shared", "Shared Project", "Project version", "Body.", "auto", nil, nil)

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projectDir})
	catalog := mgr.BuildCatalogSection()

	if !strings.Contains(catalog, "Project version") {
		t.Error("catalog should contain project skill")
	}
	if strings.Contains(catalog, "Agent version") {
		t.Error("agent skill should be shadowed")
	}
}

func TestManager_BuildCatalogSection_Filtered(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "a", "A", "A desc", "Body.", "auto", nil, nil)
	createTestSkillFull(t, dir, "b", "B", "B desc", "Body.", "auto", nil, nil)
	createTestSkillFull(t, dir, "c", "C", "C desc", "Body.", "auto", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSectionFiltered([]string{"a", "c"})

	if !strings.Contains(catalog, "`a`") {
		t.Error("catalog should contain skill a")
	}
	if strings.Contains(catalog, "`b`") {
		t.Error("catalog should NOT contain skill b")
	}
	if !strings.Contains(catalog, "`c`") {
		t.Error("catalog should contain skill c")
	}
}

func TestManager_BuildCatalogSection_Empty(t *testing.T) {
	mgr := NewManager(t.TempDir())
	catalog := mgr.BuildCatalogSection()
	if catalog != "" {
		t.Errorf("empty manager should return empty catalog, got %q", catalog)
	}
}

func TestManager_BuildCatalogSection_TokenEstimate(t *testing.T) {
	dir := t.TempDir()
	// Create 10 auto skills with descriptions
	for i := 0; i < 10; i++ {
		slug := fmt.Sprintf("skill-%d", i)
		name := fmt.Sprintf("Skill %d", i)
		desc := fmt.Sprintf("This is the description for skill number %d with some keywords", i)
		createTestSkillFull(t, dir, slug, name, desc, "## Heading\n\nSome body content.", "auto", nil, nil)
	}

	mgr := NewManager(dir)
	mgr.LoadAll()
	catalog := mgr.BuildCatalogSection()

	// Estimate tokens: chars / 4
	estimatedTokens := len(catalog) / 4
	if estimatedTokens > 2000 {
		t.Errorf("10 skills catalog = ~%d tokens, want < 2000", estimatedTokens)
	}
}

// ── FindSkillContent Tests ───────────────────────────────────────

func TestManager_FindSkillContent_BySlug(t *testing.T) {
	dir := t.TempDir()
	createTestSkill(t, dir, "pm-shadow", "PM Nitro", "Full instructions.")

	mgr := NewManager(dir)
	mgr.LoadAll()

	slug, name, content, found := mgr.FindSkillContent("pm-shadow")
	if !found {
		t.Fatal("skill should be found by slug")
	}
	if slug != "pm-shadow" || name != "PM Nitro" || content != "Full instructions." {
		t.Errorf("got slug=%q name=%q content=%q", slug, name, content)
	}
}

func TestManager_FindSkillContent_ByName(t *testing.T) {
	dir := t.TempDir()
	createTestSkill(t, dir, "pm-shadow", "PM Nitro", "Full instructions.")

	mgr := NewManager(dir)
	mgr.LoadAll()

	slug, _, _, found := mgr.FindSkillContent("PM Nitro")
	if !found {
		t.Fatal("skill should be found by name")
	}
	if slug != "pm-shadow" {
		t.Errorf("slug = %q", slug)
	}
}

func TestManager_FindSkillContent_CaseInsensitive(t *testing.T) {
	dir := t.TempDir()
	createTestSkill(t, dir, "pm-shadow", "PM Nitro", "Content.")

	mgr := NewManager(dir)
	mgr.LoadAll()

	for _, query := range []string{"PM-NITRO", "Pm-Nitro", "pm-shadow"} {
		t.Run(query, func(t *testing.T) {
			_, _, _, found := mgr.FindSkillContent(query)
			if !found {
				t.Errorf("skill should be found with query %q", query)
			}
		})
	}

	// Partial/wrong match should not work
	_, _, _, found := mgr.FindSkillContent("pm_shadow_extra")
	if found {
		t.Error("partial match should not work")
	}
}

func TestManager_FindSkillContent_DisabledSkipped(t *testing.T) {
	dir := t.TempDir()
	createTestSkill(t, dir, "disabled", "Disabled", "Content.")

	mgr := NewManager(dir)
	mgr.LoadAll()
	mgr.Toggle("agent:disabled", false)

	_, _, _, found := mgr.FindSkillContent("disabled")
	if found {
		t.Error("disabled skill should not be found")
	}
}

func TestManager_FindSkillContent_ProjectShadowsAgent(t *testing.T) {
	agentDir := t.TempDir()
	projectDir := t.TempDir()

	createTestSkill(t, agentDir, "shared", "Shared Agent", "Agent content.")
	createTestSkill(t, projectDir, "shared", "Shared Project", "Project content.")

	mgr := NewManager(agentDir)
	mgr.SetProjectDirs([]string{projectDir})

	_, _, content, found := mgr.FindSkillContent("shared")
	if !found {
		t.Fatal("skill should be found")
	}
	if content != "Project content." {
		t.Errorf("content = %q, want project content (shadow)", content)
	}
}

func TestManager_FindSkillContent_ManualSkillFound(t *testing.T) {
	dir := t.TempDir()
	createTestSkillFull(t, dir, "hidden", "Hidden", "Hidden desc", "Secret content.", "manual", nil, nil)

	mgr := NewManager(dir)
	mgr.LoadAll()

	_, _, content, found := mgr.FindSkillContent("hidden")
	if !found {
		t.Fatal("manual skill should be found via FindSkillContent")
	}
	if content != "Secret content." {
		t.Errorf("content = %q", content)
	}
}

func TestManager_FindSkillContent_NotFound(t *testing.T) {
	mgr := NewManager(t.TempDir())

	_, _, _, found := mgr.FindSkillContent("nonexistent")
	if found {
		t.Error("nonexistent skill should not be found")
	}
}

func TestSanitizeToolName(t *testing.T) {
	tests := []struct {
		input    string
		expected string
	}{
		{"skill_my-tool", "skill_my-tool"},
		{"skill:my-tool", "skill_my-tool"},
		{"skill_ui-ux-pro-max", "skill_ui-ux-pro-max"},
		{"name with spaces", "name_with_spaces"},
		{"name.with.dots", "name_with_dots"},
		{"name/with/slashes", "name_with_slashes"},
		{"valid_name-123", "valid_name-123"},
		{"UPPERCASE_OK", "UPPERCASE_OK"},
		{strings.Repeat("a", 200), strings.Repeat("a", 128)},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := sanitizeToolName(tt.input)
			if got != tt.expected {
				t.Errorf("sanitizeToolName(%q) = %q, want %q", tt.input, got, tt.expected)
			}
		})
	}
}

// ─── filterByAllowed / filterByExcluded / projectSlugSet ─────────

func TestFilterByAllowed_NilAllowsAll(t *testing.T) {
	skills := []Skill{
		{Slug: "a", Source: SourceAgent, Enabled: true},
		{Slug: "b", Source: SourceAgent, Enabled: true},
	}
	got := filterByAllowed(skills, nil)
	if len(got) != 2 {
		t.Fatalf("expected 2, got %d", len(got))
	}
}

func TestFilterByAllowed_FiltersCorrectly(t *testing.T) {
	skills := []Skill{
		{Slug: "keep", Source: SourceAgent, Enabled: true},
		{Slug: "drop", Source: SourceAgent, Enabled: true},
	}
	allowed := map[string]bool{"keep": true}
	got := filterByAllowed(skills, allowed)
	if len(got) != 1 || got[0].Slug != "keep" {
		t.Fatalf("expected [keep], got %v", got)
	}
}

func TestFilterByExcluded_NilExcludesNone(t *testing.T) {
	skills := []Skill{
		{Slug: "a", Source: SourceAgent, Enabled: true},
		{Slug: "b", Source: SourceProject, Enabled: true},
	}
	got := filterByExcluded(skills, nil)
	if len(got) != 2 {
		t.Fatalf("expected 2, got %d", len(got))
	}
}

func TestFilterByExcluded_RemovesCorrectly(t *testing.T) {
	skills := []Skill{
		{Slug: "keep", Source: SourceAgent, Enabled: true},
		{Slug: "drop", Source: SourceProject, Enabled: true},
	}
	excluded := map[string]bool{skills[1].UniqueID(): true}
	got := filterByExcluded(skills, excluded)
	if len(got) != 1 || got[0].Slug != "keep" {
		t.Fatalf("expected [keep], got %v", got)
	}
}

func TestProjectSlugSet(t *testing.T) {
	skills := []Skill{
		{Slug: "shared", Source: SourceAgent, Enabled: true},
		{Slug: "shared", Source: SourceProject, Enabled: true},
		{Slug: "agent-only", Source: SourceAgent, Enabled: true},
	}
	set := projectSlugSet(skills)
	if !set["shared"] {
		t.Error("expected shared in set")
	}
	if set["agent-only"] {
		t.Error("agent-only should not be in set")
	}
}

// ─── BuildPromptSectionExcluding / BuildCatalogSectionExcluding ──

func TestManager_BuildPromptSectionExcluding(t *testing.T) {
	mgr := NewManager(t.TempDir())
	mgr.skills = []*Skill{
		{Slug: "a", Source: SourceAgent, Enabled: true, Name: "A", Content: "content-a"},
		{Slug: "b", Source: SourceAgent, Enabled: true, Name: "B", Content: "content-b"},
	}
	excluded := []string{mgr.skills[1].UniqueID()}
	result := mgr.BuildPromptSectionExcluding(excluded)
	if !strings.Contains(result, "A") {
		t.Error("expected skill A in result")
	}
	if strings.Contains(result, "## B") {
		t.Error("skill B should be excluded")
	}
}

func TestManager_BuildCatalogSectionExcluding(t *testing.T) {
	mgr := NewManager(t.TempDir())
	mgr.skills = []*Skill{
		{Slug: "a", Source: SourceAgent, Enabled: true, Name: "A", Description: "desc-a"},
		{Slug: "b", Source: SourceAgent, Enabled: true, Name: "B", Description: "desc-b"},
	}
	excluded := []string{mgr.skills[0].UniqueID()}
	result := mgr.BuildCatalogSectionExcluding(excluded)
	if strings.Contains(result, "A (`a`)") {
		t.Error("skill A should be excluded")
	}
	if !strings.Contains(result, "B (`b`)") {
		t.Error("expected skill B in result")
	}
}

func TestManager_BuildPromptSectionFilteredExcluding(t *testing.T) {
	mgr := NewManager(t.TempDir())
	mgr.skills = []*Skill{
		{Slug: "a", Source: SourceAgent, Enabled: true, Name: "A", Content: "content-a"},
		{Slug: "b", Source: SourceAgent, Enabled: true, Name: "B", Content: "content-b"},
		{Slug: "c", Source: SourceAgent, Enabled: true, Name: "C", Content: "content-c"},
	}
	// Allow a and b, exclude b → only a remains
	result := mgr.BuildPromptSectionFilteredExcluding(
		[]string{"a", "b"},
		[]string{mgr.skills[1].UniqueID()},
	)
	if !strings.Contains(result, "A") {
		t.Error("expected skill A")
	}
	if strings.Contains(result, "## B") {
		t.Error("skill B should be excluded")
	}
	if strings.Contains(result, "## C") {
		t.Error("skill C should be filtered out (not in allowed)")
	}
}

// TestManager_OverlappingAgentAndProjectDirs verifies that when the same
// directory appears in both agentDirs and projectDirs (e.g. workDir == $HOME),
// skills are loaded only once as "agent" — not duplicated as "project".
func TestManager_OverlappingAgentAndProjectDirs(t *testing.T) {
	sharedDir := t.TempDir()
	createTestSkill(t, sharedDir, "shared-skill", "Shared Skill", "Should appear once.")

	mgr := NewManager(sharedDir)
	if err := mgr.SetProjectDirs([]string{sharedDir}); err != nil {
		t.Fatalf("SetProjectDirs failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill, got %d (duplicate from overlapping dirs)", len(skills))
	}
	if skills[0].Source != SourceAgent {
		t.Errorf("source = %q, want %q (agent dir should win)", skills[0].Source, SourceAgent)
	}
	if skills[0].Slug != "shared-skill" {
		t.Errorf("slug = %q, want shared-skill", skills[0].Slug)
	}
}

// TestManager_OverlappingDirsWithExtraProjectSkills verifies that only the
// overlapping dir is skipped — non-overlapping project dirs still load normally.
func TestManager_OverlappingDirsWithExtraProjectSkills(t *testing.T) {
	sharedDir := t.TempDir()
	extraProjectDir := t.TempDir()

	createTestSkill(t, sharedDir, "agent-skill", "Agent Skill", "From agent dir.")
	createTestSkill(t, extraProjectDir, "project-skill", "Project Skill", "From project dir.")

	mgr := NewManager(sharedDir)
	if err := mgr.SetProjectDirs([]string{sharedDir, extraProjectDir}); err != nil {
		t.Fatalf("SetProjectDirs failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 2 {
		t.Fatalf("expected 2 skills, got %d", len(skills))
	}

	found := map[string]SkillSource{}
	for _, s := range skills {
		found[s.Slug] = s.Source
	}
	if found["agent-skill"] != SourceAgent {
		t.Errorf("agent-skill source = %q, want agent", found["agent-skill"])
	}
	if found["project-skill"] != SourceProject {
		t.Errorf("project-skill source = %q, want project", found["project-skill"])
	}
}

// TestManager_OverlappingDirsCleanPath verifies that path normalization
// catches overlaps even with trailing slashes or double slashes.
func TestManager_OverlappingDirsCleanPath(t *testing.T) {
	sharedDir := t.TempDir()
	createTestSkill(t, sharedDir, "test-skill", "Test Skill", "Content.")

	mgr := NewManager(sharedDir)
	dirtyPath := sharedDir + "//"
	if err := mgr.SetProjectDirs([]string{dirtyPath}); err != nil {
		t.Fatalf("SetProjectDirs failed: %v", err)
	}

	skills := mgr.List()
	if len(skills) != 1 {
		t.Fatalf("expected 1 skill (dirty path should still be detected as overlap), got %d", len(skills))
	}
	if skills[0].Source != SourceAgent {
		t.Errorf("source = %q, want agent", skills[0].Source)
	}
}
