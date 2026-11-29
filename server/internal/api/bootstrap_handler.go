package api

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Dependency describes an external tool the app needs or recommends.
type Dependency struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
	Version     string `json:"version,omitempty"`
	Required    bool   `json:"required"`
	Installable bool   `json:"installable"`
	ManualHint  string `json:"manualHint,omitempty"`
}

// DependenciesResponse is the payload for GET /setup/dependencies.
type DependenciesResponse struct {
	Dependencies []Dependency `json:"dependencies"`
	AllMet       bool         `json:"allMet"`
	Platform     string       `json:"platform"`
}

// InstallRequest is the body for POST /setup/dependencies/install.
type InstallRequest struct {
	ID string `json:"id"`
}

// ---------------------------------------------------------------------------
// Dependency registry
// ---------------------------------------------------------------------------

// depSpec is the internal definition for a dependency.
type depSpec struct {
	id           string
	name         string
	description  string
	required     bool
	platforms    []string            // GOOS values where this dep applies; empty = all platforms
	binary       string              // binary name to look up in PATH
	versionArgs  []string            // args to get version (e.g. ["--version"])
	versionParse func(string) string // extract version from output
	install       map[string][]string // platform -> install command parts
	customInstall map[string]string  // platform -> shell script (for deps that need a script, not a package manager)
	manualHint   string              // shown when install is not automatable
}

// versionFirstLine returns the first line of output, trimmed.
func versionFirstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	return s
}

// parseSemverSuffix extracts version from "tool X.Y.Z ..." patterns.
func parseSemverSuffix(s string) string {
	for _, part := range strings.Fields(strings.TrimSpace(s)) {
		if len(part) > 0 && part[0] >= '0' && part[0] <= '9' {
			return part
		}
	}
	return versionFirstLine(s)
}

// windowsFnmInstallScript is the PowerShell script to install Node.js via fnm
// on Windows without admin privileges. Kept as a Go string because Go raw
// string literals (backtick-delimited) cannot contain backticks, which
// PowerShell uses extensively for escape sequences.
var windowsFnmInstallScript = "$ErrorActionPreference = 'Stop'\n" +
	"\n" +
	"Write-Output '>>> Installing fnm (Fast Node Manager)...'\n" +
	"winget install Schniz.fnm --scope user --source winget --accept-package-agreements --accept-source-agreements\n" +
	"\n" +
	"Write-Output '>>> Refreshing PATH...'\n" +
	"$userPath = [System.Environment]::GetEnvironmentVariable('PATH', 'User')\n" +
	"$machinePath = [System.Environment]::GetEnvironmentVariable('PATH', 'Machine')\n" +
	"$env:PATH = \"$userPath;$machinePath\"\n" +
	"\n" +
	"$currentPolicy = Get-ExecutionPolicy -Scope CurrentUser\n" +
	"if ($currentPolicy -eq 'Restricted' -or $currentPolicy -eq 'Undefined') {\n" +
	"    Write-Output '>>> Setting execution policy to RemoteSigned...'\n" +
	"    Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force\n" +
	"}\n" +
	"\n" +
	"Write-Output '>>> Installing Node.js LTS via fnm...'\n" +
	"fnm install --lts\n" +
	"\n" +
	"Write-Output '>>> Activating Node.js...'\n" +
	"fnm env --use-on-cd --shell power-shell | Out-String | Invoke-Expression\n" +
	"\n" +
	"$nodeVer = node --version\n" +
	"$npmVer = npm --version\n" +
	"Write-Output \">>> Node.js $nodeVer installed (npm $npmVer)\"\n" +
	"\n" +
	"$fnmLine = 'fnm env --use-on-cd --shell power-shell | Out-String | Invoke-Expression'\n" +
	"if (!(Test-Path $PROFILE)) {\n" +
	"    New-Item -Path $PROFILE -ItemType File -Force | Out-Null\n" +
	"}\n" +
	"if (!(Select-String -Path $PROFILE -Pattern 'fnm env' -Quiet -ErrorAction SilentlyContinue)) {\n" +
	"    Add-Content -Path $PROFILE -Value $fnmLine\n" +
	"    Write-Output '>>> PowerShell profile updated with fnm auto-load'\n" +
	"}\n"

// knownDeps defines all dependencies and how to install them per platform.
// Order matters — package managers (brew/winget) must come first since other deps depend on them.
var knownDeps = []depSpec{
	{
		id:          "brew",
		name:        "Homebrew",
		description: "Gerenciador de pacotes do macOS — necessário para instalar as demais ferramentas",
		required:    true,
		platforms:   []string{platformDarwin},
		binary:      "brew",
		versionArgs: []string{"--version"},
		versionParse: parseSemverSuffix,
		customInstall: map[string]string{
			platformDarwin: `mkdir -p ~/.homebrew && curl -fsSL https://github.com/Homebrew/brew/tarball/master | tar xz --strip-components=1 -C ~/.homebrew && echo '' >> ~/.zshrc && echo '# Homebrew (user-level install)' >> ~/.zshrc && echo 'export PATH="$HOME/.homebrew/bin:$HOME/.homebrew/sbin:$PATH"' >> ~/.zshrc && export PATH="$HOME/.homebrew/bin:$HOME/.homebrew/sbin:$PATH" && brew --version`,
		},
	},
	{
		id:          "winget",
		name:        "WinGet",
		description: "Gerenciador de pacotes do Windows — necessário para instalar as demais ferramentas",
		required:    true,
		platforms:   []string{platformWindows},
		binary:      "winget",
		versionArgs: []string{"--version"},
		versionParse: func(s string) string {
			// "v1.7.11261" → "1.7.11261"
			return strings.TrimPrefix(strings.TrimSpace(s), "v")
		},
		// winget comes pre-installed on Windows 11 and modern Windows 10.
		// If missing, user must install App Installer from the Microsoft Store.
		// No automated install — it requires msixbundle/Store, not a simple command.
		manualHint: "Instale 'App Installer' pela Microsoft Store: https://aka.ms/getwinget",
	},
	{
		id:          "rg",
		name:        "Ripgrep",
		description: "Busca rápida em arquivos — melhora a performance do GrepTool (opcional, há fallback nativo)",
		required:    false,
		binary:      "rg",
		versionArgs: []string{"--version"},
		versionParse: parseSemverSuffix,
		install: map[string][]string{
			platformDarwin:  {"brew", "install", "ripgrep"},
			"linux":   {"sudo", "-n", "apt-get", "install", "-y", "ripgrep"},
			platformWindows: {"winget", "install", "--id", "BurntSushi.ripgrep.MSVC", "-e", "--source", "winget", "--accept-source-agreements", "--accept-package-agreements"},
		},
	},
	{
		id:          "node",
		name:        "Node.js",
		description: "Runtime para MCP servers, skills JS/TS e npx",
		required:    true,
		binary:      "node",
		versionArgs: []string{"--version"},
		versionParse: func(s string) string {
			return strings.TrimPrefix(strings.TrimSpace(s), "v")
		},
		install: map[string][]string{
			platformDarwin: {"brew", "install", "node"},
			"linux":  {"sudo", "-n", "apt-get", "install", "-y", "nodejs"},
		},
		// Windows: install via fnm (Fast Node Manager) — no admin required.
		// fnm installs to %APPDATA%\fnm, node to %APPDATA%\fnm\node-versions.
		// Uses winget for fnm, then fnm for Node.js LTS.
		customInstall: map[string]string{
			platformWindows: windowsFnmInstallScript,
		},
	},
	{
		id:          "python3",
		name:        "Python 3",
		description: "Execução de skills e scripts em Python",
		required:    true,
		binary:      "python3",
		versionArgs: []string{"--version"},
		versionParse: parseSemverSuffix,
		install: map[string][]string{
			platformDarwin:  {"brew", "install", "python3"},
			"linux":   {"sudo", "-n", "apt-get", "install", "-y", "python3"},
			platformWindows: {"winget", "install", "--id", "Python.Python.3.12", "-e", "--source", "winget", "--accept-source-agreements", "--accept-package-agreements"},
		},
	},
	{
		id:          "ollama",
		name:        "Ollama",
		description: "Runtime local de modelos de IA — permite usar modelos offline sem API key",
		required:    false,
		binary:      "ollama",
		versionArgs: []string{"--version"},
		versionParse: func(s string) string {
			// "ollama version is 0.1.32" → "0.1.32"
			parts := strings.Fields(strings.TrimSpace(s))
			if len(parts) > 0 {
				return parts[len(parts)-1]
			}
			return strings.TrimSpace(s)
		},
		install: map[string][]string{
			platformDarwin:  {"brew", "install", "ollama"},
			platformWindows: {"winget", "install", "--id", "Ollama.Ollama", "-e", "--source", "winget", "--accept-source-agreements", "--accept-package-agreements"},
		},
		manualHint: "Linux: curl -fsSL https://ollama.com/install.sh | sh",
	},
}

// ---------------------------------------------------------------------------
// PATH refresh — after installing tools, the process PATH may be stale
// ---------------------------------------------------------------------------

// refreshPATH appends common install directories to the current process PATH
// pathMu serializes refreshPATH to prevent concurrent read-modify-write
// races on os.Getenv("PATH") / os.Setenv("PATH").
var pathMu sync.Mutex

// refreshPATH adds common install directories to the process PATH
// so that exec.LookPath can find newly installed binaries without restarting.
// Idempotent — already-present dirs are skipped.
func refreshPATH() {
	pathMu.Lock()
	defer pathMu.Unlock()

	home, _ := os.UserHomeDir()
	if home == "" {
		return
	}

	var extraDirs []string

	switch runtime.GOOS {
	case platformDarwin:
		extraDirs = []string{
			filepath.Join(home, ".homebrew", "bin"),
			filepath.Join(home, ".homebrew", "sbin"),
			"/opt/homebrew/bin",
			"/opt/homebrew/sbin",
			"/usr/local/bin",
			"/usr/local/sbin",
		}
	case platformWindows:
		localAppData := os.Getenv("LOCALAPPDATA")
		appData := os.Getenv("APPDATA")
		programFiles := os.Getenv("ProgramFiles")
		if localAppData == "" {
			localAppData = filepath.Join(home, "AppData", "Local")
		}
		if appData == "" {
			appData = filepath.Join(home, "AppData", "Roaming")
		}
		if programFiles == "" {
			programFiles = `C:\Program Files`
		}

		// On Windows, also reload user-level PATH from the registry.
		// This picks up changes made by installers (e.g. winget, fnm) that
		// modify the user PATH env var but don't affect the current process.
		if userPath := readWindowsUserPATH(); userPath != "" {
			for _, p := range strings.Split(userPath, ";") {
				p = strings.TrimSpace(p)
				// Expand %USERPROFILE%, %APPDATA%, %LOCALAPPDATA%
				p = os.Expand(p, func(key string) string {
					switch strings.ToUpper(key) {
					case "USERPROFILE":
						return home
					case "APPDATA":
						return appData
					case "LOCALAPPDATA":
						return localAppData
					default:
						return os.Getenv(key)
					}
				})
				if p != "" {
					extraDirs = append(extraDirs, p)
				}
			}
		}

		extraDirs = append(extraDirs,
			// Git
			filepath.Join(programFiles, "Git", "cmd"),
			filepath.Join(programFiles, "Git", "bin"),
			// Node.js (system-wide install)
			filepath.Join(programFiles, "nodejs"),
			// fnm (Fast Node Manager) — user-level Node.js
			filepath.Join(appData, "fnm"),
			// Python (common winget install paths)
			filepath.Join(localAppData, "Programs", "Python", "Python312"),
			filepath.Join(localAppData, "Programs", "Python", "Python312", "Scripts"),
			filepath.Join(localAppData, "Programs", "Python", "Python311"),
			filepath.Join(localAppData, "Programs", "Python", "Python311", "Scripts"),
			// Scoop
			filepath.Join(home, "scoop", "shims"),
			// Cargo / Rust
			filepath.Join(home, ".cargo", "bin"),
			// winget installed user-scope apps
			filepath.Join(localAppData, "Microsoft", "WinGet", "Links"),
		)
	case "linux":
		extraDirs = []string{
			"/usr/local/bin",
			"/usr/bin",
			"/snap/bin",
			filepath.Join(home, ".local", "bin"),
			filepath.Join(home, ".cargo", "bin"),
		}
	}

	if len(extraDirs) == 0 {
		return
	}

	currentPATH := os.Getenv("PATH")
	pathSep := string(os.PathListSeparator)
	pathSet := make(map[string]bool)
	for _, p := range strings.Split(currentPATH, pathSep) {
		pathSet[p] = true
	}

	var added []string
	for _, dir := range extraDirs {
		if pathSet[dir] {
			continue
		}
		// Only add if the directory actually exists
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			added = append(added, dir)
			pathSet[dir] = true
		}
	}

	if len(added) > 0 {
		newPATH := currentPATH + pathSep + strings.Join(added, pathSep)
		os.Setenv("PATH", newPATH)
		slog.Info("refreshed PATH with new install dirs", "added", added)
	}
}

// readWindowsUserPATH reads the user-level PATH from the Windows registry.
// Returns empty string on non-Windows or on error.
func readWindowsUserPATH() string {
	if runtime.GOOS != platformWindows {
		return ""
	}
	// Use reg.exe to query the user environment PATH — works without admin.
	out, err := exec.Command("reg", "query", `HKCU\Environment`, "/v", "Path").CombinedOutput()
	if err != nil {
		return ""
	}
	// Output format:
	//   HKEY_CURRENT_USER\Environment
	//       Path    REG_EXPAND_SZ    C:\Users\...\bin;...
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "Path") || strings.HasPrefix(line, "PATH") {
			// Split by whitespace: "Path    REG_EXPAND_SZ    <value>"
			parts := strings.SplitN(line, "REG_EXPAND_SZ", 2)
			if len(parts) < 2 {
				parts = strings.SplitN(line, "REG_SZ", 2)
			}
			if len(parts) == 2 {
				return strings.TrimSpace(parts[1])
			}
		}
	}
	return ""
}

// tryFnmNode attempts to find node installed via fnm on Windows.
// fnm stores node versions in %APPDATA%\fnm\node-versions\<ver>\installation.
// Returns the path to the node binary if found, empty string otherwise.
func tryFnmNode() string {
	if runtime.GOOS != platformWindows {
		return ""
	}
	appData := os.Getenv("APPDATA")
	if appData == "" {
		home, _ := os.UserHomeDir()
		if home == "" {
			return ""
		}
		appData = filepath.Join(home, "AppData", "Roaming")
	}

	versionsDir := filepath.Join(appData, "fnm", "node-versions")
	entries, err := os.ReadDir(versionsDir)
	if err != nil {
		return ""
	}

	// Find the latest version directory
	for i := len(entries) - 1; i >= 0; i-- {
		if !entries[i].IsDir() {
			continue
		}
		nodePath := filepath.Join(versionsDir, entries[i].Name(), "installation", "node.exe")
		if _, err := os.Stat(nodePath); err == nil {
			return filepath.Dir(nodePath)
		}
	}
	return ""
}

// ---------------------------------------------------------------------------
// Dependency checking
// ---------------------------------------------------------------------------

// checkDependency probes a single dependency and returns its status.
func checkDependency(spec depSpec) Dependency {
	dep := Dependency{
		ID:          spec.id,
		Name:        spec.name,
		Description: spec.description,
		Required:    spec.required,
		Installable: len(spec.install) > 0 || len(spec.customInstall) > 0,
		ManualHint:  spec.manualHint,
	}

	bin := spec.binary
	// On Windows, python3 might be just "python"
	if runtime.GOOS == platformWindows && bin == "python3" {
		if _, err := exec.LookPath("python3"); err != nil {
			bin = "python"
		}
	}

	path, err := exec.LookPath(bin)
	if err != nil {
		// On Windows, try fnm-managed node if regular lookup fails
		if runtime.GOOS == platformWindows && spec.id == "node" {
			if fnmDir := tryFnmNode(); fnmDir != "" {
				path = filepath.Join(fnmDir, "node.exe")
				slog.Info("found fnm-managed node", "path", path)
				// Also add this dir to PATH so future lookups work
				currentPATH := os.Getenv("PATH")
				if !strings.Contains(currentPATH, fnmDir) {
					os.Setenv("PATH", fnmDir+string(os.PathListSeparator)+currentPATH)
				}
			} else {
				return dep
			}
		} else {
			return dep
		}
	}

	dep.Installed = true

	// Try to get version
	if len(spec.versionArgs) > 0 {
		out, err := exec.Command(path, spec.versionArgs...).CombinedOutput()
		if err == nil {
			ver := string(out)
			if spec.versionParse != nil {
				ver = spec.versionParse(ver)
			} else {
				ver = versionFirstLine(ver)
			}
			dep.Version = strings.TrimSpace(ver)
		}
	}

	return dep
}

// checkAllDependencies checks all dependencies in parallel.
// Only deps relevant to the current platform are included.
func checkAllDependencies() DependenciesResponse {
	platform := runtime.GOOS

	// Filter deps for current platform
	var relevant []depSpec
	for _, spec := range knownDeps {
		if len(spec.platforms) == 0 || containsStr(spec.platforms, platform) {
			relevant = append(relevant, spec)
		}
	}

	deps := make([]Dependency, len(relevant))
	var wg sync.WaitGroup
	wg.Add(len(relevant))

	for i, spec := range relevant {
		go func(idx int, s depSpec) {
			defer wg.Done()
			deps[idx] = checkDependency(s)
		}(i, spec)
	}

	wg.Wait()

	// allMet considers only required deps — optional deps don't block onboarding.
	allMet := true
	for _, d := range deps {
		if d.Required && !d.Installed {
			allMet = false
			break
		}
	}

	return DependenciesResponse{
		Dependencies: deps,
		AllMet:       allMet,
		Platform:     platform,
	}
}

// containsStr checks if a slice contains a string.
func containsStr(slice []string, s string) bool {
	for _, v := range slice {
		if v == s {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------
// GET /setup/dependencies
// ---------------------------------------------------------------------------

// handleGetDependencies checks all external dependencies and returns their status.
//
//	@Summary		Check dependencies
//	@Description	Check all external tools/binaries the app needs and return their install status.
//	@Tags			Setup
//	@Produce		json
//	@Success		200	{object}	DependenciesResponse
//	@Router			/setup/dependencies [get]
func handleGetDependencies() http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		resp := checkAllDependencies()
		writeJSON(w, http.StatusOK, resp)
	}
}

// ---------------------------------------------------------------------------
// POST /setup/dependencies/install  (SSE stream)
// ---------------------------------------------------------------------------

// handleInstallDependency installs a single dependency and streams output via SSE.
//
//	@Summary		Install dependency
//	@Description	Install a missing external tool. Streams install output via Server-Sent Events.
//	@Tags			Setup
//	@Accept			json
//	@Produce		text/event-stream
//	@Param			body	body	InstallRequest	true	"Dependency to install"
//	@Success		200
//	@Failure		400	{object}	ErrorResponse
//	@Router			/setup/dependencies/install [post]
func handleInstallDependency() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Security: only allow install from localhost — this endpoint runs OS commands.
		if !isLocalRequest(r) {
			respondError(w, http.StatusForbidden, "install only allowed from localhost")
			return
		}

		var req InstallRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		// Find the dependency spec
		var spec *depSpec
		for i := range knownDeps {
			if knownDeps[i].id == req.ID {
				spec = &knownDeps[i]
				break
			}
		}
		if spec == nil {
			slog.Warn("unknown dependency requested", "id", req.ID)
			respondError(w, http.StatusBadRequest, "unknown dependency")
			return
		}

		// Check platform applicability
		platform := runtime.GOOS
		if len(spec.platforms) > 0 && !containsStr(spec.platforms, platform) {
			slog.Warn("dependency not applicable on platform", "id", spec.id, "platform", platform)
			respondError(w, http.StatusBadRequest, "dependency not applicable on this platform")
			return
		}

		// Determine install method: customInstall (shell script) or install (command array)
		customScript, hasCustom := spec.customInstall[platform]
		installCmd, hasCmd := spec.install[platform]
		if !hasCustom && (!hasCmd || len(installCmd) == 0) {
			slog.Warn("no install method for dependency", "id", spec.id, "platform", platform)
			respondError(w, http.StatusBadRequest, "no install method available for this platform")
			return
		}

		// Set up SSE
		flusher, ok := w.(http.Flusher)
		if !ok {
			respondError(w, http.StatusInternalServerError, "streaming not supported")
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")

		sendSSE := func(event, data string) {
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
			flusher.Flush()
		}

		sendOutput := func(line string) {
			b, _ := json.Marshal(map[string]string{"text": line})
			sendSSE("output", string(b))
		}

		sendStatus := func(status string, message string) {
			b, _ := json.Marshal(map[string]string{"status": status, "message": message})
			sendSSE("status", string(b))
		}

		sendStatus("installing", fmt.Sprintf("Instalando %s...", spec.name))

		if hasCustom {
			// Custom shell script install (e.g. Homebrew on macOS, fnm+node on Windows)
			sendOutput(fmt.Sprintf("$ %s", spec.name+" (custom install script)"))

			var cmd *exec.Cmd
			if runtime.GOOS == platformWindows {
				// On Windows, use PowerShell to run the install script
				cmd = exec.CommandContext(r.Context(), "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", customScript)
			} else {
				cmd = exec.CommandContext(r.Context(), "/bin/bash", "-c", customScript)
			}

			if err := streamCommand(cmd, sendOutput); err != nil {
				sendStatus("error", fmt.Sprintf("Falha ao instalar %s: %s", spec.name, err))
				return
			}
		} else {
			// Validate that the install command's base binary exists (e.g. brew, winget, sudo).
			// Refresh PATH first — the package manager may have been installed moments ago
			// (e.g. brew was just installed via customInstall, now we need it for git).
			refreshPATH()
			if _, lookErr := exec.LookPath(installCmd[0]); lookErr != nil {
				sendStatus("error", fmt.Sprintf("Comando %q não encontrado. Instale-o primeiro.", installCmd[0]))
				return
			}
			// Standard command install (e.g. brew install git, winget install ...)
			cmdStr := strings.Join(installCmd, " ")
			sendOutput(fmt.Sprintf("$ %s", cmdStr))
			cmd := exec.CommandContext(r.Context(), installCmd[0], installCmd[1:]...)
			if err := streamCommand(cmd, sendOutput); err != nil {
				sendStatus("error", fmt.Sprintf("Falha ao instalar %s: %s", spec.name, err))
				return
			}
		}

		// Refresh PATH so LookPath can find freshly installed binaries
		// (brew, winget, apt may install to dirs not in the current process PATH)
		refreshPATH()

		// Verify installation — retry with delay on Windows because winget
		// may need a moment to update the user PATH in the registry.
		dep := checkDependency(*spec)
		if !dep.Installed && runtime.GOOS == platformWindows {
			for retry := 0; retry < 3 && !dep.Installed; retry++ {
				time.Sleep(time.Duration(retry+1) * 500 * time.Millisecond)
				refreshPATH()
				dep = checkDependency(*spec)
			}
		}
		if dep.Installed {
			sendStatus("done", fmt.Sprintf("%s instalado com sucesso (v%s)", spec.name, dep.Version))
		} else {
			sendStatus("error", fmt.Sprintf("%s não foi encontrado após instalação. Talvez seja necessário recarregar o PATH.", spec.name))
		}
	}
}

// streamCommand runs a command and sends each line of output to the callback.
func streamCommand(cmd *exec.Cmd, onLine func(string)) error {
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("stdout pipe: %w", err)
	}
	cmd.Stderr = cmd.Stdout // merge stderr into stdout

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start: %w", err)
	}

	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 0, 64*1024), 256*1024)
	for scanner.Scan() {
		onLine(scanner.Text())
	}
	scanErr := scanner.Err()

	if err := cmd.Wait(); err != nil {
		return fmt.Errorf("exit: %w", err)
	}
	if scanErr != nil {
		return fmt.Errorf("scan: %w", scanErr)
	}
	return nil
}

// isLocalRequest checks if the request originates from localhost.
func isLocalRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	return ip.IsLoopback()
}
