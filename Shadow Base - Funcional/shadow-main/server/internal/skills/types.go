package skills

// SkillActivation controls how a skill appears in the prompt catalog.
type SkillActivation string

const (
	// ActivationAuto means the skill appears in the lightweight catalog
	// for the model to discover and load on demand.
	ActivationAuto SkillActivation = "auto"
	// ActivationManual means the skill is excluded from the auto-discovery
	// catalog and only loadable via explicit @skill:{name} reference.
	// It still appears in a separate "manual-only" section so the model
	// knows it exists.
	ActivationManual SkillActivation = "manual"
)

// SkillSource identifies where a skill was loaded from.
type SkillSource string

const (
	// SourceAgent is a skill from the agent's global directories
	// (~/.shadow/skills/, ~/.agents/skills/, ~/.claude/skills/, ~/.openai/skills/, etc.).
	SourceAgent SkillSource = "agent"
	// SourceProject is a skill from the project's local directories
	// ({workDir}/.agents/skills/, {workDir}/.claude/skills/, {workDir}/.openai/skills/, etc.).
	SourceProject SkillSource = "project"
)

// Skill represents a loaded skill with its metadata and content.
type Skill struct {
	Slug          string            `json:"slug"`
	Name          string            `json:"name"`
	Description   string            `json:"description"`
	Source        SkillSource       `json:"source"`
	SourceDir     string            `json:"sourceDir"`               // parent directory where the skill was found (e.g. ~/.shadow/skills)
	SourceTool    string            `json:"sourceTool"`              // tool name derived from path: shadow, claude, agents, openai, copilot, cursor, windsurf, other
	Enabled       bool              `json:"enabled"`
	HasScripts    bool              `json:"hasScripts"`
	Content       string            `json:"content"`                 // body of SKILL.md (without frontmatter)
	Path          string            `json:"path"`                    // absolute filesystem path
	License       string            `json:"license,omitempty"`
	Compatibility string            `json:"compatibility,omitempty"`
	Metadata      map[string]string `json:"metadata,omitempty"`
	AllowedTools  []string          `json:"allowedTools,omitempty"`
	Activation SkillActivation `json:"activation"`         // "auto" (default) or "manual"
	Category   string          `json:"category,omitempty"`  // frontmatter category (e.g. "security", "data", "devops")
	Tags       []string        `json:"tags,omitempty"`      // tags from frontmatter (categorization)
	Keywords   []string        `json:"keywords,omitempty"`  // frontmatter keywords for discovery
	// GitHub install info
	GitHubSource string `json:"githubSource,omitempty"` // "owner/repo"
	ComputedHash string `json:"computedHash,omitempty"`
}

// UniqueID returns a unique identifier combining source and slug,
// so that an agent skill and a project skill with the same slug coexist.
func (s *Skill) UniqueID() string {
	return string(s.Source) + ":" + s.Slug
}
