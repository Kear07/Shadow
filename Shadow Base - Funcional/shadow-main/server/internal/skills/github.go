package skills

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
)

// GitHubInstaller downloads and installs skills from GitHub repositories.
// It uses the GitHub API (no Node dependency) to discover skills in repos
// following the skills.sh standard (SKILL.md with YAML frontmatter).
//
// Limitations:
//   - Files > 1MB are skipped (GitHub Contents API limit). A warning is logged.
//   - Repos with > 100k entries may have incomplete discovery (truncated tree).
type GitHubInstaller struct {
	httpClient *http.Client
	dataDir    string // ~/.shadow — to read auth.json for token
}

// RemoteSkill represents a skill discovered in a GitHub repository.
type RemoteSkill struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Path        string `json:"path"` // path within the repo (e.g. "skills/code-review")
	HasScripts  bool   `json:"hasScripts"`
}

// InstallResult is returned after a successful install.
type InstallResult struct {
	Slug    string `json:"slug"`
	Source  string `json:"source"` // "agent" or "project"
	Path    string `json:"path"`   // installed path on disk
	Total   int    `json:"total"`  // total files to download
	Success int    `json:"success"`
	Skipped int    `json:"skipped"` // files skipped due to errors
}

// gitHubTreeEntry represents a file/dir in a GitHub tree response.
type gitHubTreeEntry struct {
	Path string `json:"path"`
	Type string `json:"type"` // "blob" or "tree"
	SHA  string `json:"sha"`
	Size int    `json:"size,omitempty"`
}

// gitHubTreeResponse is the GitHub API response for GET /repos/{owner}/{repo}/git/trees/{sha}?recursive=1
type gitHubTreeResponse struct {
	SHA       string            `json:"sha"`
	Tree      []gitHubTreeEntry `json:"tree"`
	Truncated bool              `json:"truncated"`
}

// gitHubContentResponse is the GitHub API response for GET /repos/{owner}/{repo}/contents/{path}
type gitHubContentResponse struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	SHA      string `json:"sha"`
	Size     int    `json:"size"`
	Content  string `json:"content"`  // base64-encoded
	Encoding string `json:"encoding"` // "base64"
	Type     string `json:"type"`     // "file" or "dir"
}

// NewGitHubInstaller creates a new installer.
func NewGitHubInstaller(dataDir string) *GitHubInstaller {
	return &GitHubInstaller{
		httpClient: httputil.NewClient(60 * time.Second),
		dataDir:    dataDir,
	}
}

// ListRemote discovers skills available in a GitHub repository.
// It scans for SKILL.md files following the standard discovery paths:
// 1. skills/*/SKILL.md (standard repo layout)
// 2. */SKILL.md (skills at root level)
// 3. SKILL.md (single skill repo)
func (g *GitHubInstaller) ListRemote(ctx context.Context, repo string) ([]RemoteSkill, error) {
	owner, repoName, err := parseRepo(repo)
	if err != nil {
		return nil, err
	}

	token := g.getToken()

	// Get the repo's default branch tree recursively
	tree, err := g.getRepoTree(ctx, owner, repoName, token)
	if err != nil {
		return nil, fmt.Errorf("fetching repo tree: %w", err)
	}

	skills := discoverSkills(tree, repoName)

	// Enrich with descriptions by fetching SKILL.md frontmatter
	for i := range skills {
		skillMDPath := skills[i].Path + "/SKILL.md"
		if skills[i].Path == "." {
			skillMDPath = "SKILL.md"
		}
		desc, err := g.fetchSkillDescription(ctx, owner, repoName, skillMDPath, token)
		if err != nil {
			slog.Debug("failed to fetch skill description", "path", skillMDPath, "err", err)
			continue
		}
		if desc.name != "" {
			skills[i].Name = desc.name
		}
		skills[i].Description = desc.description
	}

	slog.Info("discovered remote skills", "repo", repo, "count", len(skills))
	return skills, nil
}

// discoverSkills finds skills in a GitHub tree response.
// Extracted as a pure function to allow reuse and testability.
func discoverSkills(tree *gitHubTreeResponse, repoName string) []RemoteSkill {
	// Build a set of all paths for quick lookup
	pathSet := make(map[string]bool, len(tree.Tree))
	for _, entry := range tree.Tree {
		pathSet[entry.Path] = true
	}

	var skills []RemoteSkill
	seen := make(map[string]bool)

	for _, entry := range tree.Tree {
		if entry.Type != "blob" || !strings.HasSuffix(entry.Path, "/SKILL.md") {
			continue
		}

		// Extract the skill directory path (using path, not filepath — always POSIX for GitHub)
		skillDir := path.Dir(entry.Path)
		slug := path.Base(skillDir)

		if seen[skillDir] {
			continue
		}
		seen[skillDir] = true

		// Check if it has scripts
		hasScripts := pathSet[skillDir+"/scripts"]

		skills = append(skills, RemoteSkill{
			Name:       slug,
			Path:       skillDir,
			HasScripts: hasScripts,
		})
	}

	// Also check for SKILL.md at root (single skill repo)
	if pathSet["SKILL.md"] && len(skills) == 0 {
		skills = append(skills, RemoteSkill{
			Name:       repoName,
			Path:       ".",
			HasScripts: pathSet["scripts"],
		})
	}

	return skills
}

// Install downloads a skill from a GitHub repository and installs it to destDir.
// If skillPath is empty, it downloads the first skill found.
// skillPath is the path within the repo (e.g. "skills/code-review").
func (g *GitHubInstaller) Install(ctx context.Context, repo, skillPath, destDir string) (*InstallResult, error) {
	owner, repoName, err := parseRepo(repo)
	if err != nil {
		return nil, err
	}

	token := g.getToken()

	// Get the repo tree once for both discovery and download
	tree, err := g.getRepoTree(ctx, owner, repoName, token)
	if err != nil {
		return nil, fmt.Errorf("fetching repo tree: %w", err)
	}

	// If no specific skill path, discover skills from the cached tree
	if skillPath == "" {
		remotes := discoverSkills(tree, repoName)
		if len(remotes) == 0 {
			return nil, fmt.Errorf("no skills found in %s", repo)
		}
		skillPath = remotes[0].Path
	}

	// Determine the slug (directory name) — use path package (POSIX)
	slug := path.Base(skillPath)
	if skillPath == "." {
		slug = repoName
	}

	// Validate slug
	if !isValidSlug(slug) {
		return nil, fmt.Errorf("invalid skill slug: %q", slug)
	}

	skillDestDir := filepath.Join(destDir, slug)

	// Check if already exists
	if _, err := os.Stat(skillDestDir); err == nil {
		return nil, fmt.Errorf("skill %q already exists at %s", slug, skillDestDir)
	}

	// Find all files that belong to this skill
	prefix := skillPath + "/"
	if skillPath == "." {
		prefix = ""
	}

	var filesToDownload []gitHubTreeEntry
	for _, entry := range tree.Tree {
		if entry.Type != "blob" {
			continue
		}
		if skillPath == "." {
			// Root skill: download all files except common non-skill directories
			if isSkippedRootFile(entry.Path) {
				continue
			}
			filesToDownload = append(filesToDownload, entry)
		} else if strings.HasPrefix(entry.Path, prefix) {
			filesToDownload = append(filesToDownload, entry)
		}
	}

	if len(filesToDownload) == 0 {
		return nil, fmt.Errorf("no files found for skill at path %q in %s", skillPath, repo)
	}

	// Create destination directory
	if err := os.MkdirAll(skillDestDir, 0o755); err != nil {
		return nil, fmt.Errorf("creating skill directory: %w", err)
	}

	// Download each file
	result := &InstallResult{
		Slug:  slug,
		Path:  skillDestDir,
		Total: len(filesToDownload),
	}

	for _, entry := range filesToDownload {
		// Check context cancellation between downloads
		if ctx.Err() != nil {
			os.RemoveAll(skillDestDir)
			return nil, fmt.Errorf("install cancelled: %w", ctx.Err())
		}

		// Compute relative path within the skill directory
		relPath := entry.Path
		if prefix != "" {
			relPath = strings.TrimPrefix(entry.Path, prefix)
		}

		// Path traversal protection: ensure destPath stays inside skillDestDir
		destPath := filepath.Join(skillDestDir, filepath.FromSlash(relPath))
		cleanDest := filepath.Clean(destPath)
		cleanBase := filepath.Clean(skillDestDir) + string(os.PathSeparator)
		if !strings.HasPrefix(cleanDest, cleanBase) && cleanDest != filepath.Clean(skillDestDir) {
			slog.Warn("path traversal attempt blocked", "path", relPath)
			result.Skipped++
			continue
		}

		// Warn about large files (GitHub Contents API limit is 1MB)
		if entry.Size > 1_000_000 {
			slog.Warn("skipping large file (>1MB, GitHub Contents API limit)",
				"path", entry.Path, "size", entry.Size)
			result.Skipped++
			continue
		}

		content, err := g.fetchFileContent(ctx, owner, repoName, entry.Path, token)
		if err != nil {
			slog.Warn("failed to download file", "path", entry.Path, "err", err)
			result.Skipped++
			continue
		}

		// Create parent directories
		if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
			slog.Warn("failed to create dir", "path", filepath.Dir(destPath), "err", err)
			result.Skipped++
			continue
		}

		// Write file — make scripts executable
		perm := os.FileMode(0o644)
		if strings.HasPrefix(relPath, "scripts/") {
			perm = 0o755
		}

		if err := os.WriteFile(destPath, content, perm); err != nil {
			slog.Warn("failed to write file", "path", destPath, "err", err)
			result.Skipped++
			continue
		}

		result.Success++
	}

	if result.Success == 0 {
		// Cleanup empty directory
		os.RemoveAll(skillDestDir)
		return nil, fmt.Errorf("failed to download any files for skill %q", slug)
	}

	// Validate that SKILL.md exists — a directory without it isn't a valid skill
	skillMdPath := filepath.Join(skillDestDir, "SKILL.md")
	if _, err := os.Stat(skillMdPath); os.IsNotExist(err) {
		os.RemoveAll(skillDestDir)
		return nil, fmt.Errorf("installed directory for %q does not contain a SKILL.md — not a valid skill", slug)
	}

	if result.Skipped > 0 {
		slog.Warn("some files were skipped during install",
			"slug", slug,
			"skipped", result.Skipped,
			"total", result.Total,
		)
	}

	slog.Info("skill installed from GitHub",
		"repo", repo,
		"slug", slug,
		"files", result.Success,
		"skipped", result.Skipped,
		"dest", skillDestDir,
	)

	return result, nil
}

// isSkippedRootFile returns true for files that shouldn't be downloaded
// when installing a single-skill repo (root level).
func isSkippedRootFile(p string) bool {
	// Skip common non-skill directories
	for _, prefix := range []string{
		".github/", ".git/", "node_modules/", ".vscode/",
		".idea/", "__pycache__/", ".DS_Store",
	} {
		if strings.HasPrefix(p, prefix) || p == prefix {
			return true
		}
	}
	// Skip common root-only files that aren't part of the skill
	base := path.Base(p)
	switch strings.ToLower(base) {
	case "license", "license.md", "license.txt", "readme.md",
		".gitignore", ".editorconfig", "package.json", "package-lock.json",
		"pnpm-lock.yaml", "yarn.lock":
		// Only skip if at root level
		return !strings.Contains(p, "/")
	}
	return false
}

// ── GitHub API helpers ──────────────────────────────────────────────────────

func (g *GitHubInstaller) getRepoTree(ctx context.Context, owner, repo, token string) (*gitHubTreeResponse, error) {
	url := fmt.Sprintf("https://api.github.com/repos/%s/%s/git/trees/HEAD?recursive=1", owner, repo)

	var tree gitHubTreeResponse
	if err := g.doGitHubRequest(ctx, url, token, &tree); err != nil {
		return nil, err
	}

	if tree.Truncated {
		slog.Warn("GitHub tree response was truncated — some skills may not be discovered",
			"repo", owner+"/"+repo)
	}

	return &tree, nil
}

type skillDescription struct {
	name        string
	description string
}

func (g *GitHubInstaller) fetchSkillDescription(ctx context.Context, owner, repo, filePath, token string) (skillDescription, error) {
	content, err := g.fetchFileContent(ctx, owner, repo, filePath, token)
	if err != nil {
		return skillDescription{}, err
	}

	// Parse just the frontmatter for name + description
	fm, _ := splitFrontmatter(string(content))
	if fm == "" {
		return skillDescription{}, nil
	}

	// Quick parse for just name and description
	var s Skill
	parseFrontmatterInto(fm, &s)

	return skillDescription{
		name:        s.Name,
		description: s.Description,
	}, nil
}

func (g *GitHubInstaller) fetchFileContent(ctx context.Context, owner, repo, filePath, token string) ([]byte, error) {
	url := fmt.Sprintf("https://api.github.com/repos/%s/%s/contents/%s", owner, repo, filePath)

	var content gitHubContentResponse
	if err := g.doGitHubRequest(ctx, url, token, &content); err != nil {
		return nil, err
	}

	if content.Encoding != "base64" {
		return nil, fmt.Errorf("unexpected encoding %q for %s", content.Encoding, filePath)
	}

	// GitHub base64 content has newlines — strip them
	cleaned := strings.ReplaceAll(content.Content, "\n", "")
	data, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		return nil, fmt.Errorf("decoding base64 content for %s: %w", filePath, err)
	}

	return data, nil
}

func (g *GitHubInstaller) doGitHubRequest(ctx context.Context, url, token string, result any) error {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}

	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")

	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}

	resp, err := g.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("HTTP request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if resp.StatusCode == 404 {
			return fmt.Errorf("not found: %s", string(body))
		}
		if resp.StatusCode == 403 {
			return fmt.Errorf("forbidden (403): %s", string(body))
		}
		return fmt.Errorf("GitHub API %d: %s", resp.StatusCode, string(body))
	}

	if result != nil {
		if err := json.NewDecoder(resp.Body).Decode(result); err != nil {
			return fmt.Errorf("decode response: %w", err)
		}
	}

	return nil
}

// ── token helper ────────────────────────────────────────────────────────────

// getToken reads the GitHub token from env or auth.json.
// Returns empty string if no token available (public repos only).
func (g *GitHubInstaller) getToken() string {
	// Check env first (consistent with copilot provider)
	if tok := os.Getenv("GITHUB_TOKEN"); tok != "" {
		return tok
	}

	// Read from auth.json
	authFile := filepath.Join(g.dataDir, "auth.json")
	data, err := os.ReadFile(authFile)
	if err != nil {
		return ""
	}

	var authData map[string]struct {
		Access string `json:"access"`
	}
	if err := json.Unmarshal(data, &authData); err != nil {
		return ""
	}

	if entry, ok := authData["github-copilot"]; ok {
		return entry.Access
	}
	return ""
}

// ── helpers ─────────────────────────────────────────────────────────────────

// validRepoSegment matches valid GitHub owner/repo names.
// GitHub allows: alphanumeric, hyphens, dots, underscores. No slashes, no ".." sequences.
var validRepoSegment = regexp.MustCompile(`^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?$`)

// parseRepo splits "owner/repo" into owner and repo name.
// Also handles full GitHub URLs like "https://github.com/owner/repo".
func parseRepo(repo string) (owner, name string, err error) {
	repo = strings.TrimSpace(repo)

	// Handle full URLs
	repo = strings.TrimPrefix(repo, "https://github.com/")
	repo = strings.TrimPrefix(repo, "http://github.com/")
	repo = strings.TrimPrefix(repo, "github.com/")
	repo = strings.TrimSuffix(repo, "/")
	repo = strings.TrimSuffix(repo, ".git")

	parts := strings.SplitN(repo, "/", 3)
	if len(parts) < 2 || parts[0] == "" || parts[1] == "" {
		return "", "", fmt.Errorf("invalid repo format %q — expected \"owner/repo\"", repo)
	}

	owner = parts[0]
	name = parts[1]

	// Validate segments to prevent URL path manipulation
	if !validRepoSegment.MatchString(owner) {
		return "", "", fmt.Errorf("invalid GitHub owner %q", owner)
	}
	if !validRepoSegment.MatchString(name) {
		return "", "", fmt.Errorf("invalid GitHub repo name %q", name)
	}

	return owner, name, nil
}
