package api

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// errSkillNotFound is a sentinel for "skill doesn't exist in the registry".
var errSkillNotFound = errors.New("skill not found in registry")

// skillSSE broadcasts a skill event to all connected SSE clients.
func skillSSE(hub *SSEHub, action string, props map[string]any) {
	if props == nil {
		props = make(map[string]any)
	}
	props["action"] = action
	// Broadcast to empty directory to reach all clients
	hub.Broadcast("", SSEEvent{
		Type:       "skill.reloaded",
		Properties: props,
	})
}

// ── request / response types ────────────────────────────────────────────────

type createSkillRequest struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Content     string `json:"content"`
}

type installSkillRequest struct {
	Repo  string `json:"repo"`            // "owner/repo" or full GitHub URL
	Skill string `json:"skill,omitempty"` // specific skill path within repo (optional)
	Scope string `json:"scope,omitempty"` // "agent" (default) or "project"
}

type skillsListResponse struct {
	Skills     []skills.Skill `json:"skills"`
	AgentDir   string         `json:"agentDir"`
	ProjectDir string         `json:"projectDir"`
}

type remoteSkillsResponse struct {
	Repo   string               `json:"repo"`
	Skills []skills.RemoteSkill `json:"skills"`
}

// ── handlers ────────────────────────────────────────────────────────────────

// handleListSkills handles GET /skills
//
// @Summary      List all skills
// @Description  Returns all loaded skills from both agent and project directories.
// @Tags         Skills
// @Produce      json
// @Param        directory  query  string  false  "Working directory to resolve project skills"
// @Success      200  {object}  skillsListResponse
// @Router       /skills [get]
func handleListSkills(mgr *skills.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// If a directory is provided, update project skills dir
		if dir := r.URL.Query().Get("directory"); dir != "" {
			projectSkillsDirs := resolveProjectSkillsDirs(dir)
			if err := mgr.SetProjectDirs(projectSkillsDirs); err != nil {
				slog.Warn("failed to set project skills dirs", "dirs", projectSkillsDirs, "err", err)
			}
		}

		// Always reload from filesystem so externally added skills
		// (e.g. npx, manual copy) are picked up without restarting.
		if err := mgr.LoadAll(); err != nil {
			slog.Warn("failed to reload skills on list", "err", err)
		}

		writeJSON(w, http.StatusOK, skillsListResponse{
			Skills:     mgr.List(),
			AgentDir:   mgr.AgentDir(),
			ProjectDir: mgr.ProjectDir(),
		})
	}
}

// handleCreateSkill handles POST /skills
//
// @Summary      Create a new skill
// @Description  Creates a new skill in the agent skills directory (~/.shadow/skills/).
// @Tags         Skills
// @Accept       json
// @Produce      json
// @Param        skill  body      createSkillRequest  true  "Skill to create"
// @Success      201    {object}  skills.Skill
// @Failure      400    {object}  ErrorResponse
// @Failure      500    {object}  ErrorResponse
// @Router       /skills [post]
func handleCreateSkill(mgr *skills.Manager, hub *SSEHub, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req createSkillRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}

		if req.Slug == "" || req.Name == "" {
			respondError(w, http.StatusBadRequest, "slug and name are required")
			return
		}

		skill, err := mgr.Create(req.Slug, req.Name, req.Description, req.Content)
		if err != nil {
			switch {
			case strings.Contains(err.Error(), "already exists"):
				respondError(w, http.StatusConflict, err.Error())
			case strings.Contains(err.Error(), "invalid skill slug"):
				respondError(w, http.StatusBadRequest, err.Error())
			default:
				respondError(w, http.StatusInternalServerError, "failed to create skill: "+err.Error())
			}
			return
		}

		// Emit SSE event
		skillSSE(hub, "created", map[string]any{"slug": skill.Slug})

		if tc != nil {
			attrs := map[string]string{"slug": skill.Slug, "source": "custom"}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventSkillCreated,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: attrs,
			})
			tc.Count("feature.skill.create", 1, attrs)
		}

		writeJSON(w, http.StatusCreated, *skill)
	}
}

// handleDeleteSkill handles DELETE /skills/{slug}
//
// @Summary      Delete a skill
// @Description  Removes a skill by moving it to .trash/. Requires source query param.
// @Tags         Skills
// @Produce      json
// @Param        slug    path   string  true  "Skill slug"
// @Param        source  query  string  true  "Skill source (agent or project)"
// @Success      200  {object}  map[string]string
// @Failure      400  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /skills/{slug} [delete]
func handleDeleteSkill(mgr *skills.Manager, hub *SSEHub, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		if slug == "" {
			respondError(w, http.StatusBadRequest, "slug is required")
			return
		}

		sourceStr := r.URL.Query().Get("source")
		if sourceStr == "" {
			sourceStr = scopeAgent // default
		}

		var source skills.SkillSource
		switch sourceStr {
		case scopeAgent:
			source = skills.SourceAgent
		case scopeProject:
			source = skills.SourceProject
		default:
			respondError(w, http.StatusBadRequest, "source must be 'agent' or 'project'")
			return
		}

		if err := mgr.Remove(slug, source); err != nil {
			switch {
			case strings.Contains(err.Error(), "invalid skill slug"):
				respondError(w, http.StatusBadRequest, err.Error())
			case strings.Contains(err.Error(), "not found"):
				respondError(w, http.StatusNotFound, err.Error())
			default:
				respondError(w, http.StatusInternalServerError, "failed to remove skill: "+err.Error())
			}
			return
		}

		// Emit SSE event
		skillSSE(hub, "removed", map[string]any{"slug": slug, "source": sourceStr})

		if tc != nil {
			attrs := map[string]string{"slug": slug, "source": sourceStr}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventSkillDeleted,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: attrs,
			})
			tc.Count("feature.skill.delete", 1, attrs)
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "removed", "slug": slug})
	}
}

// handleReloadSkills handles POST /skills/reload
//
// @Summary      Reload skills
// @Description  Reloads all skills from the filesystem.
// @Tags         Skills
// @Produce      json
// @Success      200  {object}  skillsListResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /skills/reload [post]
func handleReloadSkills(mgr *skills.Manager, hub *SSEHub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := mgr.LoadAll(); err != nil {
			respondError(w, http.StatusInternalServerError, "failed to reload skills: "+err.Error())
			return
		}

		// Emit SSE event
		skillSSE(hub, "reloaded", nil)

		writeJSON(w, http.StatusOK, skillsListResponse{
			Skills:     mgr.List(),
			AgentDir:   mgr.AgentDir(),
			ProjectDir: mgr.ProjectDir(),
		})
	}
}

// handleInstallSkill handles POST /skills/install
//
// @Summary      Install a skill from GitHub
// @Description  Downloads and installs a skill from a GitHub repository.
// @Tags         Skills
// @Accept       json
// @Produce      json
// @Param        install  body      installSkillRequest  true  "Install parameters"
// @Success      201      {object}  skills.InstallResult
// @Failure      400      {object}  ErrorResponse
// @Failure      409      {object}  ErrorResponse
// @Failure      500      {object}  ErrorResponse
// @Router       /skills/install [post]
func handleInstallSkill(mgr *skills.Manager, installer *skills.GitHubInstaller, hub *SSEHub, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req installSkillRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}

		if req.Repo == "" {
			respondError(w, http.StatusBadRequest, "repo is required (e.g. 'anthropics/skills')")
			return
		}

		// Determine destination directory
		destDir := mgr.AgentDir()
		source := scopeAgent
		if req.Scope == scopeProject {
			projDir := mgr.ProjectDir()
			if projDir == "" {
				respondError(w, http.StatusBadRequest, "no project directory configured — send a message first to set the working directory")
				return
			}
			destDir = projDir
			source = scopeProject
		}

		result, err := installer.Install(r.Context(), req.Repo, req.Skill, destDir)
		if err != nil {
			switch {
			case strings.Contains(err.Error(), "already exists"):
				respondError(w, http.StatusConflict, err.Error())
			case strings.Contains(err.Error(), "invalid skill slug"):
				respondError(w, http.StatusBadRequest, err.Error())
			case strings.Contains(err.Error(), "not found"):
				respondError(w, http.StatusNotFound, err.Error())
			default:
				respondError(w, http.StatusInternalServerError, "failed to install skill: "+err.Error())
			}
			return
		}
		result.Source = source

		// Reload skills after install
		if err := mgr.LoadAll(); err != nil {
			slog.Warn("failed to reload skills after install", "err", err)
		}

		// Emit SSE event
		skillSSE(hub, "installed", map[string]any{
			"slug":   result.Slug,
			"source": source,
			"repo":   req.Repo,
		})

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventSkillInstalled,
				Severity: telemetry.SeverityInfo,
				Module:   "api",
				Attributes: map[string]string{"source": "github", "slug": result.Slug},
			})
			tc.Count("feature.skill.install", 1, map[string]string{"source": "github", "slug": result.Slug})
		}

		writeJSON(w, http.StatusCreated, result)
	}
}

// handleListRemoteSkills handles GET /skills/remote
//
// @Summary      List remote skills
// @Description  Discovers skills available in a GitHub repository.
// @Tags         Skills
// @Produce      json
// @Param        repo  query  string  true  "GitHub repo (e.g. 'anthropics/skills')"
// @Success      200  {object}  remoteSkillsResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /skills/remote [get]
func handleListRemoteSkills(installer *skills.GitHubInstaller) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		repo := r.URL.Query().Get("repo")
		if repo == "" {
			respondError(w, http.StatusBadRequest, "repo query param is required")
			return
		}

		remotes, err := installer.ListRemote(r.Context(), repo)
		if err != nil {
			switch {
			case strings.Contains(err.Error(), "invalid repo format") || strings.Contains(err.Error(), "invalid GitHub"):
				respondError(w, http.StatusBadRequest, err.Error())
			case strings.Contains(err.Error(), "not found"):
				respondError(w, http.StatusNotFound, err.Error())
			case strings.Contains(err.Error(), "forbidden"):
				respondError(w, http.StatusForbidden, err.Error())
			default:
				respondError(w, http.StatusInternalServerError, "failed to list remote skills: "+err.Error())
			}
			return
		}

		writeJSON(w, http.StatusOK, remoteSkillsResponse{
			Repo:   repo,
			Skills: remotes,
		})
	}
}

// ── toggle request ─────────────────────────────────────────────────────────

type toggleSkillRequest struct {
	Enabled bool `json:"enabled"`
}

// handleToggleSkill handles POST /skills/{slug}/toggle
//
// @Summary      Toggle a skill
// @Description  Enables or disables a skill. Persists disabled state to config.
// @Tags         Skills
// @Accept       json
// @Produce      json
// @Param        slug    path   string              true  "Skill slug"
// @Param        source  query  string              false "Skill source (agent or project)" default(agent)
// @Param        toggle  body   toggleSkillRequest  true  "Toggle state"
// @Success      200     {object}  map[string]any
// @Failure      400     {object}  ErrorResponse
// @Failure      404     {object}  ErrorResponse
// @Failure      500     {object}  ErrorResponse
// @Router       /skills/{slug}/toggle [post]
func handleToggleSkill(mgr *skills.Manager, cfgMgr *ConfigManager, hub *SSEHub, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		if slug == "" {
			respondError(w, http.StatusBadRequest, "slug is required")
			return
		}

		sourceStr := r.URL.Query().Get("source")
		if sourceStr == "" {
			sourceStr = scopeAgent
		}
		if sourceStr != scopeAgent && sourceStr != scopeProject {
			respondError(w, http.StatusBadRequest, "source must be 'agent' or 'project'")
			return
		}

		var req toggleSkillRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}

		uniqueID := sourceStr + ":" + slug

		// Toggle in memory
		mgr.Toggle(uniqueID, req.Enabled)

		// Persist to config
		disabledIDs := mgr.GetDisabledIDs()
		patch, _ := json.Marshal(map[string]any{
			"skills": map[string]any{
				"disabled": disabledIDs,
			},
		})
		if _, err := cfgMgr.Merge(json.RawMessage(patch)); err != nil {
			slog.Warn("failed to persist skills disabled list", "err", err)
		}

		// Emit SSE event
		skillSSE(hub, "toggled", map[string]any{
			"slug":    slug,
			"source":  sourceStr,
			"enabled": req.Enabled,
		})

		if tc != nil {
			action := "enabled"
			if !req.Enabled {
				action = "disabled"
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventSkillToggled,
				Severity: telemetry.SeverityInfo,
				Module:   "api",
				Attributes: map[string]string{"skill": slug, "action": action},
			})
			tc.Count("feature.skill.toggle", 1, map[string]string{"action": action, "skill": slug})
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"slug":    slug,
			"source":  sourceStr,
			"enabled": req.Enabled,
		})
	}
}

// resolveProjectSkillsDirs returns all project skills directories for a working directory.
func resolveProjectSkillsDirs(workDir string) []string {
	if workDir == "" {
		return nil
	}
	return []string{
		filepath.Join(workDir, ".agents", "skills"),
		filepath.Join(workDir, ".claude", "skills"),
		filepath.Join(workDir, ".openai", "skills"),
		filepath.Join(workDir, ".copilot", "skills"),
		filepath.Join(workDir, ".cursor", "skills"),
		filepath.Join(workDir, ".windsurf", "skills"),
	}
}

// ── skills registry ─────────────────────────────────────────────────────────

// skillsRegistryURL is a var (not const) so tests can override it with a fake server.
var skillsRegistryURL = "" // configure via SHADOW_SKILLS_REGISTRY env

// RegistrySkill represents a skill available in the remote registry.
type RegistrySkill struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	Description string   `json:"description"`
	Author      string   `json:"author,omitempty"`
	Category    string   `json:"category,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	HasScripts  bool     `json:"hasScripts"`
	DownloadURL string   `json:"downloadUrl"`
	Size        int64    `json:"size,omitempty"`
	UpdatedAt   string   `json:"updatedAt,omitempty"`
}

// AnnotatedRegistrySkill extends RegistrySkill with local install status.
type AnnotatedRegistrySkill struct {
	RegistrySkill
	Installed        bool   `json:"installed"`
	InstalledVersion string `json:"installedVersion,omitempty"`
	UpdateAvailable  bool   `json:"updateAvailable"`
}

// installRegistryRequest is the body for POST /skills/install-registry.
type installRegistryRequest struct {
	SkillID string `json:"skillId"`
	Version string `json:"version,omitempty"` // empty = latest
}

// handleSkillsRegistry handles GET /skills/registry
//
// @Summary      List available skills from registry
// @Description  Fetches the remote skills registry from S3 and annotates entries with local install status.
// @Tags         Skills
// @Produce      json
// @Success      200  {array}   AnnotatedRegistrySkill
// @Failure      502  {object}  ErrorResponse
// @Router       /skills/registry [get]
func handleSkillsRegistry(mgr *skills.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// No registry configured — return empty list silently.
		if skillsRegistryURL == "" {
			if v := os.Getenv("SHADOW_SKILLS_REGISTRY"); v != "" {
				skillsRegistryURL = v
			} else {
				writeJSON(w, http.StatusOK, []AnnotatedRegistrySkill{})
				return
			}
		}

		// Fetch registry (public URL, no auth needed)
		client := httputil.NewClient(15 * time.Second)
		resp, err := client.Get(skillsRegistryURL)
		if err != nil {
			slog.Warn("skills registry fetch failed", "err", err)
			respondError(w, http.StatusBadGateway, "failed to fetch skills registry")
			return
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			slog.Warn("skills registry returned non-200", "status", resp.StatusCode)
			respondError(w, http.StatusBadGateway, fmt.Sprintf("registry returned HTTP %d", resp.StatusCode))
			return
		}

		body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20)) // 1MB max
		if err != nil {
			respondError(w, http.StatusBadGateway, "failed to read registry")
			return
		}

		var registry []RegistrySkill
		if err := json.Unmarshal(body, &registry); err != nil {
			slog.Warn("invalid skills registry JSON", "err", err)
			respondError(w, http.StatusBadGateway, "invalid registry format")
			return
		}

		// Build a map of locally installed skills for quick lookup.
		// Skills are identified by slug; we extract version from metadata.
		installed := make(map[string]string) // slug → version
		for _, s := range mgr.List() {
			ver := ""
			if s.Metadata != nil {
				ver = s.Metadata["version"]
			}
			installed[s.Slug] = ver
		}

		// Annotate each registry entry
		result := make([]AnnotatedRegistrySkill, 0, len(registry))
		for _, rs := range registry {
			a := AnnotatedRegistrySkill{RegistrySkill: rs}
			if localVer, ok := installed[rs.ID]; ok {
				a.Installed = true
				a.InstalledVersion = localVer
				a.UpdateAvailable = localVer != "" && localVer != rs.Version
			}
			result = append(result, a)
		}

		writeJSON(w, http.StatusOK, result)
	}
}

// handleInstallRegistrySkill handles POST /skills/install-registry
//
// @Summary      Install a skill from registry
// @Description  Downloads a skill zip from the S3 registry and installs it locally.
// @Tags         Skills
// @Accept       json
// @Produce      json
// @Param        body  body      installRegistryRequest  true  "Skill to install"
// @Success      201   {object}  map[string]any
// @Failure      400   {object}  ErrorResponse
// @Failure      404   {object}  ErrorResponse
// @Failure      502   {object}  ErrorResponse
// @Router       /skills/install-registry [post]
func handleInstallRegistrySkill(mgr *skills.Manager, hub *SSEHub, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req installRegistryRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}

		if req.SkillID == "" {
			respondError(w, http.StatusBadRequest, "skillId is required")
			return
		}

		// 1. Fetch registry to find the download URL
		registryEntry, err := findRegistrySkill(req.SkillID, req.Version)
		if err != nil {
			if errors.Is(err, errSkillNotFound) {
				respondError(w, http.StatusNotFound, err.Error())
			} else {
				slog.Warn("failed to query registry for skill", "id", req.SkillID, "err", err)
				respondError(w, http.StatusBadGateway, "failed to query skill registry: "+err.Error())
			}
			return
		}

		// 2. Download the zip
		client := httputil.NewClient(60 * time.Second)
		resp, err := client.Get(registryEntry.DownloadURL)
		if err != nil {
			slog.Warn("failed to download skill zip", "url", registryEntry.DownloadURL, "err", err)
			respondError(w, http.StatusBadGateway, "failed to download skill")
			return
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			respondError(w, http.StatusBadGateway, fmt.Sprintf("download returned HTTP %d", resp.StatusCode))
			return
		}

		// 3. Save to temp file
		tmpFile, err := os.CreateTemp("", "skill-*.zip")
		if err != nil {
			respondError(w, http.StatusInternalServerError, "failed to create temp file")
			return
		}
		defer os.Remove(tmpFile.Name())
		defer tmpFile.Close()

		if _, err := io.Copy(tmpFile, io.LimitReader(resp.Body, 50<<20)); err != nil { // 50MB max
			respondError(w, http.StatusBadGateway, "failed to download skill zip")
			return
		}
		tmpFile.Close()

		// 4. Extract zip to skills directory
		destDir := mgr.AgentDir()
		slug, err := extractSkillZip(tmpFile.Name(), destDir)
		if err != nil {
			slog.Warn("failed to extract skill zip", "err", err)
			respondError(w, http.StatusInternalServerError, "failed to extract skill: "+err.Error())
			return
		}

		// 5. Reload skills
		if err := mgr.LoadAll(); err != nil {
			slog.Warn("failed to reload skills after registry install", "err", err)
		}

		// 6. Emit SSE event
		skillSSE(hub, "installed", map[string]any{
			"slug":    slug,
			"source":  "agent",
			"version": registryEntry.Version,
		})

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventSkillInstalled,
				Severity: telemetry.SeverityInfo,
				Module:   "api",
				Attributes: map[string]string{"source": "registry", "slug": slug},
			})
			tc.Count("feature.skill.install", 1, map[string]string{"source": "registry", "slug": slug})
		}

		writeJSON(w, http.StatusCreated, map[string]any{
			"slug":    slug,
			"version": registryEntry.Version,
			"source":  "agent",
			"path":    filepath.Join(destDir, slug),
		})
	}
}

// findRegistrySkill fetches the registry and finds a specific skill entry.
func findRegistrySkill(id, version string) (*RegistrySkill, error) {
	if skillsRegistryURL == "" {
		return nil, errSkillNotFound
	}
	client := httputil.NewClient(15 * time.Second)
	resp, err := client.Get(skillsRegistryURL)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch registry: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("registry returned HTTP %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("failed to read registry: %w", err)
	}

	var registry []RegistrySkill
	if err := json.Unmarshal(body, &registry); err != nil {
		return nil, fmt.Errorf("invalid registry format: %w", err)
	}

	for i, rs := range registry {
		if rs.ID == id {
			if version != "" && rs.Version != version {
				continue
			}
			return &registry[i], nil
		}
	}

	return nil, fmt.Errorf("%w: %q", errSkillNotFound, id)
}

// extractSkillZip extracts a skill zip archive into destDir.
// The zip is expected to contain files under a {slug}/ top-level directory.
// Returns the slug (directory name) of the extracted skill.
func extractSkillZip(zipPath, destDir string) (string, error) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", fmt.Errorf("failed to open zip: %w", err)
	}
	defer zr.Close()

	// Discover the slug from the zip structure.
	// Prefer deriving it from the directory that contains SKILL.md,
	// falling back to the first non-metadata top-level directory.
	var slug string

	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		dir, base := filepath.Split(f.Name)
		if base != "SKILL.md" {
			continue
		}
		dir = strings.Trim(dir, "/")
		if dir == "" {
			continue
		}
		parts := strings.SplitN(dir, "/", 2)
		if parts[0] != "" {
			slug = parts[0]
			break
		}
	}

	// Fallback: first non-empty, non-metadata top-level directory
	if slug == "" {
		for _, f := range zr.File {
			parts := strings.SplitN(f.Name, "/", 2)
			if len(parts) >= 1 && parts[0] != "" && parts[0] != "__MACOSX" {
				slug = parts[0]
				break
			}
		}
	}

	if slug == "" {
		return "", fmt.Errorf("could not determine skill slug from zip")
	}

	// Security: validate slug — must be a single path component with no separators or traversal
	if slug != filepath.Base(slug) || strings.Contains(slug, "..") || strings.ContainsAny(slug, "/\\") {
		return "", fmt.Errorf("invalid slug in zip: %q", slug)
	}

	targetDir := filepath.Join(destDir, slug)

	// Remove existing installation if any
	if _, err := os.Stat(targetDir); err == nil {
		if err := os.RemoveAll(targetDir); err != nil {
			return "", fmt.Errorf("failed to remove existing skill: %w", err)
		}
	}

	// Extract files
	for _, f := range zr.File {
		// Security: prevent path traversal
		cleanName := filepath.Clean(f.Name)
		if strings.HasPrefix(cleanName, "..") {
			continue
		}

		fullPath := filepath.Join(destDir, cleanName)

		// Ensure we stay within targetDir (the slug directory), not just destDir
		targetBase := filepath.Clean(targetDir)
		fullPathClean := filepath.Clean(fullPath)
		if fullPathClean != targetBase && !strings.HasPrefix(fullPathClean, targetBase+string(os.PathSeparator)) {
			continue
		}

		if f.FileInfo().IsDir() {
			os.MkdirAll(fullPath, 0o755)
			continue
		}

		// Create parent dirs
		os.MkdirAll(filepath.Dir(fullPath), 0o755)

		// Determine file permissions
		perm := f.Mode().Perm()
		if perm == 0 {
			perm = 0o644
		}
		// Make scripts executable
		if strings.Contains(f.Name, "scripts/") {
			perm = 0o755
		}

		outFile, err := os.OpenFile(fullPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, perm)
		if err != nil {
			return "", fmt.Errorf("failed to create file %s: %w", cleanName, err)
		}

		rc, err := f.Open()
		if err != nil {
			outFile.Close()
			return "", fmt.Errorf("failed to open zip entry %s: %w", f.Name, err)
		}

		_, err = io.Copy(outFile, io.LimitReader(rc, 10<<20)) // 10MB per file max
		rc.Close()
		outFile.Close()
		if err != nil {
			return "", fmt.Errorf("failed to write file %s: %w", cleanName, err)
		}
	}

	// Validate SKILL.md exists
	if _, err := os.Stat(filepath.Join(targetDir, "SKILL.md")); err != nil {
		// Clean up
		os.RemoveAll(targetDir)
		return "", fmt.Errorf("extracted skill does not contain SKILL.md")
	}

	return slug, nil
}

// isInternalSkillHost returns true if hostname is private/loopback.
func isInternalSkillHost(hostname string) bool {
	private := []string{
		"localhost", "127.", "0.0.0.0", "::1",
		"10.", "172.", "192.168.", "169.254.",
	}
	for _, p := range private {
		if strings.HasPrefix(hostname, p) {
			return true
		}
	}
	return false
}
