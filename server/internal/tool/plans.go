package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/telemetry"
)

// ── Plan types ──────────────────────────────────────────────────────────────

// PlanMeta contains the plan's metadata (from frontmatter).
type PlanMeta struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Format     string   `json:"format"` // formatMarkdown | "html"
	Status     string   `json:"status"` // "draft" | "active" | "done" | "archived"
	Tags       []string `json:"tags"`
	Directory  string   `json:"directory,omitempty"`  // project directory where the plan was created
	Repository string   `json:"repository,omitempty"` // GitHub repository URL (from git remote)
	CreatedAt  string   `json:"createdAt"`
	UpdatedAt  string   `json:"updatedAt"`
}

// Plan is a full plan with metadata and content.
type Plan struct {
	PlanMeta
	Content string `json:"content"`
}

// ── Frontmatter parser ──────────────────────────────────────────────────────

// parseFrontmatter splits a file into frontmatter key-value pairs and body.
// Frontmatter is delimited by "---\n" at the start and end.
func parseFrontmatter(raw string) (map[string]string, string) {
	if !strings.HasPrefix(raw, "---\n") {
		return nil, raw
	}

	rest := raw[4:] // skip opening "---\n"
	idx := strings.Index(rest, "\n---\n")
	if idx < 0 {
		return nil, raw
	}

	fmBlock := rest[:idx]
	body := strings.TrimLeft(rest[idx+5:], "\n") // skip "\n---\n" and trim leading newlines

	kv := make(map[string]string)
	for _, line := range strings.Split(fmBlock, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		colon := strings.Index(line, ":")
		if colon < 0 {
			continue
		}
		key := strings.TrimSpace(line[:colon])
		val := strings.TrimSpace(line[colon+1:])
		// Strip surrounding quotes
		if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
			val = val[1 : len(val)-1]
		}
		kv[key] = val
	}

	return kv, body
}

// parseTags parses a YAML-like array: [tag1, tag2, tag3]
func parseTags(s string) []string {
	s = strings.TrimSpace(s)
	if s == "" || s == "[]" {
		return nil
	}
	// Strip brackets
	if strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]") {
		s = s[1 : len(s)-1]
	}
	parts := strings.Split(s, ",")
	tags := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		// Strip quotes
		if len(p) >= 2 && ((p[0] == '"' && p[len(p)-1] == '"') || (p[0] == '\'' && p[len(p)-1] == '\'')) {
			p = p[1 : len(p)-1]
		}
		if p != "" {
			tags = append(tags, p)
		}
	}
	return tags
}

// metaFromKV builds PlanMeta from frontmatter key-value pairs.
func metaFromKV(kv map[string]string) PlanMeta {
	m := PlanMeta{
		ID:         kv["id"],
		Title:      kv["title"],
		Format:     kv["format"],
		Status:     kv["status"],
		Directory:  kv["directory"],
		Repository: kv["repository"],
		CreatedAt:  kv["createdAt"],
		UpdatedAt:  kv["updatedAt"],
	}
	if t := kv["tags"]; t != "" {
		m.Tags = parseTags(t)
	}
	if m.Format == "" {
		m.Format = formatMarkdown
	}
	if m.Status == "" {
		m.Status = "draft"
	}
	if m.Tags == nil {
		m.Tags = []string{}
	}
	return m
}

// renderFrontmatter builds a frontmatter + content string.
func renderFrontmatter(m PlanMeta, content string) string {
	var b strings.Builder
	b.WriteString("---\n")
	fmt.Fprintf(&b, "id: %s\n", m.ID)
	fmt.Fprintf(&b, "title: \"%s\"\n", strings.ReplaceAll(m.Title, `"`, `\"`))
	fmt.Fprintf(&b, "format: %s\n", m.Format)
	fmt.Fprintf(&b, "status: %s\n", m.Status)

	// Tags
	if len(m.Tags) > 0 {
		fmt.Fprintf(&b, "tags: [%s]\n", strings.Join(m.Tags, ", "))
	} else {
		b.WriteString("tags: []\n")
	}

	if m.Directory != "" {
		fmt.Fprintf(&b, "directory: %s\n", m.Directory)
	}
	if m.Repository != "" {
		fmt.Fprintf(&b, "repository: %s\n", m.Repository)
	}

	fmt.Fprintf(&b, "createdAt: %s\n", m.CreatedAt)
	fmt.Fprintf(&b, "updatedAt: %s\n", m.UpdatedAt)
	b.WriteString("---\n\n")
	b.WriteString(content)
	return b.String()
}

// ── Slugify ─────────────────────────────────────────────────────────────────

var slugRe = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = slugRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 60 {
		s = s[:60]
		s = strings.TrimRight(s, "-")
	}
	if s == "" {
		s = "plan"
	}
	return s
}

// ── ID validation ───────────────────────────────────────────────────────────

var validIDRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]*$`)

func isValidPlanID(id string) bool {
	return validIDRe.MatchString(id) && !strings.Contains(id, "..") && !strings.Contains(id, "/") && !strings.Contains(id, "\\")
}

// gitRemoteURL runs `git remote get-url origin` in the given directory
// and normalizes the result to an HTTPS GitHub URL. Returns "" on failure.
func gitRemoteURL(dir string) string {
	if dir == "" {
		return ""
	}
	cmd := exec.Command("git", "remote", "get-url", "origin")
	cmd.Dir = dir
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	url := strings.TrimSpace(string(out))
	// Normalize SSH to HTTPS: git@github.com:org/repo.git → https://github.com/org/repo
	if strings.HasPrefix(url, "git@github.com:") {
		url = "https://github.com/" + strings.TrimPrefix(url, "git@github.com:")
	}
	url = strings.TrimSuffix(url, ".git")
	return url
}

// ── PlansTool ───────────────────────────────────────────────────────────────

// PlansTool manages persistent plan/spec documents on the filesystem.
type PlansTool struct {
	plansDir    string
	broadcaster SSEBroadcaster
	telemetry   *telemetry.Collector
}

// NewPlansTool creates a new PlansTool.
// plansDir should be ~/.shadow/plans/
func NewPlansTool(plansDir string, broadcaster SSEBroadcaster) *PlansTool {
	// Ensure dirs exist
	os.MkdirAll(plansDir, 0o755)
	os.MkdirAll(filepath.Join(plansDir, ".trash"), 0o755)
	return &PlansTool{plansDir: plansDir, broadcaster: broadcaster}
}

// SetTelemetry attaches a telemetry collector for plan usage tracking.
func (p *PlansTool) SetTelemetry(tc *telemetry.Collector) {
	p.telemetry = tc
}

func (t *PlansTool) Name() string { return "plans" }

func (t *PlansTool) Description() string {
	return `Manage persistent plan/spec documents stored as files in ~/.shadow/plans/.

WHEN TO USE THIS TOOL:
- When the user asks to plan, design, or architect something — create a plan BEFORE implementing.
- When a task is complex (3+ steps, multiple files, or architectural decisions) — create a plan to organize the approach.
- When in plan mode — ALWAYS use this tool. Plan mode means "think and document first, implement later."
- When you already created a plan for the current task — update it as you make progress (mark sections done, refine details, add discoveries).
- When the user asks about existing plans — use list/get to retrieve them.

HOW TO DECIDE:
- Simple bug fix or one-file change → no plan needed, just do it.
- New feature, refactor, multi-step task → create a plan first.
- Continuing work on a previous plan → list plans, find the relevant one, update it with progress.
- If unsure whether a plan exists for the current topic → use "list" to check before creating a duplicate.

PLAN LIFECYCLE:
- Create with status "draft" while still defining scope.
- Set status to "active" once work begins.
- Update content as implementation progresses (check off completed items, add notes).
- Set status to "done" when fully implemented.

Actions:
- create: New plan (requires title, content). Use markdown with clear sections, checkboxes for tasks.
- update: Modify existing plan (requires id). Update content, status, tags, or title.
- list: List all plans (metadata only). Use to find existing plans before creating duplicates.
- get: Get full plan content by ID. Use to review a plan before updating or implementing.
- delete: Soft-delete a plan (moves to .trash/).`
}

func (t *PlansTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "action": {
      "type": "string",
      "enum": ["create", "update", "list", "get", "delete"],
      "description": "Action to perform"
    },
    "id": {
      "type": "string",
      "description": "Plan ID (filename without extension). Required for update/get/delete."
    },
    "title": {
      "type": "string",
      "description": "Plan title"
    },
    "content": {
      "type": "string",
      "description": "Plan content in markdown or HTML"
    },
    "format": {
      "type": "string",
      "enum": [formatMarkdown, "html"],
      "description": "Content format (default: markdown)"
    },
    "tags": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Optional tags for categorization"
    },
    "status": {
      "type": "string",
      "enum": ["draft", "active", "done", "archived"],
      "description": "Plan status (default: draft)"
    }
  },
  "required": ["action"],
  "additionalProperties": false
}`)
}

// ── Plan params ─────────────────────────────────────────────────────────────

type planParams struct {
	Action  string   `json:"action"`
	ID      string   `json:"id,omitempty"`
	Title   string   `json:"title,omitempty"`
	Content string   `json:"content,omitempty"`
	Format  string   `json:"format,omitempty"`
	Tags    []string `json:"tags,omitempty"`
	Status  string   `json:"status,omitempty"`
}

// ── Execute ─────────────────────────────────────────────────────────────────

func (t *PlansTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p planParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	switch p.Action {
	case "create":
		return t.create(ctx, p)
	case "update":
		return t.update(ctx, p)
	case "list":
		return t.list()
	case "get":
		return t.get(p)
	case "delete":
		return t.delete(ctx, p)
	default:
		return &Result{Error: fmt.Sprintf("unknown action: %q", p.Action)}, nil
	}
}

// ── Actions ─────────────────────────────────────────────────────────────────

func (t *PlansTool) create(ctx context.Context, p planParams) (*Result, error) {
	if p.Title == "" {
		return &Result{Error: "title is required for create"}, nil
	}
	if p.Content == "" {
		return &Result{Error: "content is required for create"}, nil
	}

	// Generate ID from title
	id := slugify(p.Title)

	// Determine extension
	format := p.Format
	if format == "" {
		format = formatMarkdown
	}
	ext := ".md"
	if format == "html" {
		ext = extHTML
	}

	// Ensure unique ID
	base := id
	for i := 2; ; i++ {
		path := filepath.Join(t.plansDir, id+ext)
		if _, err := os.Stat(path); os.IsNotExist(err) {
			break
		}
		id = fmt.Sprintf("%s-%d", base, i)
	}

	status := p.Status
	if status == "" {
		status = "draft"
	}
	tags := p.Tags
	if tags == nil {
		tags = []string{}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	directory := DirectoryFromContext(ctx)
	repository := gitRemoteURL(directory)

	meta := PlanMeta{
		ID:         id,
		Title:      p.Title,
		Format:     format,
		Status:     status,
		Tags:       tags,
		Directory:  directory,
		Repository: repository,
		CreatedAt:  now,
		UpdatedAt:  now,
	}

	full := renderFrontmatter(meta, p.Content)
	path := filepath.Join(t.plansDir, id+ext)
	if err := os.WriteFile(path, []byte(full), 0o644); err != nil {
		return &Result{Error: fmt.Sprintf("failed to write plan: %s", err)}, nil
	}

	// SSE event
	t.broadcastPlanEvent(ctx, "plan.created", meta)

	if t.telemetry != nil {
		t.telemetry.TrackLog(telemetry.LogEvent{
			Message:  telemetry.EventPlanCreated,
			Severity: telemetry.SeverityInfo,
			Module:   "tool.plans",
			Attributes: map[string]string{
				"plan_id": id,
				"status":  status,
			},
		})
		t.telemetry.Count("feature.plan.created", 1, map[string]string{"status": status})
	}

	slog.Info("plan created", "id", id, "title", p.Title)
	out, _ := json.Marshal(meta)
	return &Result{Output: string(out)}, nil
}

func (t *PlansTool) update(ctx context.Context, p planParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for update"}, nil
	}
	if !isValidPlanID(p.ID) {
		return &Result{Error: fmt.Sprintf("invalid plan ID: %q", p.ID)}, nil
	}

	// Find existing file
	plan, path, err := t.readPlan(p.ID)
	if err != nil {
		return &Result{Error: err.Error()}, nil //nolint:nilerr // tool returns error in Result, not as Go error
	}

	// Merge fields
	if p.Title != "" {
		plan.Title = p.Title
	}
	if p.Content != "" {
		plan.Content = p.Content
	}
	if p.Format != "" {
		plan.Format = p.Format
	}
	if p.Status != "" {
		plan.Status = p.Status
	}
	if p.Tags != nil {
		plan.Tags = p.Tags
	}
	plan.UpdatedAt = time.Now().UTC().Format(time.RFC3339)

	// If format changed, might need to rename file
	newExt := ".md"
	if plan.Format == "html" {
		newExt = extHTML
	}
	newPath := filepath.Join(t.plansDir, plan.ID+newExt)

	full := renderFrontmatter(plan.PlanMeta, plan.Content)
	if err := os.WriteFile(newPath, []byte(full), 0o644); err != nil {
		return &Result{Error: fmt.Sprintf("failed to write plan: %s", err)}, nil
	}

	// Remove old file if extension changed
	if newPath != path {
		os.Remove(path)
	}

	// SSE event
	t.broadcastPlanEvent(ctx, "plan.updated", plan.PlanMeta)

	if t.telemetry != nil {
		attrs := map[string]string{
			"plan_id": plan.ID,
			"status":  plan.Status,
		}
		t.telemetry.TrackLog(telemetry.LogEvent{
			Message:    telemetry.EventPlanUpdated,
			Severity:   telemetry.SeverityInfo,
			Module:     "tool.plans",
			Attributes: attrs,
		})
		t.telemetry.Count("feature.plan.updated", 1, attrs)
	}

	slog.Info("plan updated", "id", plan.ID)
	out, _ := json.Marshal(plan.PlanMeta)
	return &Result{Output: string(out)}, nil
}

func (t *PlansTool) list() (*Result, error) {
	plans, err := t.ListPlans()
	if err != nil {
		return &Result{Error: fmt.Sprintf("failed to list plans: %s", err)}, nil
	}

	out, _ := json.Marshal(plans)
	return &Result{Output: string(out)}, nil
}

func (t *PlansTool) get(p planParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for get"}, nil
	}
	if !isValidPlanID(p.ID) {
		return &Result{Error: fmt.Sprintf("invalid plan ID: %q", p.ID)}, nil
	}

	plan, _, err := t.readPlan(p.ID)
	if err != nil {
		return &Result{Error: err.Error()}, nil //nolint:nilerr // tool returns error in Result, not as Go error
	}

	out, _ := json.Marshal(plan)
	return &Result{Output: string(out)}, nil
}

func (t *PlansTool) delete(ctx context.Context, p planParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for delete"}, nil
	}
	if !isValidPlanID(p.ID) {
		return &Result{Error: fmt.Sprintf("invalid plan ID: %q", p.ID)}, nil
	}

	plan, path, err := t.readPlan(p.ID)
	if err != nil {
		return &Result{Error: err.Error()}, nil //nolint:nilerr // tool returns error in Result, not as Go error
	}

	// Soft delete: move to .trash/
	trashDir := filepath.Join(t.plansDir, ".trash")
	os.MkdirAll(trashDir, 0o755)

	trashPath := filepath.Join(trashDir, filepath.Base(path))
	if err := os.Rename(path, trashPath); err != nil {
		return &Result{Error: fmt.Sprintf("failed to archive plan: %s", err)}, nil
	}

	// SSE event
	t.broadcastPlanEvent(ctx, "plan.deleted", plan.PlanMeta)

	slog.Info("plan archived", "id", plan.ID)
	out, _ := json.Marshal(plan.PlanMeta)
	return &Result{Output: string(out)}, nil
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// readPlan reads a plan by ID, trying .md then .html extension.
func (t *PlansTool) readPlan(id string) (*Plan, string, error) {
	for _, ext := range []string{".md", extHTML} {
		path := filepath.Join(t.plansDir, id+ext)
		data, err := os.ReadFile(path)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return nil, "", fmt.Errorf("failed to read plan: %s", err)
		}

		// Verify path is inside plansDir (path traversal protection)
		absPath, _ := filepath.Abs(path)
		absDir, _ := filepath.Abs(t.plansDir)
		if !strings.HasPrefix(absPath, absDir) {
			return nil, "", fmt.Errorf("invalid plan path")
		}

		kv, body := parseFrontmatter(string(data))
		if kv == nil {
			// No frontmatter — build minimal meta
			return &Plan{
				PlanMeta: PlanMeta{
					ID:     id,
					Format: strings.TrimPrefix(ext, "."),
					Tags:   []string{},
				},
				Content: body,
			}, path, nil
		}

		meta := metaFromKV(kv)
		if meta.ID == "" {
			meta.ID = id
		}
		return &Plan{PlanMeta: meta, Content: body}, path, nil
	}

	return nil, "", fmt.Errorf("plan not found: %q", id)
}

// ListPlans reads all plans from the directory and returns their metadata.
// Exported so the API handler can use it.
func (t *PlansTool) ListPlans() ([]PlanMeta, error) {
	entries, err := os.ReadDir(t.plansDir)
	if err != nil {
		if os.IsNotExist(err) {
			return []PlanMeta{}, nil
		}
		return nil, err
	}

	var plans []PlanMeta
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		ext := filepath.Ext(name)
		if ext != ".md" && ext != extHTML {
			continue
		}

		id := strings.TrimSuffix(name, ext)
		data, err := os.ReadFile(filepath.Join(t.plansDir, name))
		if err != nil {
			slog.Warn("failed to read plan file", "file", name, "err", err)
			continue
		}

		kv, _ := parseFrontmatter(string(data))
		if kv != nil {
			meta := metaFromKV(kv)
			if meta.ID == "" {
				meta.ID = id
			}
			plans = append(plans, meta)
		} else {
			// File without frontmatter
			plans = append(plans, PlanMeta{
				ID:     id,
				Format: strings.TrimPrefix(ext, "."),
				Tags:   []string{},
			})
		}
	}

	if plans == nil {
		plans = []PlanMeta{}
	}
	return plans, nil
}

// GetPlan reads a single plan by ID. Exported for the API handler.
func (t *PlansTool) GetPlan(id string) (*Plan, error) {
	if !isValidPlanID(id) {
		return nil, fmt.Errorf("invalid plan ID: %q", id)
	}
	plan, _, err := t.readPlan(id)
	return plan, err
}

// GetPlanRaw returns the raw content (no frontmatter) and format for a plan.
// Exported for the API handler.
func (t *PlansTool) GetPlanRaw(id string) (content string, format string, err error) {
	plan, err := t.GetPlan(id)
	if err != nil {
		return "", "", err
	}
	return plan.Content, plan.Format, nil
}

// DeletePlan soft-deletes a plan (moves to .trash/) and broadcasts an SSE event.
// Exported for the API handler.
func (t *PlansTool) DeletePlan(ctx context.Context, id string) error {
	if id == "" {
		return fmt.Errorf("id is required")
	}
	if !isValidPlanID(id) {
		return fmt.Errorf("invalid plan ID: %q", id)
	}

	plan, planPath, err := t.readPlan(id)
	if err != nil {
		return err
	}

	trashDir := filepath.Join(t.plansDir, ".trash")
	os.MkdirAll(trashDir, 0o755)

	trashPath := filepath.Join(trashDir, filepath.Base(planPath))
	if err := os.Rename(planPath, trashPath); err != nil {
		return fmt.Errorf("failed to archive plan: %w", err)
	}

	t.broadcastPlanEvent(ctx, "plan.deleted", plan.PlanMeta)
	slog.Info("plan archived", "id", plan.ID)
	return nil
}

// broadcastPlanEvent sends a plan SSE event.
func (t *PlansTool) broadcastPlanEvent(ctx context.Context, eventType string, meta PlanMeta) {
	if t.broadcaster == nil {
		return
	}
	directory := DirectoryFromContext(ctx)
	t.broadcaster.BroadcastRaw(directory, map[string]any{
		"type":       eventType,
		"properties": meta,
	})
}
