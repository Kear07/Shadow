package api

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os/exec"
	"runtime"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/kear07/ghost-server/internal/session"
)

// ProfileStore is the interface the setup handlers use for profile persistence.
type ProfileStore interface {
	GetProfile() (*session.Profile, error)
	SaveProfile(p *session.Profile) error
	DeleteProfile() error
	IsSetupComplete() (bool, error)
}

// ---------------------------------------------------------------------------
// GET /setup/status
// ---------------------------------------------------------------------------

// SetupStatusResponse is the response for GET /setup/status.
type SetupStatusResponse struct {
	Complete bool             `json:"complete"`
	Profile  *session.Profile `json:"profile,omitempty"`
}

// handleSetupStatus returns the current setup status.
//
//	@Summary		Get setup status
//	@Description	Check whether initial setup has been completed and return the profile if so.
//	@Tags			Setup
//	@Produce		json
//	@Success		200	{object}	SetupStatusResponse
//	@Failure		500	{object}	ErrorResponse
//	@Router			/setup/status [get]
func handleSetupStatus(ps ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		complete, err := ps.IsSetupComplete()
		if err != nil {
			slog.Error("setup status check failed", "err", err)
			respondError(w, http.StatusInternalServerError, "failed to check setup status")
			return
		}

		resp := SetupStatusResponse{Complete: complete}
		if complete {
			profile, err := ps.GetProfile()
			if err != nil {
				slog.Error("failed to get profile", "err", err)
			} else {
				resp.Profile = profile
			}
		}
		writeJSON(w, http.StatusOK, resp)
	}
}

// ---------------------------------------------------------------------------
// GET /setup/infer
// ---------------------------------------------------------------------------

// InferredProfile contains auto-detected user/machine info.
type InferredProfile struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	Shell    string `json:"shell"`
	Machine  string `json:"machine"` // CPU + RAM summary
}

// handleSetupInfer auto-detects user and machine information.
//
//	@Summary		Infer user profile
//	@Description	Auto-detect user name, email, username, OS, architecture, shell and machine info from the environment.
//	@Tags			Setup
//	@Produce		json
//	@Success		200	{object}	InferredProfile
//	@Router			/setup/infer [get]
func handleSetupInfer() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p := InferredProfile{
			OS:   runtime.GOOS,
			Arch: runtime.GOARCH,
		}

		// username
		if out, err := runCmd("whoami"); err == nil {
			p.Username = out
		}

		// git name
		if out, err := runCmd("git", "config", "--global", "user.name"); err == nil {
			p.Name = out
		}

		// git email
		if out, err := runCmd("git", "config", "--global", "user.email"); err == nil {
			p.Email = out
		}

		// shell — detecção cross-platform
		switch runtime.GOOS {
		case platformWindows:
			windowsFallbacks(&p, runCmd)
		default:
			if out, err := runCmd("sh", "-c", "echo $SHELL"); err == nil {
				p.Shell = out
			}
		}

		// Fallback cross-platform: derivar nome do username quando git config está vazio.
		// Padrão: "first.last" → "First Last" (comum em ambientes corporativos).
		if p.Name == "" && p.Username != "" {
			p.Name = nameFromUsername(p.Username)
		}

		// Fallback cross-platform: derivar email do username quando git config está vazio.
		// Padrão: "first.last" → "first.last@email.com" (convenção padrão).
		// Usa sanitizeUsername pra remover domínio Windows (DOMAIN\user → user).
		if p.Email == "" && p.Username != "" {
			p.Email = emailFromUsername(p.Username)
		}

		// machine info (CPU + RAM)
		p.Machine = inferMachine()

		writeJSON(w, http.StatusOK, p)
	}
}

// ---------------------------------------------------------------------------
// POST /setup/complete
// ---------------------------------------------------------------------------

// SetupCompleteRequest is the body for POST /setup/complete.
type SetupCompleteRequest struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	Role     string `json:"role"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	Shell    string `json:"shell"`
	Machine  string `json:"machine"`
}

// handleSetupComplete finalizes the initial setup by saving the user profile.
//
//	@Summary		Complete setup
//	@Description	Finalize the initial setup by saving the user profile.
//	@Tags			Setup
//	@Accept			json
//	@Produce		json
//	@Param			body	body		SetupCompleteRequest	true	"User profile data"
//	@Success		200		{object}	session.Profile
//	@Failure		400		{object}	ErrorResponse
//	@Failure		500		{object}	ErrorResponse
//	@Router			/setup/complete [post]
func handleSetupComplete(ps ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req SetupCompleteRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		now := time.Now().UTC()
		profile := &session.Profile{
			Name:          req.Name,
			Email:         req.Email,
			Username:      req.Username,
			Role:          req.Role,
			OS:            req.OS,
			Arch:          req.Arch,
			Shell:         req.Shell,
			Machine:       req.Machine,
			SetupComplete: true,
			CreatedAt:     now,
			UpdatedAt:     now,
		}

		if err := ps.SaveProfile(profile); err != nil {
			slog.Error("failed to save profile", "err", err)
			respondError(w, http.StatusInternalServerError, "failed to save profile")
			return
		}

		slog.Info("setup completed", "name", profile.Name, "email", profile.Email)
		writeJSON(w, http.StatusOK, profile)
	}
}

// ---------------------------------------------------------------------------
// PATCH /setup/profile
// ---------------------------------------------------------------------------

// handleSetupPatchProfile partially updates the existing user profile.
//
//	@Summary		Patch profile
//	@Description	Partially update the existing user profile. Only provided fields are changed.
//	@Tags			Setup
//	@Accept			json
//	@Produce		json
//	@Param			body	body		map[string]string	true	"Fields to update (name, email, username, role, os, arch, shell, machine)"
//	@Success		200		{object}	session.Profile
//	@Failure		400		{object}	ErrorResponse
//	@Failure		404		{object}	ErrorResponse
//	@Failure		500		{object}	ErrorResponse
//	@Router			/setup/profile [patch]
func handleSetupPatchProfile(ps ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		existing, err := ps.GetProfile()
		if err != nil {
			respondError(w, http.StatusNotFound, "no profile found")
			return
		}

		// Decode partial update into a map so we only touch provided fields.
		var patch map[string]string
		if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		if v, ok := patch["name"]; ok {
			existing.Name = v
		}
		if v, ok := patch["email"]; ok {
			existing.Email = v
		}
		if v, ok := patch["username"]; ok {
			existing.Username = v
		}
		if v, ok := patch["role"]; ok {
			existing.Role = v
		}
		if v, ok := patch["os"]; ok {
			existing.OS = v
		}
		if v, ok := patch["arch"]; ok {
			existing.Arch = v
		}
		if v, ok := patch["shell"]; ok {
			existing.Shell = v
		}
		if v, ok := patch["machine"]; ok {
			existing.Machine = v
		}

		existing.UpdatedAt = time.Now().UTC()

		if err := ps.SaveProfile(existing); err != nil {
			slog.Error("failed to update profile", "err", err)
			respondError(w, http.StatusInternalServerError, "failed to update profile")
			return
		}

		writeJSON(w, http.StatusOK, existing)
	}
}

// ---------------------------------------------------------------------------
// DELETE /setup
// ---------------------------------------------------------------------------

// handleSetupReset deletes the saved profile and resets setup state.
//
//	@Summary		Reset setup
//	@Description	Delete the saved profile and reset the setup state so the user can start over.
//	@Tags			Setup
//	@Produce		json
//	@Success		200	{object}	map[string]string
//	@Failure		500	{object}	ErrorResponse
//	@Router			/setup [delete]
func handleSetupReset(ps ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := ps.DeleteProfile(); err != nil {
			slog.Error("failed to delete profile", "err", err)
			respondError(w, http.StatusInternalServerError, "failed to reset setup")
			return
		}
		slog.Info("setup reset — profile deleted")
		writeJSON(w, http.StatusOK, map[string]string{"status": "reset"})
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// runCmd executes a command and returns trimmed stdout.
func runCmd(name string, args ...string) (string, error) {
	out, err := exec.Command(name, args...).Output()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// inferMachine returns a human-readable machine summary (CPU + RAM).
func inferMachine() string {
	var parts []string

	switch runtime.GOOS {
	case platformDarwin:
		if cpu, err := runCmd("sysctl", "-n", "machdep.cpu.brand_string"); err == nil {
			parts = append(parts, cpu)
		}
		if mem, err := runCmd("sysctl", "-n", "hw.memsize"); err == nil {
			// Converte bytes para GB
			var bytes int64
			if _, err := fmt.Sscanf(mem, "%d", &bytes); err == nil {
				gb := bytes / (1024 * 1024 * 1024)
				parts = append(parts, fmt.Sprintf("%d GB RAM", gb))
			}
		}
	case "linux":
		if cpu, err := runCmd("sh", "-c", `grep -m1 'model name' /proc/cpuinfo | cut -d: -f2`); err == nil && cpu != "" {
			parts = append(parts, strings.TrimSpace(cpu))
		}
		if mem, err := runCmd("sh", "-c", `grep MemTotal /proc/meminfo | awk '{printf "%.0f GB RAM", $2/1024/1024}'`); err == nil {
			parts = append(parts, mem)
		}
	case platformWindows:
		// CPU via PowerShell Get-CimInstance (disponível em Windows 10+)
		if cpu, err := runCmd("powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor).Name"); err == nil && cpu != "" {
			parts = append(parts, strings.TrimSpace(cpu))
		}
		// RAM via PowerShell Get-CimInstance
		if mem, err := runCmd("powershell", "-NoProfile", "-Command",
			`[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)`); err == nil && mem != "" {
			parts = append(parts, mem+" GB RAM")
		}
	}

	if len(parts) == 0 {
		return fmt.Sprintf("%s/%s", runtime.GOOS, runtime.GOARCH)
	}
	return strings.Join(parts, ", ")
}

// nameFromUsername extrai o nome legível a partir do username do Windows.
// Entrada esperada: "DOMAIN\first.last" ou "first.last".
// Saída: "First Last" (title-case, unicode-safe).
func nameFromUsername(username string) string {
	user := sanitizeUsername(username)
	parts := strings.Split(user, ".")
	for i, part := range parts {
		if len(part) > 0 {
			r, size := utf8.DecodeRuneInString(part)
			parts[i] = string(unicode.ToUpper(r)) + strings.ToLower(part[size:])
		}
	}
	return strings.Join(parts, " ")
}

// sanitizeUsername remove o prefixo de domínio Windows (DOMAIN\user → user).
func sanitizeUsername(username string) string {
	if idx := strings.LastIndex(username, "\\"); idx >= 0 {
		return username[idx+1:]
	}
	return username
}

// emailFromUsername deriva o email corporativo a partir do username.
// Padrão: "DOMAIN\first.last" → "first.last@email.com".
// Só gera email se o username sanitizado contiver "." (indica first.last).
func emailFromUsername(username string) string {
	user := sanitizeUsername(username)
	if user == "" || !strings.Contains(user, ".") {
		return ""
	}
	return "" // no default email domain in Shadow
}

// cmdRunnerFunc é a assinatura de uma função que executa comandos externos.
// Permite injeção em testes para simular respostas de comandos Windows.
type cmdRunnerFunc func(name string, args ...string) (string, error)

// windowsFallbacks preenche campos do perfil que podem estar vazios em instalações
// Windows novas (sem git config). Extrai nome do username e email via whoami /upn.
func windowsFallbacks(p *InferredProfile, run cmdRunnerFunc) {
	if p.Name == "" && p.Username != "" {
		p.Name = nameFromUsername(p.Username)
	}
	if p.Email == "" {
		// whoami /upn retorna o UPN (ex: "first.last@company.com") em máquinas domain-joined.
		if out, err := run("whoami", "/upn"); err == nil && out != "" && strings.Contains(out, "@") {
			p.Email = out
		}
	}
	// Detecta versão do PowerShell
	if out, err := run("powershell", "-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"); err == nil {
		p.Shell = "PowerShell " + out
	} else {
		p.Shell = "cmd.exe"
	}
}
