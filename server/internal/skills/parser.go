package skills

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ParseSkillDir reads a skill directory and returns a Skill struct.
// The directory must contain a SKILL.md file with YAML frontmatter.
func ParseSkillDir(dir string, source SkillSource) (*Skill, error) {
	skillMD := filepath.Join(dir, "SKILL.md")
	data, err := os.ReadFile(skillMD)
	if err != nil {
		return nil, fmt.Errorf("reading SKILL.md: %w", err)
	}

	slug := filepath.Base(dir)
	skill, err := ParseSkillMD(string(data), slug, source)
	if err != nil {
		return nil, fmt.Errorf("parsing SKILL.md in %s: %w", dir, err)
	}

	skill.Path = dir

	// Check for scripts/ directory
	scriptsDir := filepath.Join(dir, "scripts")
	if info, err := os.Stat(scriptsDir); err == nil && info.IsDir() {
		entries, err := os.ReadDir(scriptsDir)
		if err == nil && len(entries) > 0 {
			skill.HasScripts = true
		}
	}

	return skill, nil
}

// ParseSkillMD parses the content of a SKILL.md file, extracting YAML
// frontmatter and markdown body. It uses a simple hand-rolled parser
// to avoid a YAML dependency.
func ParseSkillMD(content string, slug string, source SkillSource) (*Skill, error) {
	frontmatter, body := splitFrontmatter(content)

	skill := &Skill{
		Slug:    slug,
		Source:  source,
		Enabled: true,
		Content: strings.TrimSpace(body),
	}

	if frontmatter != "" {
		parseFrontmatterInto(frontmatter, skill)
	}

	// Fallback: if no name in frontmatter, use slug
	if skill.Name == "" {
		skill.Name = slug
	}

	// Default activation to auto
	if skill.Activation == "" {
		skill.Activation = ActivationAuto
	}

	return skill, nil
}

// splitFrontmatter separates YAML frontmatter (between --- delimiters)
// from the markdown body.
func splitFrontmatter(content string) (frontmatter string, body string) {
	content = strings.TrimSpace(content)
	if !strings.HasPrefix(content, "---") {
		return "", content
	}

	// Find the closing ---
	rest := content[3:] // skip opening ---
	rest = strings.TrimLeft(rest, " \t")
	if len(rest) > 0 && rest[0] == '\n' {
		rest = rest[1:]
	} else if len(rest) > 1 && rest[0] == '\r' && rest[1] == '\n' {
		rest = rest[2:]
	}

	idx := strings.Index(rest, "\n---")
	if idx < 0 {
		return "", content
	}

	frontmatter = rest[:idx]
	body = rest[idx+4:] // skip \n---

	// Skip any trailing newline after closing ---
	if len(body) > 0 && body[0] == '\n' {
		body = body[1:]
	} else if len(body) > 1 && body[0] == '\r' && body[1] == '\n' {
		body = body[2:]
	}

	return frontmatter, body
}

// parseFrontmatterInto is a simple YAML-like key:value parser for skill frontmatter.
// It handles flat keys (name, description, license, compatibility) and
// simple nested maps (metadata) and lists (allowed-tools).
// It also supports YAML folded (>) and literal (|) block scalars for description.
func parseFrontmatterInto(fm string, skill *Skill) {
	lines := strings.Split(fm, "\n")
	var currentSection string
	// blockScalar accumulates indented lines following a "key: >" or "key: |" declaration.
	var blockScalar *strings.Builder
	var blockScalarKey string
	var blockScalarFolded bool // true for ">", false for "|"

	flushBlock := func() {
		if blockScalar == nil {
			return
		}
		val := strings.TrimSpace(blockScalar.String())
		if blockScalarKey == fieldDescription {
			skill.Description = val
		}
		blockScalar = nil
		blockScalarKey = ""
	}

	for _, line := range lines {
		trimmed := strings.TrimRight(line, "\r")

		// Check if this is an indented line (part of a list, map, or block scalar)
		if len(trimmed) > 0 && (trimmed[0] == ' ' || trimmed[0] == '\t') {
			inner := strings.TrimSpace(trimmed)

			// If we're collecting a block scalar, append this line
			if blockScalar != nil {
				if blockScalar.Len() > 0 {
					if blockScalarFolded {
						blockScalar.WriteString(" ")
					} else {
						blockScalar.WriteString("\n")
					}
				}
				blockScalar.WriteString(inner)
				continue
			}

			switch currentSection {
			case fieldMetadata:
				if k, v, ok := parseKV(inner); ok {
					if skill.Metadata == nil {
						skill.Metadata = make(map[string]string)
					}
					v = strings.Trim(v, "\"'")
					skill.Metadata[k] = v

					// Promote well-known metadata keys to struct fields
					switch k {
					case "category":
						skill.Category = v
					case "tags":
						for _, t := range strings.Split(v, ",") {
							t = strings.TrimSpace(t)
							if t != "" {
								skill.Tags = append(skill.Tags, t)
							}
						}
					}
				}
			case fieldAllowedTools:
				if strings.HasPrefix(inner, "- ") {
					tool := strings.TrimSpace(strings.TrimPrefix(inner, "- "))
					tool = strings.Trim(tool, "\"'")
					if tool != "" {
						skill.AllowedTools = append(skill.AllowedTools, tool)
					}
				}
			case "tags":
				if strings.HasPrefix(inner, "- ") {
					tag := strings.TrimSpace(strings.TrimPrefix(inner, "- "))
					tag = strings.Trim(tag, "\"'")
					if tag != "" {
						skill.Tags = append(skill.Tags, tag)
					}
				}
			case fieldKeywords:
				if strings.HasPrefix(inner, "- ") {
					kw := strings.TrimSpace(strings.TrimPrefix(inner, "- "))
					kw = strings.Trim(kw, "\"'")
					if kw != "" {
						skill.Keywords = append(skill.Keywords, kw)
					}
				}
			}
			continue
		}

		// Non-indented line: flush any pending block scalar
		flushBlock()

		// Top-level key: value
		key, value, ok := parseKV(trimmed)
		if !ok {
			continue
		}

		// Clean quotes from value
		value = strings.Trim(value, "\"'")

		switch key {
		case "name":
			currentSection = ""
			skill.Name = value
		case fieldDescription:
			currentSection = ""
			// YAML folded (>) or literal (|) block scalar: collect subsequent indented lines
			if value == ">" || value == "|" {
				blockScalar = &strings.Builder{}
				blockScalarKey = "description"
				blockScalarFolded = (value == ">")
			} else {
				skill.Description = value
			}
		case "license":
			currentSection = ""
			skill.License = value
		case "compatibility":
			currentSection = ""
			skill.Compatibility = value
		case fieldMetadata:
			currentSection = "metadata"
		case fieldAllowedTools:
			currentSection = "allowed-tools"
			// Value might be a space-delimited list on same line
			if value != "" {
				for _, t := range strings.Fields(value) {
					t = strings.Trim(t, "\"'")
					if t != "" {
						skill.AllowedTools = append(skill.AllowedTools, t)
					}
				}
			}
		case "activation":
			currentSection = ""
			lower := strings.ToLower(value)
			if lower == "manual" {
				skill.Activation = ActivationManual
			}
			// default (auto) is zero value — set explicitly only when needed
		case "category":
			currentSection = ""
			skill.Category = value
		case "tags":
			currentSection = "tags"
			if value != "" {
				for _, t := range strings.Split(value, ",") {
					t = strings.TrimSpace(strings.Trim(t, "\"'"))
					if t != "" {
						skill.Tags = append(skill.Tags, t)
					}
				}
			}
		case fieldKeywords:
			currentSection = "keywords"
			if value != "" {
				for _, k := range strings.Split(value, ",") {
					k = strings.TrimSpace(strings.Trim(k, "\"'"))
					if k != "" {
						skill.Keywords = append(skill.Keywords, k)
					}
				}
			}
		default:
			currentSection = ""
		}
	}

	// Flush any pending block scalar at end of frontmatter
	flushBlock()
}

// parseKV splits a "key: value" line. Returns ok=false if not a valid KV pair.
func parseKV(line string) (key, value string, ok bool) {
	idx := strings.Index(line, ":")
	if idx < 0 {
		return "", "", false
	}
	key = strings.TrimSpace(line[:idx])
	value = strings.TrimSpace(line[idx+1:])
	if key == "" {
		return "", "", false
	}
	return key, value, true
}
