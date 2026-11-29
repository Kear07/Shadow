package skills

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)


const (
	testSkillDesc = "A cool skill"
	testSkillName = "my-skill"
	testSkillSlug = "my-slug"
)
// ── splitFrontmatter ──────────────────────────────────────────────

func TestSplitFrontmatter_Normal(t *testing.T) {
	input := "---\nname: test\ndescription: hello\n---\nBody content here."
	fm, body := splitFrontmatter(input)
	if fm != "name: test\ndescription: hello" {
		t.Errorf("frontmatter = %q, want %q", fm, "name: test\ndescription: hello")
	}
	if body != "Body content here." {
		t.Errorf("body = %q, want %q", body, "Body content here.")
	}
}

func TestSplitFrontmatter_NoFrontmatter(t *testing.T) {
	input := "Just plain content."
	fm, body := splitFrontmatter(input)
	if fm != "" {
		t.Errorf("frontmatter = %q, want empty", fm)
	}
	if body != "Just plain content." {
		t.Errorf("body = %q", body)
	}
}

func TestSplitFrontmatter_EmptyBody(t *testing.T) {
	input := "---\nname: test\n---\n"
	fm, body := splitFrontmatter(input)
	if fm != "name: test" {
		t.Errorf("frontmatter = %q", fm)
	}
	if body != "" {
		t.Errorf("body = %q, want empty", body)
	}
}

func TestSplitFrontmatter_NoClosingDashes(t *testing.T) {
	input := "---\nname: test\nThis has no closing dashes."
	fm, body := splitFrontmatter(input)
	if fm != "" {
		t.Errorf("frontmatter = %q, want empty (no closing ---)", fm)
	}
	if body != input {
		t.Errorf("body should be the entire input when no valid frontmatter")
	}
}

func TestSplitFrontmatter_WindowsLineEndings(t *testing.T) {
	input := "---\r\nname: test\r\n---\r\nBody here."
	fm, body := splitFrontmatter(input)
	// Windows \r\n: frontmatter will have trailing \r on lines
	if fm == "" {
		t.Errorf("frontmatter should be extracted (Windows line endings)")
	}
	if body != "Body here." {
		t.Errorf("body = %q, want %q", body, "Body here.")
	}
}

// ── parseFrontmatterInto ──────────────────────────────────────────

func TestParseFrontmatterInto_Basic(t *testing.T) {
	fm := "name: my-skill\ndescription: A cool skill"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Name != testSkillName {
		t.Errorf("Name = %q, want %q", s.Name, testSkillName)
	}
	if s.Description != testSkillDesc {
		t.Errorf("Description = %q, want %q", s.Description, testSkillDesc)
	}
}

func TestParseFrontmatterInto_QuotedValues(t *testing.T) {
	fm := "name: \"my-skill\"\ndescription: 'A cool skill'"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Name != testSkillName {
		t.Errorf("Name = %q, want %q", s.Name, testSkillName)
	}
	if s.Description != testSkillDesc {
		t.Errorf("Description = %q, want %q", s.Description, testSkillDesc)
	}
}

func TestParseFrontmatterInto_NestedMetadata(t *testing.T) {
	fm := "name: test\nmetadata:\n  author: John Doe\n  version: 1.0"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Metadata == nil {
		t.Fatal("Metadata should not be nil")
	}
	if s.Metadata["author"] != "John Doe" {
		t.Errorf("Metadata[author] = %q, want %q", s.Metadata["author"], "John Doe")
	}
	if s.Metadata["version"] != "1.0" {
		t.Errorf("Metadata[version] = %q, want %q", s.Metadata["version"], "1.0")
	}
}

func TestParseFrontmatterInto_AllowedToolsSpaceDelimited(t *testing.T) {
	fm := "name: test\nallowed-tools: bash read write"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if len(s.AllowedTools) != 3 {
		t.Fatalf("AllowedTools = %v, want [bash read write]", s.AllowedTools)
	}
	expected := []string{"bash", "read", "write"}
	for i, tool := range expected {
		if s.AllowedTools[i] != tool {
			t.Errorf("AllowedTools[%d] = %q, want %q", i, s.AllowedTools[i], tool)
		}
	}
}

func TestParseFrontmatterInto_AllowedToolsYAMLList(t *testing.T) {
	fm := "name: test\nallowed-tools:\n  - bash\n  - read\n  - write"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if len(s.AllowedTools) != 3 {
		t.Fatalf("AllowedTools = %v, want [bash read write]", s.AllowedTools)
	}
}

func TestParseFrontmatterInto_EmptyDescription(t *testing.T) {
	fm := "name: test\ndescription:"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Name != "test" {
		t.Errorf("Name = %q", s.Name)
	}
	if s.Description != "" {
		t.Errorf("Description = %q, want empty", s.Description)
	}
}

// ── YAML Block Scalar ───────────────────────────────────────

func TestParseFrontmatterInto_FoldedScalarDescription(t *testing.T) {
	fm := "name: api-testing\ndescription: >\n  Executa testes de API REST automatizados\n  com coleta de evidências completas.\n  Use quando o usuário pedir para testar uma API.\nmetadata:\n  author: shadow"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Name != "api-testing" {
		t.Errorf("Name = %q", s.Name)
	}
	// Folded scalar: lines joined with spaces
	if !strings.Contains(s.Description, "Executa testes de API REST automatizados") {
		t.Errorf("Description should contain first line, got %q", s.Description)
	}
	if !strings.Contains(s.Description, "com coleta de evidências completas.") {
		t.Errorf("Description should contain second line, got %q", s.Description)
	}
	// Should be folded (spaces not newlines)
	if strings.Contains(s.Description, "\n") {
		t.Errorf("Folded scalar should join lines with spaces, got %q", s.Description)
	}
	// Metadata after the block scalar should still parse
	if s.Metadata == nil || s.Metadata["author"] != "shadow" {
		t.Errorf("Metadata after block scalar should parse, got %v", s.Metadata)
	}
}

func TestParseFrontmatterInto_LiteralScalarDescription(t *testing.T) {
	fm := "name: test\ndescription: |\n  Line one.\n  Line two.\nlicense: MIT"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	// Literal scalar: lines joined with newlines
	if !strings.Contains(s.Description, "Line one.") {
		t.Errorf("Description should contain first line, got %q", s.Description)
	}
	if !strings.Contains(s.Description, "\n") {
		t.Errorf("Literal scalar should preserve newlines, got %q", s.Description)
	}
	// Fields after the block scalar should still parse
	if s.License != "MIT" {
		t.Errorf("License after block scalar should parse, got %q", s.License)
	}
}

func TestParseFrontmatterInto_LicenseAndCompatibility(t *testing.T) {
	fm := "name: test\nlicense: MIT\ncompatibility: Claude, GPT-4"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.License != "MIT" {
		t.Errorf("License = %q, want %q", s.License, "MIT")
	}
	if s.Compatibility != "Claude, GPT-4" {
		t.Errorf("Compatibility = %q, want %q", s.Compatibility, "Claude, GPT-4")
	}
}

// ── isValidSlug ──────────────────────────────────────────────────

func TestIsValidSlug(t *testing.T) {
	tests := []struct {
		slug  string
		valid bool
	}{
		{"code-review", true},
		{"my-skill-123", true},
		{"a", true},
		{"a.b", true},
		{"a_b", true},
		{"My-Skill", true}, // uppercase allowed
		{strings.Repeat("a", 64), true},  // exactly at limit
		{"", false},
		{"-starts-with-dash", false},
		{".hidden", false},
		{"_underscore-start", false},
		{"has spaces", false},
		{"has/slash", false},
		{"../traversal", false},
		{strings.Repeat("a", 65), false}, // over limit
	}

	for _, tt := range tests {
		t.Run(tt.slug, func(t *testing.T) {
			got := isValidSlug(tt.slug)
			if got != tt.valid {
				t.Errorf("isValidSlug(%q) = %v, want %v", tt.slug, got, tt.valid)
			}
		})
	}
}

// ── ParseSkillDir ─────────────────────────────────────────────────

func TestParseSkillMD_NameFallbackToSlug(t *testing.T) {
	skill, err := ParseSkillMD("---\ndescription: no name here\n---\nBody.", testSkillSlug, SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Name != testSkillSlug {
		t.Errorf("Name = %q, want slug fallback %q", skill.Name, testSkillSlug)
	}
	if skill.Description != "no name here" {
		t.Errorf("Description = %q", skill.Description)
	}
}

func TestParseSkillMD_NoFrontmatter(t *testing.T) {
	skill, err := ParseSkillMD("Just body content.", "bare", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Name != "bare" {
		t.Errorf("Name = %q, want %q", skill.Name, "bare")
	}
	if skill.Content != "Just body content." {
		t.Errorf("Content = %q", skill.Content)
	}
}

func TestParseSkillDir_ValidSkill(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, testSkillName)
	os.MkdirAll(skillDir, 0o755)

	content := `---
name: my-skill
description: A test skill
---
Do things carefully.`
	os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(content), 0o644)

	skill, err := ParseSkillDir(skillDir, SourceAgent)
	if err != nil {
		t.Fatalf("ParseSkillDir failed: %v", err)
	}

	if skill.Slug != testSkillName {
		t.Errorf("Slug = %q", skill.Slug)
	}
	if skill.Name != testSkillName {
		t.Errorf("Name = %q", skill.Name)
	}
	if skill.Description != "A test skill" {
		t.Errorf("Description = %q", skill.Description)
	}
	if skill.Content != "Do things carefully." {
		t.Errorf("Content = %q", skill.Content)
	}
	if skill.Source != SourceAgent {
		t.Errorf("Source = %q", skill.Source)
	}
	if !skill.Enabled {
		t.Error("should be enabled by default")
	}
}

func TestParseSkillDir_WithScripts(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, "tool-skill")
	scriptsDir := filepath.Join(skillDir, "scripts")
	os.MkdirAll(scriptsDir, 0o755)

	os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: tool-skill\n---\nContent."), 0o644)
	os.WriteFile(filepath.Join(scriptsDir, "run.sh"), []byte("#!/bin/bash\necho hello"), 0o755)

	skill, err := ParseSkillDir(skillDir, SourceProject)
	if err != nil {
		t.Fatalf("ParseSkillDir failed: %v", err)
	}

	if !skill.HasScripts {
		t.Error("should have scripts")
	}
	if skill.Source != SourceProject {
		t.Errorf("Source = %q", skill.Source)
	}
}

func TestParseSkillDir_MissingSKILLmd(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, "empty")
	os.MkdirAll(skillDir, 0o755)

	_, err := ParseSkillDir(skillDir, SourceAgent)
	if err == nil {
		t.Error("should error when SKILL.md is missing")
	}
}

func TestParseSkillDir_AllowedTools(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, "restricted")
	os.MkdirAll(skillDir, 0o755)

	content := `---
name: restricted
allowed-tools: bash read write
---
Only use these tools.`
	os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(content), 0o644)

	skill, err := ParseSkillDir(skillDir, SourceAgent)
	if err != nil {
		t.Fatalf("ParseSkillDir failed: %v", err)
	}

	if len(skill.AllowedTools) != 3 {
		t.Errorf("AllowedTools = %v, want [bash read write]", skill.AllowedTools)
	}
}

// ── Activation ──────────────────────────────────────────────────

func TestParseSkillMD_ActivationAuto(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\nactivation: auto\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Activation != ActivationAuto {
		t.Errorf("Activation = %q, want %q", skill.Activation, ActivationAuto)
	}
}

func TestParseSkillMD_ActivationManual(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\nactivation: manual\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Activation != ActivationManual {
		t.Errorf("Activation = %q, want %q", skill.Activation, ActivationManual)
	}
}

func TestParseSkillMD_ActivationDefault(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Activation != ActivationAuto {
		t.Errorf("Activation = %q, want %q (default)", skill.Activation, ActivationAuto)
	}
}

func TestParseSkillMD_ActivationCaseInsensitive(t *testing.T) {
	tests := []struct {
		input string
		want  SkillActivation
	}{
		{"MANUAL", ActivationManual},
		{"Manual", ActivationManual},
		{"AUTO", ActivationAuto},
		{"Auto", ActivationAuto},
	}
	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			skill, err := ParseSkillMD("---\nname: test\nactivation: "+tt.input+"\n---\nBody.", "test", SourceAgent)
			if err != nil {
				t.Fatal(err)
			}
			if skill.Activation != tt.want {
				t.Errorf("Activation = %q, want %q", skill.Activation, tt.want)
			}
		})
	}
}

// ── Tags ──────────────────────────────────────────────────────

func TestParseSkillMD_TagsInline(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\ntags: jira, issues, pm\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"jira", "issues", "pm"}
	if len(skill.Tags) != len(want) {
		t.Fatalf("Tags = %v, want %v", skill.Tags, want)
	}
	for i, w := range want {
		if skill.Tags[i] != w {
			t.Errorf("Tags[%d] = %q, want %q", i, skill.Tags[i], w)
		}
	}
}

func TestParseSkillMD_TagsList(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\ntags:\n  - jira\n  - issues\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if len(skill.Tags) != 2 {
		t.Fatalf("Tags = %v, want [jira issues]", skill.Tags)
	}
	if skill.Tags[0] != "jira" || skill.Tags[1] != "issues" {
		t.Errorf("Tags = %v", skill.Tags)
	}
}

func TestParseSkillMD_TagsEmpty(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\n---\nBody.", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Tags != nil {
		t.Errorf("Tags = %v, want nil", skill.Tags)
	}
}

// ── Keywords ──────────────────────────────────────────────────

func TestParseSkillMD_KeywordsFrontmatterOverride(t *testing.T) {
	skill, err := ParseSkillMD("---\nname: test\nkeywords: debug, stacktrace\n---\n## Heading\n**Bold term**", "test", SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	// Frontmatter keywords should prevail, auto-extraction ignored
	if len(skill.Keywords) != 2 {
		t.Fatalf("Keywords = %v, want [debug stacktrace]", skill.Keywords)
	}
	if skill.Keywords[0] != "debug" || skill.Keywords[1] != "stacktrace" {
		t.Errorf("Keywords = %v", skill.Keywords)
	}
}

// ── Backward Compatibility ──────────────────────────────────

func TestParseSkillMD_MetadataCategoryPromoted(t *testing.T) {
	fm := "name: test\nmetadata:\n  author: shadow\n  category: security\n  version: 1.0"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Category != "security" {
		t.Errorf("Category = %q, want %q", s.Category, "security")
	}
	// Should also be in metadata map
	if s.Metadata["category"] != "security" {
		t.Errorf("Metadata[category] = %q", s.Metadata["category"])
	}
}

func TestParseSkillMD_MetadataTagsPromoted(t *testing.T) {
	fm := "name: test\nmetadata:\n  author: shadow\n  tags: api-testing,qa,security"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	want := []string{"api-testing", "qa", "security"}
	if len(s.Tags) != len(want) {
		t.Fatalf("Tags = %v, want %v", s.Tags, want)
	}
	for i, w := range want {
		if s.Tags[i] != w {
			t.Errorf("Tags[%d] = %q, want %q", i, s.Tags[i], w)
		}
	}
}

func TestParseSkillMD_MetadataCategoryAndTagsOptional(t *testing.T) {
	fm := "name: test\nmetadata:\n  author: shadow\n  version: 1.0"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	if s.Category != "" {
		t.Errorf("Category = %q, want empty", s.Category)
	}
	if s.Tags != nil {
		t.Errorf("Tags = %v, want nil", s.Tags)
	}
}

func TestParseSkillMD_TopLevelTagsMergeWithMetadataTags(t *testing.T) {
	fm := "name: test\ntags: top-level\nmetadata:\n  tags: from-metadata"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	// Both sources should be present
	found := map[string]bool{}
	for _, t := range s.Tags {
		found[t] = true
	}
	if !found["top-level"] {
		t.Error("missing top-level tag")
	}
	if !found["from-metadata"] {
		t.Error("missing metadata tag")
	}
}

func TestParseSkillMD_TopLevelCategoryOverridesMetadata(t *testing.T) {
	// Top-level category parsed first, metadata.category overwrites (last write wins)
	fm := "name: test\ncategory: top-cat\nmetadata:\n  category: meta-cat"
	s := &Skill{}
	parseFrontmatterInto(fm, s)

	// metadata is parsed after top-level, so metadata.category wins
	if s.Category != "meta-cat" {
		t.Errorf("Category = %q, want %q (metadata overwrites)", s.Category, "meta-cat")
	}
}

func TestParseSkillMD_BackwardCompat(t *testing.T) {
	// A SKILL.md with no new fields should work exactly as before
	skill, err := ParseSkillMD("---\nname: my-skill\ndescription: A cool skill\n---\nDo things.", testSkillSlug, SourceAgent)
	if err != nil {
		t.Fatal(err)
	}
	if skill.Activation != ActivationAuto {
		t.Errorf("Activation = %q, want %q", skill.Activation, ActivationAuto)
	}
	if skill.Tags != nil {
		t.Errorf("Tags = %v, want nil", skill.Tags)
	}
	// Keywords should be auto-extracted (may be nil if body has no headings/bold)
	if skill.Name != testSkillName {
		t.Errorf("Name = %q", skill.Name)
	}
	if skill.Description != testSkillDesc {
		t.Errorf("Description = %q", skill.Description)
	}
}
