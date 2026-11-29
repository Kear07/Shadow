package tool

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

)

const testStatusActive = "active"

// mockBroadcaster records SSE events for assertions.
type mockBroadcaster struct {
	events []map[string]any
}

func (m *mockBroadcaster) BroadcastRaw(directory string, event any) {
	if e, ok := event.(map[string]any); ok {
		m.events = append(m.events, e)
	}
}

func setupPlansTest(t *testing.T) (*PlansTool, *mockBroadcaster, string) {
	t.Helper()
	dir := t.TempDir()
	bc := &mockBroadcaster{}
	pt := NewPlansTool(dir, bc)
	return pt, bc, dir
}

func execPlan(t *testing.T, pt *PlansTool, params map[string]any) *Result {
	t.Helper()
	data, err := json.Marshal(params)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.WithValue(context.Background(), DirectoryKey, "/tmp/test")
	result, err := pt.Execute(ctx, data)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

// ── Frontmatter parser tests ────────────────────────────────────────────────

func TestParseFrontmatter(t *testing.T) {
	raw := "---\nid: test-plan\ntitle: \"Test Plan\"\nformat: markdown\nstatus: active\ntags: [spec, v1]\ncreatedAt: 2026-01-01T00:00:00Z\nupdatedAt: 2026-01-01T00:00:00Z\n---\n\n# Hello World"
	kv, body := parseFrontmatter(raw)

	if kv == nil {
		t.Fatal("expected non-nil frontmatter")
	}
	if kv["id"] != "test-plan" {
		t.Errorf("expected id=test-plan, got %q", kv["id"])
	}
	if kv["title"] != "Test Plan" {
		t.Errorf("expected title='Test Plan', got %q", kv["title"])
	}
	if kv["format"] != formatMarkdown {
		t.Errorf("expected format=markdown, got %q", kv["format"])
	}
	if kv["status"] != testStatusActive {
		t.Errorf("expected status=active, got %q", kv["status"])
	}
	if !strings.Contains(body, "# Hello World") {
		t.Errorf("expected body to contain '# Hello World', got %q", body)
	}
}

func TestParseFrontmatter_NoFrontmatter(t *testing.T) {
	raw := "# Just a markdown file\n\nNo frontmatter here."
	kv, body := parseFrontmatter(raw)
	if kv != nil {
		t.Error("expected nil frontmatter for file without ---")
	}
	if body != raw {
		t.Error("body should equal raw input when no frontmatter")
	}
}

func TestParseTags(t *testing.T) {
	tests := []struct {
		input    string
		expected []string
	}{
		{"[spec, v1, tools]", []string{"spec", "v1", "tools"}},
		{"[]", nil},
		{"", nil},
		{`["quoted", 'single']`, []string{"quoted", "single"}},
		{"[solo]", []string{"solo"}},
	}

	for _, tc := range tests {
		got := parseTags(tc.input)
		if tc.expected == nil {
			if got != nil {
				t.Errorf("parseTags(%q) = %v, want nil", tc.input, got)
			}
			continue
		}
		if len(got) != len(tc.expected) {
			t.Errorf("parseTags(%q) = %v, want %v", tc.input, got, tc.expected)
			continue
		}
		for i := range got {
			if got[i] != tc.expected[i] {
				t.Errorf("parseTags(%q)[%d] = %q, want %q", tc.input, i, got[i], tc.expected[i])
			}
		}
	}
}

func TestSlugify(t *testing.T) {
	tests := []struct {
		input, expected string
	}{
		{"Hello World", "hello-world"},
		{"Specs: memory_get e cron", "specs-memory-get-e-cron"},
		{"  Spaces  ", "spaces"},
		{"UPPER CASE", "upper-case"},
		{"special!@#chars", "special-chars"},
		{"", "plan"},
	}

	for _, tc := range tests {
		got := slugify(tc.input)
		if got != tc.expected {
			t.Errorf("slugify(%q) = %q, want %q", tc.input, got, tc.expected)
		}
	}
}

func TestIsValidPlanID(t *testing.T) {
	valid := []string{"test-plan", "my_plan_v2", "abc123", "Plan-V1"}
	for _, id := range valid {
		if !isValidPlanID(id) {
			t.Errorf("isValidPlanID(%q) should be true", id)
		}
	}

	invalid := []string{"", "../evil", "a/b", "a\\b", ".hidden", "-dash"}
	for _, id := range invalid {
		if isValidPlanID(id) {
			t.Errorf("isValidPlanID(%q) should be false", id)
		}
	}
}

// ── Tool action tests ───────────────────────────────────────────────────────

func TestPlans_Create(t *testing.T) {
	pt, bc, dir := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Test Plan",
		"content": "# Test Plan\n\nHello world.",
		"tags":    []string{"spec", "test"},
		"status":  testStatusActive,
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	var created PlanMeta
	if err := json.Unmarshal([]byte(result.Output), &created); err != nil {
		t.Fatalf("resultado não é JSON válido: %s — output: %s", err, result.Output)
	}
	if created.ID != "test-plan" {
		t.Fatalf("esperava id 'test-plan', obteve: %q", created.ID)
	}
	// Verify file exists
	path := filepath.Join(dir, "test-plan.md")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("plan file not found: %s", err)
	}

	content := string(data)
	if !strings.Contains(content, "id: test-plan") {
		t.Error("file missing id in frontmatter")
	}
	if !strings.Contains(content, `title: "Test Plan"`) {
		t.Error("file missing title in frontmatter")
	}
	if !strings.Contains(content, "status: active") {
		t.Error("file missing status in frontmatter")
	}
	if !strings.Contains(content, "tags: [spec, test]") {
		t.Error("file missing tags in frontmatter")
	}
	if !strings.Contains(content, "# Test Plan") {
		t.Error("file missing content body")
	}

	// Verify SSE event
	if len(bc.events) != 1 {
		t.Fatalf("expected 1 SSE event, got %d", len(bc.events))
	}
	if bc.events[0]["type"] != "plan.created" {
		t.Errorf("expected plan.created event, got %q", bc.events[0]["type"])
	}
}

func TestPlans_CreateHTML(t *testing.T) {
	pt, _, dir := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Dashboard",
		"content": "<html><body>Hello</body></html>",
		"format":  "html",
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Verify .html extension
	path := filepath.Join(dir, "dashboard.html")
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("expected .html file: %s", err)
	}
}

func TestPlans_CreateDuplicate(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	// Create first
	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Duplicate",
		"content": "First.",
	})

	// Create second with same title
	result := execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Duplicate",
		"content": "Second.",
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	// Should get a different ID (duplicate-2)
	if !strings.Contains(result.Output, "duplicate-2") {
		t.Errorf("expected duplicate-2 in output, got: %s", result.Output)
	}
}

func TestPlans_CreateMissingTitle(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action":  "create",
		"content": "No title.",
	})

	if result.Error == "" {
		t.Error("expected error for missing title")
	}
}

func TestPlans_CreateMissingContent(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action": "create",
		"title":  "No Content",
	})

	if result.Error == "" {
		t.Error("expected error for missing content")
	}
}

func TestPlans_Update(t *testing.T) {
	pt, bc, _ := setupPlansTest(t)

	// Create
	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Update Me",
		"content": "Original.",
		"status":  "draft",
	})
	bc.events = nil // reset

	// Update content and status
	result := execPlan(t, pt, map[string]any{
		"action":  "update",
		"id":      "update-me",
		"content": "Updated content.",
		"status":  testStatusActive,
		"tags":    []string{"updated"},
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Verify
	plan, err := pt.GetPlan("update-me")
	if err != nil {
		t.Fatal(err)
	}
	if plan.Content != "Updated content." {
		t.Errorf("content not updated: %q", plan.Content)
	}
	if plan.Status != testStatusActive {
		t.Errorf("status not updated: %q", plan.Status)
	}
	if len(plan.Tags) != 1 || plan.Tags[0] != "updated" {
		t.Errorf("tags not updated: %v", plan.Tags)
	}
	if plan.Title != "Update Me" {
		t.Error("title should not have changed")
	}

	// Verify SSE event
	if len(bc.events) != 1 {
		t.Fatalf("expected 1 SSE event, got %d", len(bc.events))
	}
	if bc.events[0]["type"] != "plan.updated" {
		t.Errorf("expected plan.updated event, got %q", bc.events[0]["type"])
	}
}

func TestPlans_UpdateNotFound(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action":  "update",
		"id":      "nonexistent",
		"content": "Nope.",
	})

	if result.Error == "" {
		t.Error("expected error for nonexistent plan")
	}
}

func TestPlans_List(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	// Empty list — agora retorna JSON array vazio
	result := execPlan(t, pt, map[string]any{"action": "list"})
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	var emptyPlans []PlanMeta
	if err := json.Unmarshal([]byte(result.Output), &emptyPlans); err != nil {
		t.Fatalf("resultado não é JSON válido: %s — output: %s", err, result.Output)
	}
	if len(emptyPlans) != 0 {
		t.Errorf("esperava lista vazia, obteve %d planos", len(emptyPlans))
	}

	// Create two plans
	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Plan A",
		"content": "Content A.",
	})
	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Plan B",
		"content": "Content B.",
		"status":  testStatusActive,
	})

	// List
	result = execPlan(t, pt, map[string]any{"action": "list"})
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Parse response
	var plans []PlanMeta
	if err := json.Unmarshal([]byte(result.Output), &plans); err != nil {
		t.Fatalf("failed to parse list output: %s\nOutput: %s", err, result.Output)
	}
	if len(plans) != 2 {
		t.Fatalf("expected 2 plans, got %d", len(plans))
	}
}

func TestPlans_Get(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Get Me",
		"content": "# Get Me\n\nContent here.",
		"tags":    []string{"test"},
	})

	result := execPlan(t, pt, map[string]any{
		"action": "get",
		"id":     "get-me",
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	var plan Plan
	if err := json.Unmarshal([]byte(result.Output), &plan); err != nil {
		t.Fatalf("failed to parse get output: %s", err)
	}
	if plan.ID != "get-me" {
		t.Errorf("expected id=get-me, got %q", plan.ID)
	}
	if plan.Title != "Get Me" {
		t.Errorf("expected title='Get Me', got %q", plan.Title)
	}
	if !strings.Contains(plan.Content, "Content here.") {
		t.Errorf("expected content to contain 'Content here.', got %q", plan.Content)
	}
}

func TestPlans_GetNotFound(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action": "get",
		"id":     "nonexistent",
	})

	if result.Error == "" {
		t.Error("expected error for nonexistent plan")
	}
}

func TestPlans_Delete(t *testing.T) {
	pt, bc, dir := setupPlansTest(t)

	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Delete Me",
		"content": "Bye.",
	})
	bc.events = nil

	result := execPlan(t, pt, map[string]any{
		"action": "delete",
		"id":     "delete-me",
	})

	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Original should be gone
	if _, err := os.Stat(filepath.Join(dir, "delete-me.md")); !os.IsNotExist(err) {
		t.Error("expected original file to be removed")
	}

	// Should be in .trash/
	trashPath := filepath.Join(dir, ".trash", "delete-me.md")
	if _, err := os.Stat(trashPath); err != nil {
		t.Errorf("expected file in .trash/: %s", err)
	}

	// Verify SSE event
	if len(bc.events) != 1 {
		t.Fatalf("expected 1 SSE event, got %d", len(bc.events))
	}
	if bc.events[0]["type"] != "plan.deleted" {
		t.Errorf("expected plan.deleted event, got %q", bc.events[0]["type"])
	}

	// List should be empty — agora retorna JSON array vazio
	result = execPlan(t, pt, map[string]any{"action": "list"})
	var afterDelete []PlanMeta
	if err := json.Unmarshal([]byte(result.Output), &afterDelete); err != nil {
		t.Fatalf("resultado não é JSON válido: %s — output: %s", err, result.Output)
	}
	if len(afterDelete) != 0 {
		t.Errorf("esperava lista vazia após delete, obteve %d planos", len(afterDelete))
	}
}

func TestPlans_DeleteNotFound(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action": "delete",
		"id":     "nonexistent",
	})

	if result.Error == "" {
		t.Error("expected error for nonexistent plan")
	}
}

func TestPlans_InvalidID(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	for _, action := range []string{"get", "update", "delete"} {
		result := execPlan(t, pt, map[string]any{
			"action": action,
			"id":     "../traversal",
		})
		if result.Error == "" {
			t.Errorf("expected error for invalid ID in %s action", action)
		}
	}
}

func TestPlans_UnknownAction(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	result := execPlan(t, pt, map[string]any{
		"action": "explode",
	})

	if result.Error == "" {
		t.Error("expected error for unknown action")
	}
}

// ── Exported method tests ───────────────────────────────────────────────────

func TestPlans_GetPlanRaw(t *testing.T) {
	pt, _, _ := setupPlansTest(t)

	execPlan(t, pt, map[string]any{
		"action":  "create",
		"title":   "Raw Test",
		"content": "# Raw content",
	})

	content, format, err := pt.GetPlanRaw("raw-test")
	if err != nil {
		t.Fatal(err)
	}
	if format != formatMarkdown {
		t.Errorf("expected markdown format, got %q", format)
	}
	if !strings.Contains(content, "# Raw content") {
		t.Errorf("unexpected content: %q", content)
	}
}

func TestPlans_RenderAndParseFrontmatter_RoundTrip(t *testing.T) {
	meta := PlanMeta{
		ID:        "roundtrip",
		Title:     `Test "Quoted" Plan`,
		Format:    formatMarkdown,
		Status:    testStatusActive,
		Tags:      []string{"a", "b"},
		CreatedAt: "2026-01-01T00:00:00Z",
		UpdatedAt: "2026-01-02T00:00:00Z",
	}
	content := "# Hello\n\nWorld"

	rendered := renderFrontmatter(meta, content)
	kv, body := parseFrontmatter(rendered)

	if kv == nil {
		t.Fatal("expected frontmatter after round-trip")
	}
	if kv["id"] != "roundtrip" {
		t.Errorf("id: got %q", kv["id"])
	}
	if kv["status"] != testStatusActive {
		t.Errorf("status: got %q", kv["status"])
	}

	parsed := metaFromKV(kv)
	if len(parsed.Tags) != 2 || parsed.Tags[0] != "a" || parsed.Tags[1] != "b" {
		t.Errorf("tags: got %v", parsed.Tags)
	}
	if !strings.Contains(body, "# Hello") {
		t.Errorf("body: got %q", body)
	}
}

func TestMetaFromKV_DefaultFormat(t *testing.T) {
	kv := map[string]string{
		"id":    "test",
		"title": "Test",
		// format intentionally omitted → should default to formatMarkdown
	}
	meta := metaFromKV(kv)
	if meta.Format != formatMarkdown {
		t.Errorf("expected default format 'markdown', got %q", meta.Format)
	}
	if meta.Status != "draft" {
		t.Errorf("expected default status 'draft', got %q", meta.Status)
	}
	if meta.Tags == nil || len(meta.Tags) != 0 {
		t.Errorf("expected empty tags slice, got %v", meta.Tags)
	}
}

func TestMetaFromKV_ExplicitFormat(t *testing.T) {
	kv := map[string]string{
		"id":     "test",
		"format": "html",
		"status": testStatusActive,
		"tags":   "[a, b]",
	}
	meta := metaFromKV(kv)
	if meta.Format != "html" {
		t.Errorf("expected format 'html', got %q", meta.Format)
	}
	if meta.Status != testStatusActive {
		t.Errorf("expected status 'active', got %q", meta.Status)
	}
	if len(meta.Tags) != 2 || meta.Tags[0] != "a" || meta.Tags[1] != "b" {
		t.Errorf("expected tags [a, b], got %v", meta.Tags)
	}
}

// ── Telemetry metric tests ──────────────────────────────────────────────────

