package engine

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// renderTemplate tests
// ---------------------------------------------------------------------------

func TestRenderTemplateResolvesVars(t *testing.T) {
	tmpl := "Hello $%{user.name}%$, your role is $%{agent.role}%$."
	vars := map[string]string{
		"user.name":  "Luiz",
		"agent.role": "Staff Engineer",
	}
	got := renderTemplate(tmpl, vars)
	want := "Hello Luiz, your role is Staff Engineer."
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestRenderTemplateMissingVarBecomesEmpty(t *testing.T) {
	tmpl := "Name: $%{user.name}%$, Unknown: $%{missing.var}%$."
	vars := map[string]string{"user.name": "Ghost"}
	got := renderTemplate(tmpl, vars)
	want := "Name: Ghost, Unknown: ."
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestRenderTemplateRemovesEmptyTopLevelSection(t *testing.T) {
	tmpl := `<about-you>
Intro text.
</about-you>

<memory>
$%{memories_list}%$
</memory>

<reminder_instructions>
Be good.
</reminder_instructions>`

	vars := map[string]string{
		"memories_list": "", // empty → section should be removed
	}
	got := renderTemplate(tmpl, vars)

	if strings.Contains(got, "<memory>") {
		t.Error("empty <memory> section should have been removed")
	}
	if !strings.Contains(got, "<about-you>") {
		t.Error("<about-you> should be preserved (has content)")
	}
	if !strings.Contains(got, "<reminder_instructions>") {
		t.Error("<reminder_instructions> should be preserved (has content)")
	}
}

func TestRenderTemplatePreservesExampleInsideInstructions(t *testing.T) {
	tmpl := `<instructions>
Do things.

  <example context="workflow">
  user: Do X
  assistant: Done X
  </example>
</instructions>`

	vars := map[string]string{}
	got := renderTemplate(tmpl, vars)

	if !strings.Contains(got, "<example") {
		t.Error("<example> inside <instructions> should be preserved")
	}
	if !strings.Contains(got, "Do things.") {
		t.Error("instructions content should be preserved")
	}
}

func TestRenderTemplatePreservesNonEmptySection(t *testing.T) {
	tmpl := `<persona>
Name: $%{agent.name}%$
Role: $%{agent.role}%$
</persona>`

	vars := map[string]string{
		"agent.name": "Staff",
		"agent.role": "Dev",
	}
	got := renderTemplate(tmpl, vars)

	if !strings.Contains(got, "<persona>") {
		t.Error("non-empty <persona> should be preserved")
	}
	if !strings.Contains(got, "Name: Staff") {
		t.Error("resolved variable should appear")
	}
}

func TestRenderTemplateRemovesMultipleEmptySections(t *testing.T) {
	tmpl := `<skills>
$%{active_skills}%$
</skills>

<memory>
$%{memories_list}%$
</memory>

<reminder_instructions>
Stay alert.
</reminder_instructions>`

	vars := map[string]string{
		"active_skills": "",
		"memories_list": "",
	}
	got := renderTemplate(tmpl, vars)

	if strings.Contains(got, "<skills>") {
		t.Error("empty <skills> should be removed")
	}
	if strings.Contains(got, "<memory>") {
		t.Error("empty <memory> should be removed")
	}
	if !strings.Contains(got, "<reminder_instructions>") {
		t.Error("<reminder_instructions> should remain")
	}
}

// ---------------------------------------------------------------------------
// parseBehaviorSections tests
// ---------------------------------------------------------------------------

func TestParseBehaviorSectionsEmpty(t *testing.T) {
	got := parseBehaviorSections("")
	if got.Objective != "" || got.Specialties != "" || got.Limits != "" {
		t.Errorf("empty input should produce empty sections, got %+v", got)
	}
}

func TestParseBehaviorSectionsNoHeaders(t *testing.T) {
	behavior := "I do everything.\nI'm great at stuff."
	got := parseBehaviorSections(behavior)
	if got.Objective != behavior {
		t.Errorf("no headers → entire text should be objective, got %q", got.Objective)
	}
	if got.Specialties != "" || got.Limits != "" {
		t.Error("no headers → specialties and limits should be empty")
	}
}

func TestParseBehaviorSectionsAllHeadersPT(t *testing.T) {
	behavior := `## Objetivo
Resolver problemas técnicos.

## Especialidades
- Go
- TypeScript

## Limites
- Não alterar >5 arquivos`

	got := parseBehaviorSections(behavior)

	if !strings.Contains(got.Objective, "Resolver problemas") {
		t.Errorf("objective should contain 'Resolver problemas', got %q", got.Objective)
	}
	if !strings.Contains(got.Specialties, "Go") {
		t.Errorf("specialties should contain 'Go', got %q", got.Specialties)
	}
	if !strings.Contains(got.Limits, "Não alterar") {
		t.Errorf("limits should contain 'Não alterar', got %q", got.Limits)
	}
}

func TestParseBehaviorSectionsAllHeadersEN(t *testing.T) {
	behavior := `## Objective
Solve technical problems.

## Specialties
- Go
- TypeScript

## Limits
- Don't modify >5 files`

	got := parseBehaviorSections(behavior)

	if !strings.Contains(got.Objective, "Solve technical") {
		t.Errorf("objective: %q", got.Objective)
	}
	if !strings.Contains(got.Specialties, "Go") {
		t.Errorf("specialties: %q", got.Specialties)
	}
	if !strings.Contains(got.Limits, "Don't modify") {
		t.Errorf("limits: %q", got.Limits)
	}
}

func TestParseBehaviorSectionsPartialHeaders(t *testing.T) {
	behavior := `## Objetivo
Do the thing.

Some more context here.`

	got := parseBehaviorSections(behavior)

	if !strings.Contains(got.Objective, "Do the thing") {
		t.Errorf("objective: %q", got.Objective)
	}
	if !strings.Contains(got.Objective, "Some more context") {
		t.Errorf("trailing content should fall into objective: %q", got.Objective)
	}
	if got.Specialties != "" || got.Limits != "" {
		t.Error("partial headers — missing sections should be empty")
	}
}

func TestParseBehaviorSectionsMixedContentBeforeHeaders(t *testing.T) {
	behavior := `Preamble text before any header.

## Especialidades
- Debugging
- Code review

## Limites
- Max 3 files`

	got := parseBehaviorSections(behavior)

	if !strings.Contains(got.Objective, "Preamble text") {
		t.Errorf("preamble should be in objective: %q", got.Objective)
	}
	if !strings.Contains(got.Specialties, "Debugging") {
		t.Errorf("specialties: %q", got.Specialties)
	}
	if !strings.Contains(got.Limits, "Max 3 files") {
		t.Errorf("limits: %q", got.Limits)
	}
}

func TestParseBehaviorSectionsCaseInsensitive(t *testing.T) {
	behavior := `## OBJETIVO
Upper case header content.`

	got := parseBehaviorSections(behavior)
	if !strings.Contains(got.Objective, "Upper case") {
		t.Errorf("case-insensitive header should work: %q", got.Objective)
	}
}

// ---------------------------------------------------------------------------
// stripTagContent tests
// ---------------------------------------------------------------------------

func TestStripTagContentBasic(t *testing.T) {
	input := "<skills>\nBelow are active skills.\n\n## Git\nGit stuff\n</skills>"
	got := stripTagContent(input, "skills")
	if strings.Contains(got, "<skills>") {
		t.Error("should strip opening tag")
	}
	if strings.Contains(got, "</skills>") {
		t.Error("should strip closing tag")
	}
	if !strings.Contains(got, "Git stuff") {
		t.Error("should preserve inner content")
	}
}

func TestStripTagContentEmpty(t *testing.T) {
	got := stripTagContent("", "skills")
	if got != "" {
		t.Errorf("empty input should return empty, got %q", got)
	}
}

func TestStripTagContentNoWrapper(t *testing.T) {
	input := "Just plain text"
	got := stripTagContent(input, "skills")
	if got != input {
		t.Errorf("no wrapper should return as-is, got %q", got)
	}
}

func TestStripSkillsContentRemovesPreamble(t *testing.T) {
	input := "<skills>\nBelow are active skills. Follow their instructions when relevant.\n\n## Git\nGit workflow\n</skills>"
	got := stripSkillsContent(input)
	if strings.Contains(got, "Below are active skills") {
		t.Error("preamble should be removed")
	}
	if !strings.Contains(got, "## Git") {
		t.Error("skill entries should be preserved")
	}
}

// ---------------------------------------------------------------------------
// Template variable pattern tests
// ---------------------------------------------------------------------------

func TestVarPatternMatches(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{"$%{user.name}%$", "user.name"},
		{"$%{agent.slider_block}%$", "agent.slider_block"},
		{"$%{working_directory.path}%$", "working_directory.path"},
	}
	for _, tc := range cases {
		matches := varPattern.FindStringSubmatch(tc.input)
		if len(matches) < 2 || matches[1] != tc.want {
			t.Errorf("pattern should match %q → %q, got %v", tc.input, tc.want, matches)
		}
	}
}

func TestVarPatternDoesNotMatchInvalid(t *testing.T) {
	invalid := []string{
		"${user.name}$",   // wrong delimiters
		"$%{User.name}%$", // uppercase start
		"$%{}%$",          // empty
		"$%{123.name}%$",  // starts with digit
	}
	for _, s := range invalid {
		if varPattern.MatchString(s) {
			t.Errorf("should NOT match %q", s)
		}
	}
}

// ---------------------------------------------------------------------------
// Full template render with the actual embedded template
// ---------------------------------------------------------------------------

func TestSystemPromptTemplateEmbedded(t *testing.T) {
	if systemPromptTemplate == "" {
		t.Fatal("systemPromptTemplate should be loaded via go:embed")
	}

	// Verify key structural elements
	for _, tag := range []string{"<about-you>", "<soul>", "<instructions>", "<security>", "<reminder_instructions>"} {
		if !strings.Contains(systemPromptTemplate, tag) {
			t.Errorf("embedded template missing %s", tag)
		}
	}

	// Verify variable placeholders exist
	for _, v := range []string{"user.name", "agent.name", "active_skills", "memories_list", "agents_list"} {
		placeholder := "$%{" + v + "}%$"
		if !strings.Contains(systemPromptTemplate, placeholder) {
			t.Errorf("embedded template missing placeholder %s", placeholder)
		}
	}
}

func TestRenderFullTemplateDefaultShadow(t *testing.T) {
	vars := map[string]string{
		"user.name":              "Test User",
		"user.email":             "test@example.com",
		"user.username":          "test.user",
		"user.os_arch":           "darwin/arm64",
		"user.shell":             "/bin/zsh",
		"user.machine":           "Apple M3",
		"working_directory.path": "/tmp/project",
		"agent.name":             "Ghost",
		"agent.role":             "",
		"agent.objective":        "",
		"agent.specialties":      "",
		"agent.limits":           "",
		"agent.slider_block":     buildSliderBlockFull(nil),
		"active_skills":          "",
		"memories_list":          "",
		"available_plugins":      "",
		"available_skills":       "",
		"agents_list":            "",
	}

	got := renderTemplate(systemPromptTemplate, vars)

	// Should contain resolved user info
	if !strings.Contains(got, "Test User") {
		t.Error("should contain resolved user name")
	}

	// Behaviour should be present (filled with default description)
	if !strings.Contains(got, "<behaviour>") {
		t.Error("<behaviour> should be present with default description")
	}
	if !strings.Contains(got, "Pensamento Crítico") {
		t.Error("default behaviour should contain balanced slider descriptions")
	}

	// Non-empty sections should remain
	if !strings.Contains(got, "<about-you>") {
		t.Error("<about-you> should be present")
	}
	if !strings.Contains(got, "<soul>") {
		t.Error("<soul> should be present")
	}
	if !strings.Contains(got, "<reminder_instructions>") {
		t.Error("<reminder_instructions> should be present (safety sandwich)")
	}

	// <example> inside <instructions> must survive
	if !strings.Contains(got, "<example") {
		t.Error("<example> inside <instructions> must be preserved")
	}
}

func TestRenderFullTemplateWithAgent(t *testing.T) {
	vars := map[string]string{
		"user.name":              "Dev",
		"user.email":             "dev@example.com",
		"user.username":          "dev",
		"user.os_arch":           "linux/amd64",
		"user.shell":             "/bin/bash",
		"user.machine":           "Linux VM",
		"working_directory.path": "/home/dev/project",
		"agent.name":             "Staff Engineer",
		"agent.role":             "Desenvolvedor Full Stack",
		"agent.objective":        "Resolver bugs com rapidez.",
		"agent.specialties":      "- Go\n- TypeScript",
		"agent.limits":           "- Max 5 arquivos",
		"agent.slider_block":     "**Pensamento Crítico:**\n- Desconfia de tudo.",
		"active_skills":          "## Git\nConventional commits.",
		"memories_list":          "- (fact) 2026-03-20: User prefers Go.",
		"available_plugins":      "- plugin-x: Description",
		"available_skills":       "- skill-y: Description",
		"agents_list":            "- **Reviewer** (QA)\n  id: `rev-1`",
	}

	got := renderTemplate(systemPromptTemplate, vars)

	// Persona should be populated
	if !strings.Contains(got, "Staff Engineer") {
		t.Error("agent name should be present")
	}
	if !strings.Contains(got, "Resolver bugs") {
		t.Error("agent objective should be present")
	}

	// Behaviour should NOT be removed (has content)
	if !strings.Contains(got, "<behaviour>") {
		t.Error("<behaviour> should be present when sliders are set")
	}
	if !strings.Contains(got, "Desconfia de tudo") {
		t.Error("slider content should be present")
	}

	// Skills should be populated
	if !strings.Contains(got, "Conventional commits") {
		t.Error("skills should be present")
	}

	// Memories should be populated
	if !strings.Contains(got, "User prefers Go") {
		t.Error("memories should be present")
	}
}

// ---------------------------------------------------------------------------
// stripContentItems tests
// ---------------------------------------------------------------------------

func TestStripContentItemsWithPreamble(t *testing.T) {
	input := `<available-plugins>
The following plugins are available but NOT installed. PROACTIVELY suggest installing a plugin.

- plugin-a (Plugin A): Does thing A
- plugin-b (Plugin B): Does thing B
</available-plugins>`

	got := stripContentItems(input, "available-plugins")
	if strings.Contains(got, "PROACTIVELY") {
		t.Error("preamble should be stripped")
	}
	if !strings.Contains(got, "- plugin-a") {
		t.Error("items should be preserved")
	}
	if !strings.Contains(got, "- plugin-b") {
		t.Error("all items should be preserved")
	}
}

func TestStripContentItemsMemories(t *testing.T) {
	input := `<long-term-memory>
Below are persistent memories from previous sessions. Use them for context continuity.
You can save new memories with the memory_save tool, search with memory_search, and list with memory_list.

- (fact) 2026-03-20 [go]: User prefers Go.
- (decision) 2026-03-21: Use go:embed.
</long-term-memory>`

	got := stripContentItems(input, "long-term-memory")
	if strings.Contains(got, "Below are persistent") {
		t.Error("memory preamble should be stripped")
	}
	if !strings.Contains(got, "(fact)") {
		t.Error("memory items should be preserved")
	}
}

func TestStripContentItemsAgents(t *testing.T) {
	input := `<available-agents>
Agents available for task delegation via the task tool's agent_id parameter.
When a task would benefit from a specific agent's expertise, pass their ID.

- **Reviewer** (QA)
  id: ` + "`rev-1`" + `
  Reviews code
</available-agents>`

	got := stripContentItems(input, "available-agents")
	if strings.Contains(got, "Agents available for task") {
		t.Error("agents preamble should be stripped")
	}
	if !strings.Contains(got, "**Reviewer**") {
		t.Error("agent entries should be preserved")
	}
}

func TestStripContentItemsEmpty(t *testing.T) {
	got := stripContentItems("", "skills")
	if got != "" {
		t.Errorf("empty input should return empty, got %q", got)
	}
}

func TestStripContentItemsNoItems(t *testing.T) {
	input := `<available-plugins>
The following plugins are available but NOT installed.
</available-plugins>`

	got := stripContentItems(input, "available-plugins")
	if got != "" {
		t.Errorf("no items should return empty, got %q", got)
	}
}

// ---------------------------------------------------------------------------
// buildWindowsShellGuidance tests
// ---------------------------------------------------------------------------

func TestBuildWindowsShellGuidance(t *testing.T) {
	got := buildWindowsShellGuidance()
	if !strings.Contains(got, "PowerShell") {
		t.Error("should mention PowerShell")
	}
	if !strings.Contains(got, "Get-ChildItem") {
		t.Error("should mention Get-ChildItem")
	}
	if !strings.Contains(got, "Windows") {
		t.Error("should mention Windows")
	}
}

// ---------------------------------------------------------------------------
// buildTemplateVars tests (integration with Engine)
// ---------------------------------------------------------------------------

func TestBuildTemplateVarsDefaultShadow(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	vars := eng.buildTemplateVars("test-session", "/tmp/project", nil)

	if vars["agent.name"] != "Ghost" {
		t.Errorf("default agent name should be Shadow, got %q", vars["agent.name"])
	}
	if vars["working_directory.path"] != "/tmp/project" {
		t.Errorf("working dir should be set, got %q", vars["working_directory.path"])
	}
	if vars["agent.slider_block"] == "" {
		t.Error("default Shadow should have slider block with level 3 descriptions")
	}
	if !strings.Contains(vars["agent.slider_block"], "Pensamento Crítico") {
		t.Error("slider block should contain category headers")
	}
}

func TestBuildTemplateVarsWithAgent(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	agent := &resolvedAgent{
		Agent: session.Agent{
			Name:     "Staff Engineer",
			Role:     "Dev",
			Behavior: "## Objetivo\nResolver bugs\n\n## Especialidades\n- Go\n\n## Limites\n- Max 5 files",
			Metadata: `{"sliders":{"critical_rigor":5,"frankness":4}}`,
		},
		resolvedPath: "test",
	}

	vars := eng.buildTemplateVars("test-session", "/home/dev", agent)

	if vars["agent.name"] != "Staff Engineer" {
		t.Errorf("agent name: %q", vars["agent.name"])
	}
	if vars["agent.role"] != "Dev" {
		t.Errorf("agent role: %q", vars["agent.role"])
	}
	if !strings.Contains(vars["agent.objective"], "Resolver bugs") {
		t.Errorf("objective: %q", vars["agent.objective"])
	}
	if !strings.Contains(vars["agent.specialties"], "Go") {
		t.Errorf("specialties: %q", vars["agent.specialties"])
	}
	if !strings.Contains(vars["agent.limits"], "Max 5 files") {
		t.Errorf("limits: %q", vars["agent.limits"])
	}
	// Custom sliders should appear
	if !strings.Contains(vars["agent.slider_block"], "Red Team") {
		t.Errorf("critical_rigor:5 should produce Red Team text, got: %q", vars["agent.slider_block"])
	}
}

func TestBuildTemplateVarsEmptyDirectory(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	vars := eng.buildTemplateVars("test-session", "", nil)

	if _, ok := vars["working_directory.path"]; ok && vars["working_directory.path"] != "" {
		t.Error("empty directory should not set working_directory.path")
	}
}

// ---------------------------------------------------------------------------
// buildSystemPromptV2 integration test
// ---------------------------------------------------------------------------

func TestBuildSystemPromptV2Basic(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	got := eng.buildSystemPromptV2("test-session", "/tmp/test", nil)

	if !strings.Contains(got, "<about-you>") {
		t.Error("V2 prompt should contain <about-you> tag")
	}
	if !strings.Contains(got, "<soul>") {
		t.Error("V2 prompt should contain <soul> tag")
	}
	if !strings.Contains(got, "<reminder_instructions>") {
		t.Error("V2 prompt should contain <reminder_instructions> (safety sandwich)")
	}
	if !strings.Contains(got, "Ghost") {
		t.Error("default session should have Shadow as agent name")
	}
	if !strings.Contains(got, "/tmp/test") {
		t.Error("working directory should be injected")
	}
}

func TestBuildSystemPromptV2WithAgent(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	agent := &resolvedAgent{
		Agent: session.Agent{
			Name: "Reviewer",
			Role: "QA",
			Behavior: "Review code carefully.",
		},
		resolvedPath: "test",
	}

	got := eng.buildSystemPromptV2("test-session", "/home/dev", agent)

	if !strings.Contains(got, "Reviewer") {
		t.Error("agent name should appear in prompt")
	}
	if !strings.Contains(got, "QA") {
		t.Error("agent role should appear in prompt")
	}
	if !strings.Contains(got, "Review code carefully") {
		t.Error("agent behavior should appear in objective")
	}
}

// ---------------------------------------------------------------------------
// buildTemplateVars — project_instructions coverage
// ---------------------------------------------------------------------------

func TestBuildTemplateVarsWithProjectInstructions(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	// Create a temp dir with an AGENTS.md
	projectDir := t.TempDir()
	os.WriteFile(filepath.Join(projectDir, "AGENTS.md"), []byte("Always use gofmt."), 0o644)

	vars := eng.buildTemplateVars("test-session", projectDir, nil)

	pi, ok := vars["project_instructions"]
	if !ok || pi == "" {
		t.Fatal("project_instructions should be set when instruction files exist")
	}
	if !strings.Contains(pi, "Always use gofmt.") {
		t.Errorf("project_instructions should contain AGENTS.md content, got %q", pi)
	}
}

func TestBuildTemplateVarsNoProjectInstructions(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	// Dir with no instruction files
	emptyDir := t.TempDir()
	vars := eng.buildTemplateVars("test-session", emptyDir, nil)

	if pi := vars["project_instructions"]; pi != "" {
		t.Errorf("project_instructions should be empty for dir without files, got %q", pi)
	}
}

// ---------------------------------------------------------------------------
// buildSystemPromptV2 — project_instructions in rendered output
// ---------------------------------------------------------------------------

func TestBuildSystemPromptV2WithProjectInstructions(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	projectDir := t.TempDir()
	os.WriteFile(filepath.Join(projectDir, "CLAUDE.md"), []byte("Prefer early returns."), 0o644)

	got := eng.buildSystemPromptV2("test-session", projectDir, nil)

	if !strings.Contains(got, "<project_instructions>") {
		t.Error("rendered prompt should contain <project_instructions> when files exist")
	}
	if !strings.Contains(got, "Prefer early returns.") {
		t.Error("rendered prompt should contain CLAUDE.md content")
	}
}

func TestBuildSystemPromptV2WithoutProjectInstructions(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	emptyDir := t.TempDir()
	got := eng.buildSystemPromptV2("test-session", emptyDir, nil)

	// The <project_instructions> section should be removed (it's in removableTags)
	if strings.Contains(got, "<project_instructions>") {
		t.Error("empty project_instructions section should be removed from rendered prompt")
	}
}

func TestBuildSystemPromptV2WithAgentSummary(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	agent := &resolvedAgent{
		Agent: session.Agent{
			Name:     "Arquiteto",
			Role:     "Arquiteto de Software",
			Behavior: "## Objetivo\nDesign de sistemas distribuídos",
			Metadata: `{"summary":"Especialista em trade-offs, escalabilidade e design patterns"}`,
		},
		resolvedPath: "test",
	}

	got := eng.buildSystemPromptV2("test-session", "/home/dev", agent)

	if !strings.Contains(got, "Especialista em trade-offs") {
		t.Error("agent summary from metadata should appear in prompt")
	}
}

func TestBuildSystemPromptV2WithoutSummary(t *testing.T) {
	prov := &mockProvider{id: "test-prov"}
	eng, _, _ := newTestEngine(t, prov)

	agent := &resolvedAgent{
		Agent: session.Agent{
			Name:     "Dev",
			Role:     "Backend",
			Behavior: "## Objetivo\nCode stuff",
		},
		resolvedPath: "test",
	}

	got := eng.buildSystemPromptV2("test-session", "/home/dev", agent)

	// Should still render fine with empty summary
	if !strings.Contains(got, "Dev") {
		t.Error("agent name should appear")
	}
	if !strings.Contains(got, "Code stuff") {
		t.Error("agent objective should appear")
	}
}

func TestParseMetadataSummary(t *testing.T) {
	tests := []struct {
		name     string
		metadata string
		want     string
	}{
		{"empty", "", ""},
		{"no summary", `{"sliders":{"critical_rigor":5}}`, ""},
		{"with summary", `{"summary":"Resumo do agente","sliders":{}}`, "Resumo do agente"},
		{"summary only", `{"summary":"Apenas summary"}`, "Apenas summary"},
		{"invalid json", `{broken`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := parseMetadataSummary(tt.metadata)
			if got != tt.want {
				t.Errorf("parseMetadataSummary(%q) = %q, want %q", tt.metadata, got, tt.want)
			}
		})
	}
}
