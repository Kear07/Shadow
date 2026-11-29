package skills

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

// Manager loads, caches and manages skills from both agent and project directories.
type Manager struct {
	mu          sync.RWMutex
	agentDirs   []string        // global skill dirs (e.g. ~/.shadow/skills/, ~/.agents/skills/, ~/.claude/skills/)
	projectDirs []string        // project skill dirs (e.g. {workDir}/.agents/skills/, {workDir}/.claude/skills/)
	skills      []*Skill        // all loaded skills
	disabled    map[string]bool // unique IDs that are disabled (from config)
	// cached skill tools — invalidated on reload
	cachedTools []*SkillTool
}

// NewManager creates a new skills manager.
// agentDirs are the global skills directories (e.g. ~/.shadow/skills/, ~/.agents/skills/, ~/.claude/skills/).
// The first directory is the "primary" one, used for creating new skills.
func NewManager(agentDirs ...string) *Manager {
	return &Manager{
		agentDirs: agentDirs,
		disabled:  make(map[string]bool),
	}
}

// LoadAll scans both agent and project directories and loads all skills.
func (m *Manager) LoadAll() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.loadAllLocked()
}

func (m *Manager) loadAllLocked() error {
	var all []*Skill

	// Build a set of cleaned agent dir paths so we can detect when a
	// project dir overlaps (e.g. workDir == $HOME → ~/.agents/skills/
	// appears in both agentDirs and projectDirs).
	agentDirSet := make(map[string]bool, len(m.agentDirs))
	for _, d := range m.agentDirs {
		agentDirSet[filepath.Clean(d)] = true
	}

	// Load agent skills from all agent directories.
	// Dedup by slug: first directory wins (primary dir has priority).
	seenAgent := make(map[string]bool)
	for _, dir := range m.agentDirs {
		agentSkills, err := m.scanDir(dir, SourceAgent)
		if err != nil {
			slog.Debug("skipping agent skills dir", "dir", dir, "err", err)
			continue
		}
		for _, s := range agentSkills {
			if seenAgent[s.Slug] {
				slog.Debug("skipping duplicate agent skill", "slug", s.Slug, "dir", dir)
				continue
			}
			seenAgent[s.Slug] = true
			all = append(all, s)
		}
	}

	// Load project skills from all project directories.
	// Dedup by slug: first directory wins.
	// Skip directories that already exist in agentDirs to avoid the same
	// skill appearing once as "agent" and again as "project".
	seenProject := make(map[string]bool)
	for _, dir := range m.projectDirs {
		if agentDirSet[filepath.Clean(dir)] {
			slog.Debug("skipping project skills dir that overlaps with agent dir", "dir", dir)
			continue
		}
		projectSkills, err := m.scanDir(dir, SourceProject)
		if err != nil {
			slog.Debug("skipping project skills dir", "dir", dir, "err", err)
			continue
		}
		for _, s := range projectSkills {
			if seenProject[s.Slug] {
				slog.Debug("skipping duplicate project skill", "slug", s.Slug, "dir", dir)
				continue
			}
			seenProject[s.Slug] = true
			all = append(all, s)
		}
	}

	// Apply disabled state
	for _, s := range all {
		if m.disabled[s.UniqueID()] {
			s.Enabled = false
		}
	}

	m.skills = all
	m.cachedTools = nil // invalidate tool cache
	slog.Info("skills loaded", "agent", countBySource(all, SourceAgent), "project", countBySource(all, SourceProject))
	return nil
}

// isDirEntry reports whether the given DirEntry represents a directory,
// following symlinks. os.DirEntry.IsDir() returns false for symlinks even
// when the target is a directory, so we use os.Stat (which follows symlinks)
// to get the real type. Broken symlinks return false and are logged.
func isDirEntry(dir string, entry os.DirEntry) bool {
	if entry.IsDir() {
		return true
	}
	if entry.Type()&os.ModeSymlink == 0 {
		return false
	}
	info, err := os.Stat(filepath.Join(dir, entry.Name()))
	if err != nil {
		slog.Debug("skipping broken symlink", "name", entry.Name(), "dir", dir, "err", err)
		return false
	}
	return info.IsDir()
}

// scanDir reads all skill subdirectories from the given path.
// It follows symlinks so that symlinked skill directories (common in
// cross-tool setups like ~/.agents/skills/) are discovered correctly.
func (m *Manager) scanDir(dir string, source SkillSource) ([]*Skill, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}

	toolName := toolFromDir(dir)
	var skills []*Skill
	for _, entry := range entries {
		if !isDirEntry(dir, entry) {
			continue
		}
		// Skip hidden directories
		if strings.HasPrefix(entry.Name(), ".") {
			continue
		}

		skillDir := filepath.Join(dir, entry.Name())
		skill, err := ParseSkillDir(skillDir, source)
		if err != nil {
			slog.Warn("failed to parse skill", "dir", skillDir, "err", err)
			continue
		}

		skill.SourceDir = dir
		skill.SourceTool = toolName
		skills = append(skills, skill)
	}

	return skills, nil
}

// SetProjectDirs updates the project skills directories and reloads.
// Called when the working directory changes (x-opencode-directory header).
func (m *Manager) SetProjectDirs(dirs []string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if slicesEqual(m.projectDirs, dirs) {
		return nil // no change
	}

	m.projectDirs = dirs
	return m.loadAllLocked()
}

// List returns all loaded skills (copies, safe for concurrent use).
func (m *Manager) List() []Skill {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Skill, len(m.skills))
	for i, s := range m.skills {
		out[i] = *s
	}
	return out
}

// GetActive returns only enabled skills (copies, safe for concurrent use).
func (m *Manager) GetActive() []Skill {
	m.mu.RLock()
	defer m.mu.RUnlock()

	var active []Skill
	for _, s := range m.skills {
		if s.Enabled {
			active = append(active, *s)
		}
	}
	return active
}

// BuildPromptSection generates the skills section to inject into the system prompt.
// Returns empty string if no active skills.
func (m *Manager) BuildPromptSection() string {
	return m.buildPromptSectionInternal(nil, nil)
}

// BuildPromptSectionFiltered generates the skills section like BuildPromptSection,
// but only includes skills whose slug matches one of the given slugs.
// If slugs is nil or empty, it behaves identically to BuildPromptSection (includes all).
func (m *Manager) BuildPromptSectionFiltered(slugs []string) string {
	if len(slugs) == 0 {
		return m.buildPromptSectionInternal(nil, nil)
	}
	allowed := make(map[string]bool, len(slugs))
	for _, s := range slugs {
		allowed[s] = true
	}
	return m.buildPromptSectionInternal(allowed, nil)
}

// BuildPromptSectionExcluding generates the skills section excluding skills
// whose UniqueID (source:slug) is in the excluded list.
// If excluded is nil or empty, it behaves identically to BuildPromptSection.
func (m *Manager) BuildPromptSectionExcluding(excludedUniqueIDs []string) string {
	if len(excludedUniqueIDs) == 0 {
		return m.buildPromptSectionInternal(nil, nil)
	}
	excluded := make(map[string]bool, len(excludedUniqueIDs))
	for _, id := range excludedUniqueIDs {
		excluded[id] = true
	}
	return m.buildPromptSectionInternal(nil, excluded)
}

// BuildPromptSectionFilteredExcluding generates the skills section including only
// skills whose slug is in the allowed list AND whose UniqueID is not in the excluded list.
func (m *Manager) BuildPromptSectionFilteredExcluding(allowedSlugs []string, excludedUniqueIDs []string) string {
	var allowed map[string]bool
	if len(allowedSlugs) > 0 {
		allowed = make(map[string]bool, len(allowedSlugs))
		for _, s := range allowedSlugs {
			allowed[s] = true
		}
	}
	var excluded map[string]bool
	if len(excludedUniqueIDs) > 0 {
		excluded = make(map[string]bool, len(excludedUniqueIDs))
		for _, id := range excludedUniqueIDs {
			excluded[id] = true
		}
	}
	return m.buildPromptSectionInternal(allowed, excluded)
}

// filterByAllowed keeps only skills whose slug is in the allowed set.
// Returns all skills unchanged when allowed is nil.
func filterByAllowed(skills []Skill, allowed map[string]bool) []Skill {
	if allowed == nil {
		return skills
	}
	filtered := make([]Skill, 0, len(skills))
	for _, s := range skills {
		if allowed[s.Slug] {
			filtered = append(filtered, s)
		}
	}
	return filtered
}

// filterByExcluded removes skills whose UniqueID is in the excluded set.
// Returns all skills unchanged when excluded is nil.
func filterByExcluded(skills []Skill, excluded map[string]bool) []Skill {
	if excluded == nil {
		return skills
	}
	filtered := make([]Skill, 0, len(skills))
	for _, s := range skills {
		if !excluded[s.UniqueID()] {
			filtered = append(filtered, s)
		}
	}
	return filtered
}

// projectSlugSet returns a set of slugs that have a project-source skill.
// Used to deduplicate: project skills shadow agent skills with the same slug.
func projectSlugSet(skills []Skill) map[string]bool {
	m := make(map[string]bool)
	for _, s := range skills {
		if s.Source == SourceProject {
			m[s.Slug] = true
		}
	}
	return m
}

// buildPromptSectionInternal is the shared implementation. If allowed is nil,
// all active skills are included; otherwise only skills whose slug is in the map.
// If excluded is non-nil, skills whose UniqueID is in the map are filtered out.
func (m *Manager) buildPromptSectionInternal(allowed map[string]bool, excluded map[string]bool) string {
	active := m.GetActive()
	active = filterByAllowed(active, allowed)
	active = filterByExcluded(active, excluded)
	if len(active) == 0 {
		return ""
	}

	projectSlugs := projectSlugSet(active)

	var sb strings.Builder
	sb.WriteString("<skills>\n")
	sb.WriteString("Below are active skills. Follow their instructions when relevant.\n\n")

	// Project skills first (more specific context)
	for _, s := range active {
		if s.Source == SourceProject {
			writeSkillEntry(&sb, &s)
		}
	}

	// Then agent skills (skip if shadowed by project skill with same slug)
	for _, s := range active {
		if s.Source == SourceAgent && !projectSlugs[s.Slug] {
			writeSkillEntry(&sb, &s)
		}
	}

	sb.WriteString("</skills>")

	// Warn if skills prompt section is very large (~chars/4 ≈ tokens)
	result := sb.String()
	estimatedTokens := len(result) / 4
	if estimatedTokens > 8000 {
		slog.Warn("skills prompt section is very large",
			"chars", len(result),
			"estimatedTokens", estimatedTokens,
			"activeSkills", len(active),
			"hint", "consider disabling some skills to reduce context usage",
		)
	}

	return result
}

func writeSkillEntry(sb *strings.Builder, s *Skill) {
	label := "agent"
	if s.Source == SourceProject {
		label = "project"
	}
	fmt.Fprintf(sb, "## %s (%s)\n", s.Name, label)
	if s.Description != "" {
		fmt.Fprintf(sb, "%s\n\n", s.Description)
	}
	if s.Content != "" {
		fmt.Fprintf(sb, "%s\n\n", s.Content)
	}
}

// ── Lightweight catalog for lazy loading ──────────────────────────

// BuildCatalogSection generates a lightweight skills catalog for prompt injection.
// Only includes skills with Activation==ActivationAuto in the main catalog.
// Skills with Activation==ActivationManual are listed separately.
func (m *Manager) BuildCatalogSection() string {
	return m.buildCatalogSectionInternal(nil, nil)
}

// BuildCatalogSectionFiltered is like BuildCatalogSection but only includes
// skills whose slug matches one of the given slugs.
func (m *Manager) BuildCatalogSectionFiltered(slugs []string) string {
	if len(slugs) == 0 {
		return m.buildCatalogSectionInternal(nil, nil)
	}
	allowed := make(map[string]bool, len(slugs))
	for _, s := range slugs {
		allowed[s] = true
	}
	return m.buildCatalogSectionInternal(allowed, nil)
}

// BuildCatalogSectionExcluding generates the catalog excluding skills whose
// UniqueID is in the excluded list.
func (m *Manager) BuildCatalogSectionExcluding(excludedUniqueIDs []string) string {
	if len(excludedUniqueIDs) == 0 {
		return m.buildCatalogSectionInternal(nil, nil)
	}
	excluded := make(map[string]bool, len(excludedUniqueIDs))
	for _, id := range excludedUniqueIDs {
		excluded[id] = true
	}
	return m.buildCatalogSectionInternal(nil, excluded)
}

// BuildCatalogSectionFilteredExcluding generates the catalog including only
// skills whose slug is in the allowed list AND whose UniqueID is not excluded.
func (m *Manager) BuildCatalogSectionFilteredExcluding(allowedSlugs []string, excludedUniqueIDs []string) string {
	var allowed map[string]bool
	if len(allowedSlugs) > 0 {
		allowed = make(map[string]bool, len(allowedSlugs))
		for _, s := range allowedSlugs {
			allowed[s] = true
		}
	}
	var excluded map[string]bool
	if len(excludedUniqueIDs) > 0 {
		excluded = make(map[string]bool, len(excludedUniqueIDs))
		for _, id := range excludedUniqueIDs {
			excluded[id] = true
		}
	}
	return m.buildCatalogSectionInternal(allowed, excluded)
}

func (m *Manager) buildCatalogSectionInternal(allowed map[string]bool, excluded map[string]bool) string {
	active := m.GetActive()
	active = filterByAllowed(active, allowed)
	active = filterByExcluded(active, excluded)
	if len(active) == 0 {
		return ""
	}

	projectSlugs := projectSlugSet(active)

	var sb strings.Builder

	// Catalog preamble with load_skill instruction
	sb.WriteString("To load a skill's full instructions, call `load_skill` with the skill slug.\n")
	sb.WriteString("It returns the complete instructions as a tool result — apply them immediately.\n")
	sb.WriteString("Only load a skill when the task clearly matches its description. Load each skill once.\n")
	sb.WriteString("When the user writes @skill:{name}, always load that skill.\n\n")

	// Collect auto and manual skills separately
	var autoEntries []Skill
	var manualSlugs []string

	for _, s := range active {
		if s.Source == SourceAgent && projectSlugs[s.Slug] {
			continue // shadowed
		}
		switch s.Activation {
		case ActivationManual:
			manualSlugs = append(manualSlugs, s.Slug)
		default: // auto
			autoEntries = append(autoEntries, s)
		}
	}

	if len(autoEntries) > 0 {
		for _, s := range autoEntries {
			if s.Description == "" {
				slog.Warn("skill has no description, model may not activate it",
					"slug", s.Slug, "name", s.Name)
			}
			writeCatalogEntry(&sb, &s)
		}
	}

	if len(manualSlugs) > 0 {
		sb.WriteString("\nManual-only skills (use @skill:{name} to activate):\n")
		for _, slug := range manualSlugs {
			fmt.Fprintf(&sb, "- %s\n", slug)
		}
	}

	result := sb.String()
	estimatedTokens := len(result) / 4
	slog.Info("skills catalog section built",
		"autoSkills", len(autoEntries),
		"manualSkills", len(manualSlugs),
		"estimatedTokens", estimatedTokens,
	)
	return result
}

func writeCatalogEntry(sb *strings.Builder, s *Skill) {
	// Fixed format: - Name (`slug`) — description (single line)
	if s.Description != "" {
		// Normalize to single line — literal block scalars (|) may contain newlines
		desc := strings.Join(strings.Fields(s.Description), " ")
		fmt.Fprintf(sb, "- %s (`%s`) — %s\n", s.Name, s.Slug, desc)
	} else {
		fmt.Fprintf(sb, "- %s (`%s`)\n", s.Name, s.Slug)
	}
}

// Toggle enables or disables a skill by its unique ID (source:slug).
func (m *Manager) Toggle(uniqueID string, enabled bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if enabled {
		delete(m.disabled, uniqueID)
	} else {
		m.disabled[uniqueID] = true
	}

	for _, s := range m.skills {
		if s.UniqueID() == uniqueID {
			s.Enabled = enabled
			break
		}
	}

	m.cachedTools = nil // invalidate tool cache
}

// UpdateDisabled replaces the full set of disabled skill IDs.
// Called from the config change callback.
func (m *Manager) UpdateDisabled(disabled []string) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.disabled = make(map[string]bool, len(disabled))
	for _, id := range disabled {
		m.disabled[id] = true
	}

	// Apply to loaded skills
	for _, s := range m.skills {
		s.Enabled = !m.disabled[s.UniqueID()]
	}

	m.cachedTools = nil // invalidate tool cache
}

// GetDisabledIDs returns the list of currently disabled unique IDs.
func (m *Manager) GetDisabledIDs() []string {
	m.mu.RLock()
	defer m.mu.RUnlock()

	ids := make([]string, 0, len(m.disabled))
	for id := range m.disabled {
		ids = append(ids, id)
	}
	return ids
}

// validSlugRe matches valid skill slugs: alphanumeric with hyphens, dots, underscores.
// Must start with alphanumeric. Max 64 chars (skills.sh spec).
var validSlugRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)

// isValidSlug checks that a slug is safe for use as a directory name.
// Prevents path traversal, hidden directories, and invalid characters.
func isValidSlug(slug string) bool {
	return validSlugRe.MatchString(slug)
}

// Create creates a new skill in the agent directory from user input.
// It generates a proper SKILL.md with frontmatter.
func (m *Manager) Create(slug, name, description, content string) (*Skill, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if !isValidSlug(slug) {
		return nil, fmt.Errorf("invalid skill slug: %q", slug)
	}

	if len(m.agentDirs) == 0 {
		return nil, fmt.Errorf("no agent skills directory configured")
	}

	skillDir := filepath.Join(m.agentDirs[0], slug)
	if _, err := os.Stat(skillDir); err == nil {
		return nil, fmt.Errorf("skill %q already exists", slug)
	}

	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		return nil, fmt.Errorf("creating skill directory: %w", err)
	}

	// Build SKILL.md content with quoted values for YAML safety
	var md strings.Builder
	md.WriteString("---\n")
	fmt.Fprintf(&md, "name: %q\n", name)
	fmt.Fprintf(&md, "description: %q\n", description)
	md.WriteString("metadata:\n")
	md.WriteString("  author: ghost\n")
	md.WriteString("  version: \"1.0.0\"\n")
	md.WriteString("---\n\n")
	md.WriteString(content)
	md.WriteString("\n")

	skillMD := filepath.Join(skillDir, "SKILL.md")
	if err := os.WriteFile(skillMD, []byte(md.String()), 0o644); err != nil {
		return nil, fmt.Errorf("writing SKILL.md: %w", err)
	}

	// Reload (already holding lock)
	if err := m.loadAllLocked(); err != nil {
		return nil, fmt.Errorf("reloading after create: %w", err)
	}

	// Find and return the created skill (copy to avoid leaking internal pointer)
	for _, s := range m.skills {
		if s.Slug == slug && s.Source == SourceAgent {
			copy := *s
			return &copy, nil
		}
	}

	return nil, fmt.Errorf("skill created but not found after reload")
}

// Remove deletes a skill directory. Moves to .trash/ for safety.
func (m *Manager) Remove(slug string, source SkillSource) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if !isValidSlug(slug) {
		return fmt.Errorf("invalid skill slug: %q", slug)
	}

	var baseDir string
	switch source {
	case SourceAgent:
		// Find which agent dir contains this skill
		for _, d := range m.agentDirs {
			p := filepath.Join(d, slug)
			if _, err := os.Stat(p); err == nil {
				baseDir = d
				break
			}
		}
	case SourceProject:
		// Find which project dir contains this skill
		for _, d := range m.projectDirs {
			p := filepath.Join(d, slug)
			if _, err := os.Stat(p); err == nil {
				baseDir = d
				break
			}
		}
	default:
		return fmt.Errorf("unknown source: %s", source)
	}

	if baseDir == "" {
		return fmt.Errorf("skill %q not found in %s", slug, source)
	}

	skillDir := filepath.Join(baseDir, slug)

	// Move to .trash/ instead of deleting
	trashDir := filepath.Join(baseDir, ".trash")
	if err := os.MkdirAll(trashDir, 0o755); err != nil {
		return fmt.Errorf("creating trash dir: %w", err)
	}

	trashDest := filepath.Join(trashDir, slug)
	// If already in trash, remove old one
	os.RemoveAll(trashDest)

	if err := os.Rename(skillDir, trashDest); err != nil {
		return fmt.Errorf("moving skill to trash: %w", err)
	}

	slog.Info("skill moved to trash", "slug", slug, "source", source, "dest", trashDest)

	return m.loadAllLocked()
}

// AgentDir returns the primary agent skills directory path.
func (m *Manager) AgentDir() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if len(m.agentDirs) > 0 {
		return m.agentDirs[0]
	}
	return ""
}

// ProjectDir returns the primary project skills directory path.
func (m *Manager) ProjectDir() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if len(m.projectDirs) > 0 {
		return m.projectDirs[0]
	}
	return ""
}

func countBySource(skills []*Skill, source SkillSource) int {
	n := 0
	for _, s := range skills {
		if s.Source == source {
			n++
		}
	}
	return n
}

// slicesEqual returns true if two string slices have the same elements in order.
func slicesEqual(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// toolFromDir extracts the tool name from a skills directory path by
// walking its path segments and matching known dot-prefixed directory
// names (.shadow, .claude, .agents, etc.). This is more robust than
// substring matching because it only matches actual directory
// components, not partial names embedded in other segments.
func toolFromDir(dirPath string) string {
	knownTools := map[string]string{
		".shadow":     "shadow",
		".claude":   "claude",
		".agents":   "agents",
		".openai":   "openai",
		".copilot":  "copilot",
		".cursor":   "cursor",
		".windsurf": "windsurf",
	}

	// Walk path segments from deepest to root.
	dir := filepath.Clean(dirPath)
	for dir != "." && dir != filepath.Dir(dir) {
		segment := filepath.Base(dir)
		if name, ok := knownTools[segment]; ok {
			return name
		}
		dir = filepath.Dir(dir)
	}
	return "other"
}

// FindSkillContent looks up an active skill by slug or name (case-insensitive).
// Used by the load_skill tool to load full skill content on demand.
// Project skills shadow agent skills when slugs match.
func (m *Manager) FindSkillContent(query string) (slug, name, content string, found bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	queryLower := strings.ToLower(query)

	// First pass: exact slug match (case-insensitive)
	// Prefer project skills over agent skills (reverse iteration, project loaded last)
	var match *Skill
	for i := len(m.skills) - 1; i >= 0; i-- {
		s := m.skills[i]
		if !s.Enabled {
			continue
		}
		if strings.ToLower(s.Slug) == queryLower {
			match = s
			break
		}
	}

	// Second pass: name match if slug didn't hit (normalize spaces/hyphens)
	if match == nil {
		queryNorm := strings.ReplaceAll(queryLower, " ", "-")
		for i := len(m.skills) - 1; i >= 0; i-- {
			s := m.skills[i]
			if !s.Enabled {
				continue
			}
			nameNorm := strings.ReplaceAll(strings.ToLower(s.Name), " ", "-")
			if nameNorm == queryNorm {
				match = s
				break
			}
		}
	}

	if match == nil {
		return "", "", "", false
	}

	return match.Slug, match.Name, match.Content, true
}

// GetSkillTools returns Tool wrappers for all active skills that have scripts.
// Each returned SkillTool implements the tool.Tool interface.
// Results are cached until the next skill reload.
//
// When an agent skill and a project skill share the same slug, the project
// skill takes precedence (loaded later, overwrites in the dedup map).
func (m *Manager) GetSkillTools() []*SkillTool {
	m.mu.RLock()
	if m.cachedTools != nil {
		cached := m.cachedTools
		m.mu.RUnlock()
		return cached
	}
	m.mu.RUnlock()

	// Build the tools list (needs write lock to cache)
	m.mu.Lock()
	defer m.mu.Unlock()

	// Double-check after acquiring write lock
	if m.cachedTools != nil {
		return m.cachedTools
	}

	// Deduplicate by tool name — project skills override agent skills with same slug
	// because m.skills has agent first, project second.
	seen := make(map[string]*SkillTool)
	for _, s := range m.skills {
		if !s.Enabled {
			continue
		}
		if t := NewSkillTool(*s); t != nil {
			if prev, exists := seen[t.Name()]; exists {
				slog.Debug("skill tool name collision, overriding",
					"name", t.Name(),
					"prevSource", prev.skill.Source,
					"newSource", t.skill.Source,
				)
			}
			seen[t.Name()] = t
		}
	}
	tools := make([]*SkillTool, 0, len(seen))
	for _, t := range seen {
		tools = append(tools, t)
	}
	// Deterministic ordering for consistent tool registration
	sort.Slice(tools, func(i, j int) bool { return tools[i].Name() < tools[j].Name() })
	m.cachedTools = tools
	return tools
}

// GetSkillToolsExcluding returns skill tools excluding those whose UniqueID
// (source:slug) is in the excluded list. Filters the cached result from
// GetSkillTools, so the cache is not invalidated.
func (m *Manager) GetSkillToolsExcluding(excluded []string) []*SkillTool {
	all := m.GetSkillTools()
	if len(excluded) == 0 {
		return all
	}
	blocked := make(map[string]bool, len(excluded))
	for _, id := range excluded {
		blocked[id] = true
	}
	filtered := make([]*SkillTool, 0, len(all))
	for _, t := range all {
		if !blocked[t.skill.UniqueID()] {
			filtered = append(filtered, t)
		}
	}
	return filtered
}
