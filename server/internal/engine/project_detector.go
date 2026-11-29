package engine

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// ProjectContext holds auto-detected information about the project in the working directory.
type ProjectContext struct {
	Languages   []string // e.g. ["go", "typescript"]
	Frameworks  []string // e.g. ["nextjs", "react"]
	PackageMgrs []string // e.g. ["go modules", "pnpm"] — one per ecosystem
	TestFWs     []string // e.g. ["go test", "vitest"] — one per ecosystem
	PackageMgr  string   // primary (first detected) — kept for backward compat
	TestFW      string   // primary (first detected) — kept for backward compat
	Monorepo    bool
	HasDocker   bool
	HasCI       bool
	DetectedAt  time.Time
}

// projectDetectorCache caches detection results per directory.
type projectDetectorCache struct {
	mu    sync.RWMutex
	cache map[string]*ProjectContext
	ttl   time.Duration
}

var detector = &projectDetectorCache{
	cache: make(map[string]*ProjectContext),
	ttl:   5 * time.Minute,
}

// DetectProjectContext returns auto-detected project information for the given directory.
// Results are cached for 5 minutes per directory.
func DetectProjectContext(dir string) *ProjectContext {
	if dir == "" {
		return nil
	}

	detector.mu.RLock()
	if cached, ok := detector.cache[dir]; ok && time.Since(cached.DetectedAt) < detector.ttl {
		detector.mu.RUnlock()
		return cached
	}
	detector.mu.RUnlock()

	ctx := detect(dir)
	if ctx == nil {
		return nil
	}
	ctx.DetectedAt = time.Now()

	detector.mu.Lock()
	detector.cache[dir] = ctx
	detector.mu.Unlock()

	return ctx
}

// addPkgMgr appends a package manager without duplicates and sets primary if first.
func (ctx *ProjectContext) addPkgMgr(pm string) {
	ctx.PackageMgrs = append(ctx.PackageMgrs, pm)
	if ctx.PackageMgr == "" {
		ctx.PackageMgr = pm
	}
}

// addTestFW appends a test framework without duplicates and sets primary if first.
func (ctx *ProjectContext) addTestFW(tf string) {
	ctx.TestFWs = append(ctx.TestFWs, tf)
	if ctx.TestFW == "" {
		ctx.TestFW = tf
	}
}

func detect(dir string) *ProjectContext {
	ctx := &ProjectContext{}

	// Go
	if fileExists(dir, "go.mod") {
		ctx.Languages = append(ctx.Languages, "go")
		ctx.addPkgMgr("go modules")
		ctx.addTestFW("go test")
	}

	// Node/TypeScript
	if fileExists(dir, "package.json") {
		// Determine language
		if fileExists(dir, "tsconfig.json") || fileExists(dir, "tsconfig.app.json") {
			ctx.Languages = append(ctx.Languages, "typescript")
		} else {
			ctx.Languages = append(ctx.Languages, "javascript")
		}

		// Package manager
		switch {
		case fileExists(dir, "pnpm-lock.yaml"):
			ctx.addPkgMgr("pnpm")
		case fileExists(dir, "yarn.lock"):
			ctx.addPkgMgr("yarn")
		case fileExists(dir, "bun.lockb") || fileExists(dir, "bun.lock"):
			ctx.addPkgMgr("bun")
		default:
			ctx.addPkgMgr("npm")
		}

		// Frameworks — read package.json deps
		deps := readPackageDeps(dir)
		if deps["next"] {
			ctx.Frameworks = append(ctx.Frameworks, "nextjs")
		}
		if deps["react"] {
			ctx.Frameworks = append(ctx.Frameworks, "react")
		}
		if deps["vue"] {
			ctx.Frameworks = append(ctx.Frameworks, "vue")
		}
		if deps["svelte"] || deps["@sveltejs/kit"] {
			ctx.Frameworks = append(ctx.Frameworks, "svelte")
		}
		if deps["express"] {
			ctx.Frameworks = append(ctx.Frameworks, "express")
		}
		if deps["fastify"] {
			ctx.Frameworks = append(ctx.Frameworks, "fastify")
		}
		if deps["@nestjs/core"] {
			ctx.Frameworks = append(ctx.Frameworks, "nestjs")
		}
		if deps["electron"] {
			ctx.Frameworks = append(ctx.Frameworks, "electron")
		}

		// Test framework
		switch {
		case deps["vitest"]:
			ctx.addTestFW("vitest")
		case deps["jest"]:
			ctx.addTestFW("jest")
		case deps["mocha"]:
			ctx.addTestFW("mocha")
		}

		// Monorepo
		if fileExists(dir, "pnpm-workspace.yaml") || fileExists(dir, "lerna.json") {
			ctx.Monorepo = true
		}
	}

	// Python
	if fileExists(dir, "pyproject.toml") || fileExists(dir, "requirements.txt") || fileExists(dir, "setup.py") {
		ctx.Languages = append(ctx.Languages, "python")

		switch {
		case fileExists(dir, "poetry.lock"):
			ctx.addPkgMgr("poetry")
		case fileExists(dir, "Pipfile.lock"):
			ctx.addPkgMgr("pipenv")
		case fileExists(dir, "uv.lock"):
			ctx.addPkgMgr("uv")
		default:
			ctx.addPkgMgr("pip")
		}

		pyDeps := readPyProjectDeps(dir)
		if pyDeps["fastapi"] {
			ctx.Frameworks = append(ctx.Frameworks, "fastapi")
		}
		if pyDeps["django"] {
			ctx.Frameworks = append(ctx.Frameworks, "django")
		}
		if pyDeps["flask"] {
			ctx.Frameworks = append(ctx.Frameworks, "flask")
		}

		switch {
		case pyDeps["pytest"]:
			ctx.addTestFW("pytest")
		default:
			ctx.addTestFW("unittest")
		}
	}

	// Rust
	if fileExists(dir, "Cargo.toml") {
		ctx.Languages = append(ctx.Languages, "rust")
		ctx.addPkgMgr("cargo")
		ctx.addTestFW("cargo test")
	}

	// Java/Kotlin
	if fileExists(dir, "pom.xml") {
		ctx.Languages = append(ctx.Languages, "java")
		ctx.addPkgMgr("maven")
	} else if fileExists(dir, "build.gradle") || fileExists(dir, "build.gradle.kts") {
		lang := "java"
		if fileExists(dir, "build.gradle.kts") {
			lang = "kotlin"
		}
		ctx.Languages = append(ctx.Languages, lang)
		ctx.addPkgMgr("gradle")
	}

	// Docker
	ctx.HasDocker = fileExists(dir, "Dockerfile") || fileExists(dir, "docker-compose.yml") || fileExists(dir, "docker-compose.yaml") || fileExists(dir, "compose.yml")

	// CI
	ctx.HasCI = dirExists(dir, ".github/workflows") || fileExists(dir, ".gitlab-ci.yml") || dirExists(dir, ".circleci")

	if len(ctx.Languages) == 0 {
		return nil
	}

	return ctx
}

// FormatProjectContextForPrompt formats the detected context for system prompt injection.
func FormatProjectContextForPrompt(ctx *ProjectContext) string {
	if ctx == nil || len(ctx.Languages) == 0 {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("\n<project_context>\n")
	sb.WriteString("Auto-detected project stack (use this to tailor responses):\n\n")

	sb.WriteString(fmt.Sprintf("- Languages: %s\n", strings.Join(ctx.Languages, ", ")))
	if len(ctx.Frameworks) > 0 {
		sb.WriteString(fmt.Sprintf("- Frameworks: %s\n", strings.Join(ctx.Frameworks, ", ")))
	}
	if len(ctx.PackageMgrs) > 0 {
		sb.WriteString(fmt.Sprintf("- Package managers: %s\n", strings.Join(ctx.PackageMgrs, ", ")))
	}
	if len(ctx.TestFWs) > 0 {
		sb.WriteString(fmt.Sprintf("- Test frameworks: %s\n", strings.Join(ctx.TestFWs, ", ")))
	}
	if ctx.Monorepo {
		sb.WriteString("- Monorepo: yes\n")
	}
	if ctx.HasDocker {
		sb.WriteString("- Docker: yes\n")
	}
	if ctx.HasCI {
		sb.WriteString("- CI/CD: yes\n")
	}

	// Add test command
	if testCmd := testCommand(ctx); testCmd != "" {
		sb.WriteString(fmt.Sprintf("- Test command: `%s`\n", testCmd))
	}

	sb.WriteString("\nAdapt your code style, commands, and suggestions to this stack.\n")
	sb.WriteString("Use the correct package manager commands, test framework syntax, and language idioms.\n")
	sb.WriteString("\n**After editing code files, run the test command to verify nothing broke.**\n")
	sb.WriteString("If tests fail, fix before declaring done. If no tests exist for the changed code, mention it.\n")
	sb.WriteString("</project_context>\n")
	return sb.String()
}

// RecommendedSkillSlugs returns skill slugs that should be auto-activated based on detected context.
func RecommendedSkillSlugs(ctx *ProjectContext) []string {
	if ctx == nil {
		return nil
	}

	seen := make(map[string]bool)
	var slugs []string
	for _, lang := range ctx.Languages {
		switch lang {
		case "go":
			slugs = append(slugs, "go-expert")
		case "typescript", "javascript":
			slugs = append(slugs, "node-expert")
		case "python":
			slugs = append(slugs, "python-expert")
		case "rust":
			slugs = append(slugs, "rust-expert")
		}
	}

	for _, fw := range ctx.Frameworks {
		switch fw {
		case "nextjs", "react":
			if !seen["react-nextjs-expert"] {
				slugs = append(slugs, "react-nextjs-expert")
				seen["react-nextjs-expert"] = true
			}
		}
	}

	return slugs
}

// testCommand returns the appropriate test command for the project.
func testCommand(ctx *ProjectContext) string {
	if ctx == nil {
		return ""
	}
	switch ctx.TestFW {
	case "vitest":
		return ctx.PackageMgr + " run test"
	case "jest":
		return ctx.PackageMgr + " test"
	case "go test":
		return "go test ./..."
	case "pytest":
		return "pytest"
	case "cargo test":
		return "cargo test"
	case "mocha":
		return ctx.PackageMgr + " test"
	case "unittest":
		return "python -m pytest"
	}
	// Fallback by language
	for _, lang := range ctx.Languages {
		switch lang {
		case "go":
			return "go test ./..."
		case "typescript", "javascript":
			return ctx.PackageMgr + " test"
		case "python":
			return "pytest"
		case "rust":
			return "cargo test"
		}
	}
	return ""
}

func fileExists(dir, name string) bool {
	_, err := os.Stat(filepath.Join(dir, name))
	return err == nil
}

func dirExists(dir, name string) bool {
	info, err := os.Stat(filepath.Join(dir, name))
	return err == nil && info.IsDir()
}

// readPackageDeps does a quick scan of package.json for dependency names.
// It doesn't parse JSON properly — just looks for quoted keys in dependencies/devDependencies.
func readPackageDeps(dir string) map[string]bool {
	data, err := os.ReadFile(filepath.Join(dir, "package.json"))
	if err != nil {
		return nil
	}
	content := string(data)
	deps := make(map[string]bool)

	// Simple: find all quoted strings that look like package names in deps sections
	for _, section := range []string{"dependencies", "devDependencies", "peerDependencies"} {
		idx := strings.Index(content, `"`+section+`"`)
		if idx < 0 {
			continue
		}
		// Find the closing brace for this section
		start := strings.Index(content[idx:], "{")
		if start < 0 {
			continue
		}
		start += idx
		depth := 1
		end := start + 1
		for end < len(content) && depth > 0 {
			if content[end] == '{' {
				depth++
			} else if content[end] == '}' {
				depth--
			}
			end++
		}
		block := content[start:end]
		// Extract quoted keys
		for i := 0; i < len(block); i++ {
			if block[i] == '"' {
				j := strings.Index(block[i+1:], `"`)
				if j < 0 {
					break
				}
				key := block[i+1 : i+1+j]
				if !strings.Contains(key, ":") && key != "" {
					deps[key] = true
				}
				i = i + 1 + j
				// Skip to next key (past the colon and value)
				colon := strings.Index(block[i:], ":")
				if colon >= 0 {
					i += colon
				}
			}
		}
	}
	return deps
}

// readPyProjectDeps does a quick scan of pyproject.toml for dependency names.
func readPyProjectDeps(dir string) map[string]bool {
	deps := make(map[string]bool)

	// Try pyproject.toml first
	if data, err := os.ReadFile(filepath.Join(dir, "pyproject.toml")); err == nil {
		content := string(data)
		// Look for dependencies = [ ... ] or [tool.poetry.dependencies]
		lines := strings.Split(content, "\n")
		for _, line := range lines {
			line = strings.TrimSpace(line)
			// Look for "package>=version" or "package==version" patterns
			for _, sep := range []string{">=", "==", "~=", "!=", "<", ">", "^"} {
				if idx := strings.Index(line, sep); idx > 0 {
					pkg := strings.Trim(line[:idx], `"' `)
					if pkg != "" && !strings.HasPrefix(pkg, "[") && !strings.HasPrefix(pkg, "#") {
						deps[strings.ToLower(pkg)] = true
					}
				}
			}
		}
	}

	// Also try requirements.txt
	if data, err := os.ReadFile(filepath.Join(dir, "requirements.txt")); err == nil {
		lines := strings.Split(string(data), "\n")
		for _, line := range lines {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "-") {
				continue
			}
			for _, sep := range []string{">=", "==", "~=", "!=", "<", ">"} {
				if idx := strings.Index(line, sep); idx > 0 {
					deps[strings.ToLower(line[:idx])] = true
					break
				}
			}
			// No version specifier
			if !strings.ContainsAny(line, ">=<!=~") {
				deps[strings.ToLower(line)] = true
			}
		}
	}

	return deps
}
