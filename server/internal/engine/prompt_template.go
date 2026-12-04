package engine

import (
	_ "embed"
	"fmt"
	"log/slog"
	"os"
	"regexp"
	"strings"

	"github.com/kear07/ghost-server/internal/flags"
)

//go:embed system_prompt.md
var systemPromptTemplate string

// ---------------------------------------------------------------------------
// Template variable syntax: $%{var.name}%$
// ---------------------------------------------------------------------------

var varPattern = regexp.MustCompile(`\$%\{([a-z][a-z0-9_.]*)\}%\$`)

// ---------------------------------------------------------------------------
// Top-level XML tags eligible for empty-section removal.
// Only these are stripped when their content (after variable resolution)
// is pure whitespace. Sub-tags like <example> are NEVER removed.
// ---------------------------------------------------------------------------

var removableTags = map[string]bool{
	"about-you":             true,
	"soul":                  true,
	"platform":              true,
	"instructions":          true,
	"coding_discipline":     true,
	"tool_use":              true,
	"long_running_tasks":    true,
	"workflows":             true,
	"self_correction":       true,
	"security":              true,
	"operational_safety":    true,
	"prompt_injection":      true,
	"memory_instructions":   true,
	"user_profile":          true,
	"working_directory":      true,
	"project_instructions":   true,
	"persona":               true,
	"behaviour":             true,
	"skills":                true,
	"memory":                true,
	"available_suggestions": true,
	"available_agents":      true,
	"reminder_instructions": true,
}

// renderTemplate resolves $%{var}%$ placeholders and removes top-level
// sections whose content is empty after resolution. Sub-tags (e.g. <example>)
// are always preserved.
func renderTemplate(tmpl string, vars map[string]string) string {
	// Step 1: resolve variables — unresolved vars become ""
	rendered := varPattern.ReplaceAllStringFunc(tmpl, func(match string) string {
		key := varPattern.FindStringSubmatch(match)[1]
		return vars[key] // missing key → ""
	})

	// Step 2: remove top-level sections that are now empty
	for tag := range removableTags {
		close := "</" + tag + ">"

		// Handle tags with attributes (e.g. <persona priority="override">)
		openIdx := strings.Index(rendered, "<"+tag)
		if openIdx == -1 {
			continue
		}
		// Find end of opening tag
		openEnd := strings.Index(rendered[openIdx:], ">")
		if openEnd == -1 {
			continue
		}
		openEnd += openIdx + 1 // absolute position after '>'

		closeIdx := strings.Index(rendered, close)
		if closeIdx == -1 || closeIdx < openEnd {
			continue
		}

		content := rendered[openEnd:closeIdx]
		if isBlankContent(content) {
			// Remove the entire section including surrounding whitespace
			sectionStart := openIdx
			sectionEnd := closeIdx + len(close)
			// Trim trailing newlines after the closing tag
			for sectionEnd < len(rendered) && rendered[sectionEnd] == '\n' {
				sectionEnd++
			}
			// Trim leading newlines before the opening tag
			for sectionStart > 0 && rendered[sectionStart-1] == '\n' {
				sectionStart--
			}
			rendered = rendered[:sectionStart] + rendered[sectionEnd:]
		}
	}

	return strings.TrimSpace(rendered)
}

// isBlankContent returns true if s contains only whitespace and newlines.
func isBlankContent(s string) bool {
	return strings.TrimSpace(s) == ""
}

// ---------------------------------------------------------------------------
// Behavior parsing: ## Objetivo / ## Especialidades / ## Limites
// ---------------------------------------------------------------------------

// BehaviorSections holds the parsed sections from agent Behavior markdown.
type BehaviorSections struct {
	Objective   string
	Specialties string
	Limits      string
}

// headerAliases maps recognized section headers to their canonical field.
// Case-insensitive matching is done by lowercasing the header line.
var headerAliases = map[string]string{
	"## objetivo":       "objective",
	"## objective":      "objective",
	"## especialidades": "specialties",
	"## specialties":    "specialties",
	"## limites":        "limits",
	"## limits":         "limits",
}

// parseBehaviorSections extracts Objective, Specialties, and Limits from
// agent Behavior markdown using ## headers. Content not under a recognized
// header falls into Objective as fallback. If no headers are found, the
// entire Behavior becomes Objective.
func parseBehaviorSections(behavior string) BehaviorSections {
	if behavior == "" {
		return BehaviorSections{}
	}

	lines := strings.Split(behavior, "\n")
	sections := make(map[string][]string)
	currentSection := "objective" // default bucket for unheadered content

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		lower := strings.ToLower(trimmed)

		if field, ok := headerAliases[lower]; ok {
			currentSection = field
			continue // skip the header line itself
		}

		sections[currentSection] = append(sections[currentSection], line)
	}

	join := func(key string) string {
		lines, ok := sections[key]
		if !ok {
			return ""
		}
		return strings.TrimSpace(strings.Join(lines, "\n"))
	}

	return BehaviorSections{
		Objective:   join("objective"),
		Specialties: join("specialties"),
		Limits:      join("limits"),
	}
}

// ---------------------------------------------------------------------------
// Variable builder: assembles the map from runtime data
// ---------------------------------------------------------------------------

// buildTemplateVars creates the variable map for template rendering.
// agent may be nil (default Shadow session).
func (e *Engine) buildTemplateVars(sessionID, directory string, agent *resolvedAgent) map[string]string {
	vars := make(map[string]string, 24)

	// User profile
	if e.profileStore != nil {
		if profile, err := e.profileStore.GetProfile(); err == nil && profile != nil && profile.SetupComplete {
			vars["user.name"] = profile.Name
			vars["user.email"] = profile.Email
			vars["user.username"] = profile.Username
			vars["user.os_arch"] = profile.OS + "/" + profile.Arch
			vars["user.shell"] = profile.Shell
			vars["user.machine"] = profile.Machine
		}
	}

	// Working directory
	if directory != "" {
		vars["working_directory.path"] = sanitizeDirectoryForPrompt(directory)
	}

	// Project instruction files ($HOME/.agents, $HOME/.claude + workDir)
	homeDir, _ := os.UserHomeDir()
	if piContent := e.buildProjectInstructionsBlock(homeDir, directory); piContent != "" {
		// Strip the wrapper tag — the template already provides it.
		inner := stripTagContent(piContent, "project_instructions")
		vars["project_instructions"] = inner
	}

	// Agent/persona
	if agent != nil && agent.Name != "" {
		vars["agent.name"] = agent.Name
		vars["agent.role"] = agent.Role
		vars["agent.summary"] = parseMetadataSummary(agent.Metadata)

		bs := parseBehaviorSections(agent.Behavior)
		vars["agent.objective"] = bs.Objective
		vars["agent.specialties"] = bs.Specialties
		vars["agent.limits"] = bs.Limits

		sliders := parseMetadataSliders(agent.Metadata)
		vars["agent.slider_block"] = buildSliderBlockFull(sliders)
	} else {
		// Default Shadow — minimal identity
		vars["agent.name"] = "Ghost"
		vars["agent.role"] = ""
		vars["agent.summary"] = ""
		vars["agent.objective"] = ""
		vars["agent.specialties"] = ""
		vars["agent.limits"] = ""
		vars["agent.slider_block"] = buildSliderBlockFull(nil)
	}

	// Skills — flag-gated: catalog mode (lazy) or full content (legacy)
	if e.skillsMgr != nil {
		lazyLoading := e.flagReader != nil && e.flagReader.IsEnabled(flags.FlagIsEnableSkillLazyLoading)
		skillsDisabled := e.getSkillsDisabled(sessionID)

		var rawSkills string
		if lazyLoading {
			// Catalog mode: lightweight entries (name + slug + description)
			switch {
			case agent != nil && len(agent.SkillSlugs) > 0 && len(skillsDisabled) > 0:
				rawSkills = e.skillsMgr.BuildCatalogSectionFilteredExcluding(agent.SkillSlugs, skillsDisabled)
			case agent != nil && len(agent.SkillSlugs) > 0:
				rawSkills = e.skillsMgr.BuildCatalogSectionFiltered(agent.SkillSlugs)
			case len(skillsDisabled) > 0:
				rawSkills = e.skillsMgr.BuildCatalogSectionExcluding(skillsDisabled)
			default:
				rawSkills = e.skillsMgr.BuildCatalogSection()
			}

			// Auto-inject: extract @skill:xxx mentions from the latest user
			// message and append their full content. The LLM doesn't need to
			// call load_skill for mentioned skills — they arrive pre-loaded.
			if mentioned := e.extractMentionedSkillSlugs(sessionID); len(mentioned) > 0 {
				filtered := filterDisabledSlugs(mentioned, skillsDisabled)
				if len(filtered) > 0 {
					rawSkills += e.buildMentionedSkillsBlock(sessionID, filtered)
				}
			}

			// Catalog format already includes preamble, use as-is
			vars["active_skills"] = rawSkills
		} else {
			// Full mode: complete skill content (current behavior)
			switch {
			case agent != nil && len(agent.SkillSlugs) > 0 && len(skillsDisabled) > 0:
				rawSkills = e.skillsMgr.BuildPromptSectionFilteredExcluding(agent.SkillSlugs, skillsDisabled)
			case agent != nil && len(agent.SkillSlugs) > 0:
				rawSkills = e.skillsMgr.BuildPromptSectionFiltered(agent.SkillSlugs)
			case len(skillsDisabled) > 0:
				rawSkills = e.skillsMgr.BuildPromptSectionExcluding(skillsDisabled)
			default:
				rawSkills = e.skillsMgr.BuildPromptSection()
			}
			vars["active_skills"] = stripSkillsContent(rawSkills)
		}
	}

	// Memories — strip wrapper and preamble, keep only the list items.
	// Respect agent's memoryPolicy: "full" (default), "recent" (last 10), "none" (skip).
	if e.memoryStore != nil {
		policy := "full"
		if agent != nil && agent.MemoryPolicy != "" {
			policy = agent.MemoryPolicy
		}
		switch policy {
		case "none":
			vars["memories_list"] = ""
		case "recent":
			memCtx := e.buildMemoryContextRecent(10)
			vars["memories_list"] = stripContentItems(memCtx, "long-term-memory")
		default: // "full"
			memCtx := e.buildMemoryContextForSession(sessionID)
			vars["memories_list"] = stripContentItems(memCtx, "long-term-memory")
		}
	}

	// Available plugins — strip wrapper and preamble, keep only the list items.
	if e.pluginRegistry != nil {
		pluginCtx := e.buildAvailablePluginsContext()
		vars["available_plugins"] = stripContentItems(pluginCtx, "available-plugins")
	}

	// Available skills (not installed) — strip wrapper and preamble.
	if e.skillRegistry != nil {
		skillCtx := e.buildAvailableSkillsContext()
		vars["available_skills"] = stripContentItems(skillCtx, "available-skills")
	}

	// Available agents — strip wrapper and preamble.
	agentsCtx := e.buildAvailableAgentsContext()
	vars["agents_list"] = stripContentItems(agentsCtx, "available-agents")

	// Code-work sections: injected only when the session is doing code work.
	// Outside code mode every value is empty and renderTemplate drops the section.
	for k, v := range codeModeVars(directory, agent) {
		vars[k] = v
	}

	return vars
}

// ---------------------------------------------------------------------------
// Helpers for stripping V1 wrappers so content fits into V2 template slots
// ---------------------------------------------------------------------------

// stripTagContent extracts the inner content of an XML-like tag, removing
// the opening/closing tags. Returns "" if the input is empty, or the input
// as-is if no matching wrapper is found.
func stripTagContent(s, tag string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	openPrefix := "<" + tag
	close := "</" + tag + ">"
	if !strings.HasPrefix(s, openPrefix) {
		return s // no wrapper — return as-is
	}
	openEnd := strings.Index(s, ">")
	closeStart := strings.LastIndex(s, close)
	if openEnd == -1 || closeStart <= openEnd {
		return s
	}
	return strings.TrimSpace(s[openEnd+1 : closeStart])
}

// stripSkillsContent extracts skill entries from the BuildPromptSection output,
// removing the <skills> wrapper and the preamble line ("Below are active skills...").
func stripSkillsContent(s string) string {
	inner := stripTagContent(s, "skills")
	if inner == "" {
		return ""
	}
	// Remove the preamble line if present
	const preamble = "Below are active skills. Follow their instructions when relevant."
	inner = strings.TrimSpace(strings.Replace(inner, preamble, "", 1))
	return inner
}

// stripContentItems extracts only the list/entry items from a V1 builder output,
// removing the XML wrapper and any preamble text before the first item.
// Items are detected by lines starting with "- " or "## " (skill/agent entries).
func stripContentItems(s, tag string) string {
	inner := stripTagContent(s, tag)
	if inner == "" {
		return ""
	}
	lines := strings.Split(inner, "\n")
	// Find the first line that looks like an item
	firstItem := -1
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "## ") || strings.HasPrefix(trimmed, "**") {
			firstItem = i
			break
		}
	}
	if firstItem == -1 {
		return "" // no items found
	}
	return strings.TrimSpace(strings.Join(lines[firstItem:], "\n"))
}

// escapePromptXML escapes characters that could break XML-like tags in
// the system prompt, preventing injection via agent Name/Role values.
func escapePromptXML(s string) string {
	s = strings.ReplaceAll(s, "&", "&amp;")
	s = strings.ReplaceAll(s, "<", "&lt;")
	s = strings.ReplaceAll(s, ">", "&gt;")
	return s
}

// buildSystemPromptV2 assembles the system prompt from the embedded template.
func (e *Engine) buildSystemPromptV2(sessionID, directory string, agent *resolvedAgent) string {
	vars := e.buildTemplateVars(sessionID, directory, agent)

	// Windows shell guidance — append to machine info
	if e.profileStore != nil {
		if profile, err := e.profileStore.GetProfile(); err == nil && profile != nil && profile.OS == "windows" {
			vars["user.machine"] = vars["user.machine"] + "\n\n" + buildWindowsShellGuidance()
		}
	}

	rendered := renderTemplate(systemPromptTemplate, vars)

	// Per-message agent override — append instruction that this is a multi-agent chat
	// and the agent should NOT question persona changes from previous messages.
	if agent != nil && agent.resolvedPath == "per-message-override" {
		rendered += fmt.Sprintf(`

<per-message-agent>
This is a **multi-agent chat**. Different messages in this conversation may be answered by different agents.
Previous messages may show a different persona — that is normal and expected. Do NOT reference, question,
or explain persona changes. Simply respond as **%s** (%s) for this message.
</per-message-agent>`, escapePromptXML(agent.Name), escapePromptXML(agent.Role))
	}

	// Heartbeat — inject only when enabled (appended after template render
	// because the template has no heartbeat placeholder)
	e.mu.RLock()
	hbEnabled := e.heartbeatEnabled
	e.mu.RUnlock()
	if hbEnabled {
		if hbCtx := e.buildHeartbeatContext(); hbCtx != "" {
			rendered += "\n\n" + hbCtx
		}
	}

	// Cortex — inject per-project knowledge if available
	if e.cortexStore != nil {
		if ctx := e.cortexStore.FormatForPrompt(); ctx != "" {
			rendered += "\n" + ctx
		}
	}

	// Learned preferences — inject auto-detected user preferences
	if e.prefLearner != nil {
		if prefCtx := e.prefLearner.FormatPreferencesForPrompt(); prefCtx != "" {
			rendered += "\n" + prefCtx
		}
	}

	return rendered
}

// buildWindowsShellGuidance returns the Windows-specific shell instructions.
func buildWindowsShellGuidance() string {
	return `### Windows Shell Guidelines

This user is on Windows. When using the shell tool:
- Use **PowerShell** syntax, NOT bash/Unix commands
- Use ` + "`Get-ChildItem`" + ` instead of ` + "`ls`" + `, ` + "`Select-String`" + ` instead of ` + "`grep`" + `
- Use ` + "`Copy-Item`" + ` instead of ` + "`cp`" + `, ` + "`Remove-Item`" + ` instead of ` + "`rm`" + `
- Use ` + "`Get-Content`" + ` instead of ` + "`cat`" + `, ` + "`Set-Content`" + ` instead of ` + "`echo >`" + `
- Paths use ` + "`\\`" + ` (backslash) — always quote paths with spaces
- Use ` + "`$env:VARIABLE`" + ` for environment variables, not ` + "`$VARIABLE`" + `
- Use ` + "`;`" + ` to chain commands, not ` + "`&&`" + `
- The ` + "`which`" + ` command doesn't exist — use ` + "`Get-Command`" + ` or ` + "`where.exe`" + ``
}

// ---------------------------------------------------------------------------
// @skill:xxx auto-injection (lazy loading mode)
// ---------------------------------------------------------------------------

// skillMentionRe matches @skill:slug or @skill:"quoted slug" in user messages.
var skillMentionRe = regexp.MustCompile("@skill:(?:\"([^\"]+)\"|([^\\s,;)\\]]+))")

// extractMentionedSkillSlugs scans the latest user message in the session for
// @skill:xxx mentions and returns deduplicated slugs in order of appearance.
func (e *Engine) extractMentionedSkillSlugs(sessionID string) []string {
	text := e.latestUserMessageText(sessionID)
	if text == "" {
		return nil
	}
	return parseMentionedSlugs(text)
}

// latestUserMessageText returns the concatenated text parts of the most recent
// user message in the session.
func (e *Engine) latestUserMessageText(sessionID string) string {
	msgs, err := e.store.GetMessages(sessionID)
	if err != nil || len(msgs) == 0 {
		return ""
	}
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].Role == "user" {
			parts, err := e.store.GetParts(msgs[i].ID)
			if err != nil {
				return ""
			}
			var text strings.Builder
			for _, p := range parts {
				if p.Type == "text" && p.Text != "" {
					text.WriteString(p.Text)
					text.WriteByte(' ')
				}
			}
			return text.String()
		}
	}
	return ""
}

// parseMentionedSlugs extracts deduplicated @skill:xxx slugs from text.
func parseMentionedSlugs(text string) []string {
	matches := skillMentionRe.FindAllStringSubmatch(text, -1)
	seen := make(map[string]bool, len(matches))
	var slugs []string
	for _, m := range matches {
		slug := m[1] // quoted
		if slug == "" {
			slug = m[2] // unquoted
		}
		slug = strings.TrimRight(strings.TrimSpace(slug), ".!?:;,")
		if slug != "" && !seen[slug] {
			seen[slug] = true
			slugs = append(slugs, slug)
		}
	}
	return slugs
}

// filterDisabledSlugs removes slugs that are in the disabled list.
func filterDisabledSlugs(slugs []string, disabled []string) []string {
	if len(disabled) == 0 {
		return slugs
	}
	blocked := make(map[string]bool, len(disabled))
	for _, d := range disabled {
		blocked[d] = true
		if idx := strings.Index(d, ":"); idx >= 0 {
			blocked[d[idx+1:]] = true
		}
	}
	var filtered []string
	for _, slug := range slugs {
		if !blocked[slug] {
			filtered = append(filtered, slug)
		}
	}
	return filtered
}

// buildMentionedSkillsBlock builds the full content block for skills mentioned
// via @skill:xxx in the user message.
func (e *Engine) buildMentionedSkillsBlock(sessionID string, slugs []string) string {
	if len(slugs) == 0 || e.skillsMgr == nil {
		return ""
	}

	var sb strings.Builder
	loaded := 0
	for _, slug := range slugs {
		_, name, content, found := e.skillsMgr.FindSkillContent(slug)
		if !found || content == "" {
			continue
		}
		if loaded == 0 {
			sb.WriteString("\n\n--- Auto-loaded skills (from @skill mentions) ---\n\n")
		}
		loaded++
		fmt.Fprintf(&sb, "## %s (auto-loaded from @skill:%s)\n%s\n\n", name, slug, content)
	}

	if loaded > 0 {
		slog.Info("auto-injected mentioned skills into prompt",
			"sessionID", sessionID,
			"slugs", slugs,
			"loaded", loaded,
		)
	}

	return sb.String()
}