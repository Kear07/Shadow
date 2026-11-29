package engine

import (
	"fmt"
	"log/slog"
	"strings"
)

// autoPopulateCortex populates the project cortex with detected stack info
// on the first session if the cortex is empty. Runs async (goroutine).
//
// Idempotency: protected by CortexPopulator.IsEmpty() — if anyone (user, tool
// call, prior session) has already populated the cortex, we skip. There is no
// per-process directory cache, because that would silently shadow real updates
// on long-running daemons that handle multiple projects.
func (e *Engine) autoPopulateCortex(directory string, projCtx *ProjectContext) {
	if projCtx == nil || directory == "" {
		return
	}

	populator, ok := e.cortexStore.(CortexPopulator)
	if !ok || !populator.IsEmpty() {
		return
	}

	var patterns []string
	var notes []string

	if len(projCtx.Languages) > 0 {
		notes = append(notes, fmt.Sprintf("Stack: %s", strings.Join(projCtx.Languages, ", ")))
	}
	if len(projCtx.Frameworks) > 0 {
		notes = append(notes, fmt.Sprintf("Frameworks: %s", strings.Join(projCtx.Frameworks, ", ")))
	}
	if projCtx.PackageMgr != "" {
		patterns = append(patterns, fmt.Sprintf("Use %s for package management", projCtx.PackageMgr))
	}
	if projCtx.TestFW != "" {
		patterns = append(patterns, fmt.Sprintf("Test framework: %s", projCtx.TestFW))
	}
	if projCtx.Monorepo {
		notes = append(notes, "Monorepo project")
	}

	for _, lang := range projCtx.Languages {
		switch lang {
		case "go":
			patterns = append(patterns, "Error handling: always wrap with %w for error chain")
			patterns = append(patterns, "Use slog for structured logging")
		case "typescript":
			patterns = append(patterns, "TypeScript strict mode — no 'any', use 'unknown' + type guards")
			patterns = append(patterns, "Prefer 'type' over 'interface' for consistency")
		case "python":
			patterns = append(patterns, "Type hints required on all function signatures")
		}
	}

	for _, fw := range projCtx.Frameworks {
		switch fw {
		case "nextjs":
			patterns = append(patterns, "Server Components by default, 'use client' only for interactivity")
		case "react":
			patterns = append(patterns, "useEffect only for external sync — derive state in render")
		case "express", "fastify":
			patterns = append(patterns, "Centralized error handler middleware")
		}
	}

	if len(patterns) == 0 && len(notes) == 0 {
		return
	}

	if err := populator.SeedAutoPopulate(nil, patterns, notes, nil); err != nil {
		slog.Error("auto-populate cortex failed", "dir", directory, "err", err)
		return
	}

	slog.Info("auto-populated project cortex", "dir", directory,
		"patterns", len(patterns), "notes", len(notes))
}
