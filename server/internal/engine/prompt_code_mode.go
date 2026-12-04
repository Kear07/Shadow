package engine

import (
	_ "embed"
	"strings"
)

// Code-work sections. They are injected into the system prompt only when the
// session is doing code work (see isCodeWorkMode). A plain conversation does
// not pay for them: outside code mode every variable below resolves to "",
// so renderTemplate drops the whole section.
//
//go:embed prompt_templates/coding_discipline.md
var codingDisciplineSection string

//go:embed prompt_templates/workflows.md
var workflowsSection string

//go:embed prompt_templates/long_running_tasks.md
var longRunningTasksSection string

// codeModeKeywords are matched, case-insensitively, against the agent's name,
// role and specialties. A selected working directory is already a code signal.
var codeModeKeywords = []string{
	"code", "código", "coding", "developer", "desenvolvedor", "desenvolvimento",
	"engineer", "engenheir", "software", "backend", "frontend", "fullstack",
	"full-stack", "devops", "sre", "qa", "test", "refactor", "debug", "program",
}

// isCodeWorkMode reports whether the session is doing code work, which is when
// coding_discipline, workflows and long_running_tasks are injected.
func isCodeWorkMode(directory string, agent *resolvedAgent) bool {
	if strings.TrimSpace(directory) != "" {
		return true
	}
	if agent == nil {
		return false
	}
	haystack := strings.ToLower(agent.Name + " " + agent.Role)
	if bs := parseBehaviorSections(agent.Behavior); bs.Specialties != "" {
		haystack += " " + strings.ToLower(bs.Specialties)
	}
	for _, kw := range codeModeKeywords {
		if strings.Contains(haystack, kw) {
			return true
		}
	}
	return false
}

// codeModeVars returns the template variables for the code-work sections.
// Outside code work every value is empty, so renderTemplate removes the
// sections entirely instead of leaving blank blocks in the prompt.
func codeModeVars(directory string, agent *resolvedAgent) map[string]string {
	if !isCodeWorkMode(directory, agent) {
		return map[string]string{
			"coding_discipline":  "",
			"workflows":          "",
			"long_running_tasks": "",
		}
	}
	return map[string]string{
		"coding_discipline":  strings.TrimSpace(codingDisciplineSection),
		"workflows":          strings.TrimSpace(workflowsSection),
		"long_running_tasks": strings.TrimSpace(longRunningTasksSection),
	}
}
