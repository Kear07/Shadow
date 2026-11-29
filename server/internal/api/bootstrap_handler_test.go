package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestHandleGetDependencies(t *testing.T) {
	handler := handleGetDependencies()

	req := httptest.NewRequest(http.MethodGet, "/setup/dependencies", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var resp DependenciesResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}

	// Should have at least 3 cross-platform deps (rg, node, python3)
	// On macOS also includes brew (4 total), on Windows includes winget (4 total)
	// Git is NOT a bootstrap dep — not required for the app to function.
	if len(resp.Dependencies) < 3 {
		t.Errorf("expected at least 3 dependencies, got %d", len(resp.Dependencies))
	}

	if runtime.GOOS == platformDarwin {
		// On macOS, brew should be present
		brewFound := false
		for _, dep := range resp.Dependencies {
			if dep.ID == "brew" {
				brewFound = true
				break
			}
		}
		if !brewFound {
			t.Error("expected brew dependency on macOS")
		}
	}

	if resp.Platform != runtime.GOOS {
		t.Errorf("expected platform %s, got %s", runtime.GOOS, resp.Platform)
	}

	// Verify each dep has required fields populated
	for _, dep := range resp.Dependencies {
		if dep.ID == "" {
			t.Error("dependency has empty ID")
		}
		if dep.Name == "" {
			t.Error("dependency has empty Name")
		}
		if dep.Description == "" {
			t.Error("dependency has empty Description")
		}
	}

	// Ripgrep is optional but a good canary — verify structure if present
	for _, dep := range resp.Dependencies {
		if dep.ID == "rg" {
			if dep.Installed && dep.Version == "" {
				t.Error("rg is installed but version is empty")
			}
		}
	}
}

func TestCheckDependency_Brew(t *testing.T) {
	if runtime.GOOS != platformDarwin {
		t.Skip("brew is macOS only")
	}
	var brewSpec depSpec
	for _, s := range knownDeps {
		if s.id == "brew" {
			brewSpec = s
			break
		}
	}
	dep := checkDependency(brewSpec)

	if dep.ID != "brew" {
		t.Errorf("expected ID 'brew', got %q", dep.ID)
	}
	if dep.Installed {
		if dep.Version == "" {
			t.Error("brew installed but version is empty")
		}
		t.Logf("brew version: %s", dep.Version)
	}
}

func TestPlatformFiltering(t *testing.T) {
	// brew should only be in the list on macOS
	resp := checkAllDependencies()
	hasBrew := false
	for _, d := range resp.Dependencies {
		if d.ID == "brew" {
			hasBrew = true
			break
		}
	}

	if runtime.GOOS == platformDarwin && !hasBrew {
		t.Error("expected brew in dependency list on macOS")
	}
	if runtime.GOOS != platformDarwin && hasBrew {
		t.Error("brew should not be in dependency list on non-macOS")
	}
}

func TestContainsStr(t *testing.T) {
	if !containsStr([]string{platformDarwin, "linux"}, platformDarwin) {
		t.Error("expected true for darwin in [darwin, linux]")
	}
	if containsStr([]string{platformDarwin, "linux"}, platformWindows) {
		t.Error("expected false for windows in [darwin, linux]")
	}
	if containsStr([]string{}, "anything") {
		t.Error("expected false for empty slice")
	}
}

func TestCheckDependency_UnknownBinary(t *testing.T) {
	spec := depSpec{
		id:          "nonexistent",
		name:        "Nonexistent Tool",
		description: "Should not be found",
		required:    false,
		binary:      "this-binary-does-not-exist-anywhere-12345",
		versionArgs: []string{"--version"},
	}

	dep := checkDependency(spec)

	if dep.Installed {
		t.Error("expected nonexistent binary to not be installed")
	}
	if dep.Version != "" {
		t.Error("expected empty version for nonexistent binary")
	}
}

func TestHandleInstallDependency_NonLocalhost(t *testing.T) {
	handler := handleInstallDependency()

	body := `{"id":"rg"}`
	req := httptest.NewRequest(http.MethodPost, "/setup/dependencies/install", strings.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.RemoteAddr = "203.0.113.1:9999" // non-localhost IP
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-localhost request, got %d", rec.Code)
	}

	var errResp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if !strings.Contains(errResp["error"], "localhost") {
		t.Errorf("expected localhost-related error, got %q", errResp["error"])
	}
}

func TestHandleInstallDependency_UnknownID(t *testing.T) {
	handler := handleInstallDependency()

	body := `{"id":"nonexistent-tool"}`
	req := httptest.NewRequest(http.MethodPost, "/setup/dependencies/install", strings.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.RemoteAddr = testLocalhostAddr // simulate localhost
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}

	var errResp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if !strings.Contains(errResp["error"], "unknown dependency") {
		t.Errorf("expected 'unknown dependency' error, got %q", errResp["error"])
	}
}

func TestHandleInstallDependency_InvalidBody(t *testing.T) {
	handler := handleInstallDependency()

	req := httptest.NewRequest(http.MethodPost, "/setup/dependencies/install", strings.NewReader("{invalid"))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.RemoteAddr = testLocalhostAddr // simulate localhost
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
}

func TestCheckAllDependencies_Parallel(t *testing.T) {
	// checkAllDependencies runs in parallel — ensure no races
	resp := checkAllDependencies()

	if len(resp.Dependencies) < 3 {
		t.Errorf("expected at least 3 deps, got %d", len(resp.Dependencies))
	}

	// allMet should be consistent — only required deps count.
	allRequiredMet := true
	for _, d := range resp.Dependencies {
		if d.Required && !d.Installed {
			allRequiredMet = false
			break
		}
	}
	if resp.AllMet != allRequiredMet {
		t.Errorf("allMet=%v but manual check (required only)=%v", resp.AllMet, allRequiredMet)
	}
}

func TestCheckDependency_Winget(t *testing.T) {
	if runtime.GOOS != platformWindows {
		t.Skip("winget is Windows only")
	}
	var wingetSpec depSpec
	found := false
	for _, s := range knownDeps {
		if s.id == testDepWinget {
			wingetSpec = s
			found = true
			break
		}
	}
	if !found {
		t.Fatal("winget spec not found in knownDeps")
	}

	dep := checkDependency(wingetSpec)

	if dep.ID != testDepWinget {
		t.Errorf("expected ID 'winget', got %q", dep.ID)
	}
	if dep.Required != true {
		t.Error("expected winget to be required")
	}
	if dep.Installed {
		if dep.Version == "" {
			t.Error("winget installed but version is empty")
		}
		t.Logf("winget version: %s", dep.Version)
	}
}

func TestPlatformFiltering_Winget(t *testing.T) {
	resp := checkAllDependencies()
	hasWinget := false
	for _, d := range resp.Dependencies {
		if d.ID == testDepWinget {
			hasWinget = true
			break
		}
	}

	if runtime.GOOS == platformWindows && !hasWinget {
		t.Error("expected winget in dependency list on Windows")
	}
	if runtime.GOOS != platformWindows && hasWinget {
		t.Error("winget should not be in dependency list on non-Windows")
	}
}

func TestWingetVersionParser(t *testing.T) {
	// Find winget spec to use its version parser
	var (
		wingetSpec depSpec
		found      bool
	)
	for _, s := range knownDeps {
		if s.id == testDepWinget {
			wingetSpec = s
			found = true
			break
		}
	}
	if !found {
		t.Fatal("winget spec not found in knownDeps")
	}
	if wingetSpec.versionParse == nil {
		t.Fatal("winget spec should have a versionParse function")
	}

	tests := []struct {
		name  string
		input string
		want  string
	}{
		{"standard version", "v1.7.11261", "1.7.11261"},
		{"with newline", "v1.9.25200\n", "1.9.25200"},
		{"with spaces", "  v1.7.11261  ", "1.7.11261"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := wingetSpec.versionParse(tt.input)
			if got != tt.want {
				t.Errorf("winget versionParse(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestKnownDeps_PackageManagersFirst(t *testing.T) {
	// Package managers (brew, winget) must come before deps that depend on them.
	// Verify they are positioned before any dep that uses them in install commands.
	brewIdx := -1
	wingetIdx := -1
	for i, s := range knownDeps {
		switch s.id {
		case "brew":
			brewIdx = i
		case testDepWinget:
			wingetIdx = i
		}
	}

	for i, s := range knownDeps {
		if cmds, ok := s.install[platformDarwin]; ok && len(cmds) > 0 && cmds[0] == "brew" {
			if brewIdx < 0 || i <= brewIdx {
				t.Errorf("dep %q uses brew but brew is at index %d (dep at %d)", s.id, brewIdx, i)
			}
		}
		if cmds, ok := s.install[platformWindows]; ok && len(cmds) > 0 && cmds[0] == testDepWinget {
			if wingetIdx < 0 || i <= wingetIdx {
				t.Errorf("dep %q uses winget but winget is at index %d (dep at %d)", s.id, wingetIdx, i)
			}
		}
	}
}

func TestHandleInstallDependency_BaseBinaryMissing_SSE(t *testing.T) {
	// To test the base binary pre-check we temporarily inject a fake dep whose
	// install command starts with a nonexistent binary. The handler should fail
	// fast with an SSE error event containing "não encontrado".
	fakeDep := depSpec{
		id:          "fake-for-test",
		name:        "Fake Dep",
		description: "Only used by tests",
		required:    false,
		binary:      "echo", // always "installed" so we don't bail on platform check
		versionArgs: []string{"hi"},
		install: map[string][]string{
			runtime.GOOS: {"this-binary-does-not-exist-xyz123", "install", "something"},
		},
	}

	// Append fake dep and remove it after test
	knownDeps = append(knownDeps, fakeDep)
	defer func() { knownDeps = knownDeps[:len(knownDeps)-1] }()

	handler := handleInstallDependency()

	body := `{"id":"fake-for-test"}`
	req := httptest.NewRequest(http.MethodPost, "/setup/dependencies/install", strings.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.RemoteAddr = testLocalhostAddr
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 (SSE stream), got %d: %s", rec.Code, rec.Body.String())
	}

	ct := rec.Header().Get("Content-Type")
	if ct != testSSEContentType {
		t.Errorf("expected Content-Type text/event-stream, got %q", ct)
	}

	// The SSE body should contain an error event about the missing binary
	respBody := rec.Body.String()
	if !strings.Contains(respBody, "não encontrado") {
		t.Errorf("expected SSE error about missing binary, got:\n%s", respBody)
	}
	// The install should not complete successfully; in particular, we should
	// not see a final "status":"done" event in the SSE stream.
	if strings.Contains(respBody, `"status":"done"`) {
		t.Error("expected install to fail due to missing base binary, but got 'done' status")
	}
}

func TestHandleInstallDependency_PlatformNotApplicable(t *testing.T) {
	handler := handleInstallDependency()

	// brew is macOS only, winget is Windows only.
	// On any non-matching platform, requesting install should fail.
	var depID string
	switch runtime.GOOS {
	case platformDarwin:
		depID = testDepWinget // winget not applicable on macOS
	case platformWindows:
		depID = "brew" // brew not applicable on Windows
	default:
		depID = "brew" // brew not applicable on Linux either
	}

	body := fmt.Sprintf(`{"id":"%s"}`, depID)
	req := httptest.NewRequest(http.MethodPost, "/setup/dependencies/install", strings.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.RemoteAddr = testLocalhostAddr
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-applicable platform dep, got %d: %s", rec.Code, rec.Body.String())
	}

	var errResp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if !strings.Contains(errResp["error"], "not applicable") {
		t.Errorf("expected 'not applicable' error, got %q", errResp["error"])
	}
}

func TestRipgrep_IsOptional(t *testing.T) {
	// rg has a native Go fallback in GrepTool, so it must be optional.
	var rgSpec depSpec
	found := false
	for _, s := range knownDeps {
		if s.id == "rg" {
			rgSpec = s
			found = true
			break
		}
	}
	if !found {
		t.Fatal("rg spec not found in knownDeps")
	}
	if rgSpec.required {
		t.Error("rg should be optional (required=false) — GrepTool has a native Go fallback")
	}

	// allMet must be true even without rg, as long as all required deps are present.
	resp := checkAllDependencies()
	for _, d := range resp.Dependencies {
		if d.ID == "rg" && !d.Installed && !resp.AllMet {
			// Only flag this if every OTHER required dep is installed.
			otherRequiredMissing := false
			for _, od := range resp.Dependencies {
				if od.ID != "rg" && od.Required && !od.Installed {
					otherRequiredMissing = true
					break
				}
			}
			if !otherRequiredMissing {
				t.Error("allMet should be true when only optional rg is missing")
			}
		}
	}
}

func TestRefreshPATH_AddsNewDirs(t *testing.T) {
	// Create a temp dir to simulate a new install path
	tmpDir := t.TempDir()
	fakeBin := filepath.Join(tmpDir, "fakebindir")
	if err := os.MkdirAll(fakeBin, 0o755); err != nil {
		t.Fatal(err)
	}

	// Save and restore original PATH
	origPATH := os.Getenv("PATH")
	t.Cleanup(func() { os.Setenv("PATH", origPATH) })

	// Verify fakeBin is NOT in PATH initially
	if strings.Contains(os.Getenv("PATH"), fakeBin) {
		t.Fatal("fakeBin should not be in PATH before test")
	}

	// refreshPATH won't add our tmpDir (it only adds known paths),
	// but we can verify the function doesn't panic and is idempotent.
	refreshPATH()
	pathAfterFirst := os.Getenv("PATH")

	refreshPATH()
	pathAfterSecond := os.Getenv("PATH")

	// Idempotent — calling twice shouldn't duplicate entries
	if pathAfterFirst != pathAfterSecond {
		t.Error("refreshPATH is not idempotent — PATH changed on second call")
	}
}

func TestRefreshPATH_SkipsNonexistentDirs(t *testing.T) {
	origPATH := os.Getenv("PATH")
	t.Cleanup(func() { os.Setenv("PATH", origPATH) })

	// Set a minimal PATH with a dir that exists on this OS
	if runtime.GOOS == "windows" {
		os.Setenv("PATH", os.Getenv("SystemRoot")+`\System32`)
	} else {
		os.Setenv("PATH", "/usr/bin")
	}

	refreshPATH()
	newPATH := os.Getenv("PATH")

	// Any dir added must actually exist on disk
	sep := string(os.PathListSeparator)
	for _, dir := range strings.Split(newPATH, sep) {
		if dir == "" {
			continue
		}
		if _, err := os.Stat(dir); err != nil {
			t.Errorf("refreshPATH added nonexistent dir: %s", dir)
		}
	}
}

func TestRefreshPATH_SkipsDuplicates(t *testing.T) {
	origPATH := os.Getenv("PATH")
	t.Cleanup(func() { os.Setenv("PATH", origPATH) })

	refreshPATH()
	pathLen1 := len(os.Getenv("PATH"))

	refreshPATH()
	pathLen2 := len(os.Getenv("PATH"))

	if pathLen1 != pathLen2 {
		t.Errorf("refreshPATH added duplicate entries: len went from %d to %d", pathLen1, pathLen2)
	}
}

func TestVersionParsers(t *testing.T) {
	tests := []struct {
		name   string
		input  string
		parser func(string) string
		want   string
	}{
		{
			name:   "git version",
			input:  "git version 2.51.0",
			parser: parseSemverSuffix,
			want:   "2.51.0",
		},
		{
			name:   "rg version",
			input:  "ripgrep 14.1.0\n-SIMD -AVX (compiled)\n",
			parser: parseSemverSuffix,
			want:   "14.1.0",
		},
		{
			name:   "python version",
			input:  "Python 3.12.0",
			parser: parseSemverSuffix,
			want:   "3.12.0",
		},
		{
			name:  "node version",
			input: "v22.22.0\n",
			parser: func(s string) string {
				return strings.TrimPrefix(strings.TrimSpace(s), "v")
			},
			want: "22.22.0",
		},
		{
			name:   "version first line",
			input:  "line one\nline two\n",
			parser: versionFirstLine,
			want:   "line one",
		},
		{
			name:   "brew version",
			input:  "Homebrew 4.4.17",
			parser: parseSemverSuffix,
			want:   "4.4.17",
		},
		{
			name: "winget version",
			input: "v1.7.11261",
			parser: func(s string) string {
				return strings.TrimPrefix(strings.TrimSpace(s), "v")
			},
			want: "1.7.11261",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := tt.parser(tt.input)
			if got != tt.want {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
}

func TestNodeJsSpec(t *testing.T) {
	var nodeSpec depSpec
	found := false
	for _, s := range knownDeps {
		if s.id == "node" {
			nodeSpec = s
			found = true
			break
		}
	}
	if !found {
		t.Fatal("node spec not found in knownDeps")
	}

	if !nodeSpec.required {
		t.Error("node should be required")
	}

	// Should have install commands for macOS and Linux
	if _, ok := nodeSpec.install[platformDarwin]; !ok {
		t.Error("node should have darwin install command")
	}
	if _, ok := nodeSpec.install["linux"]; !ok {
		t.Error("node should have linux install command")
	}

	// Windows uses customInstall (fnm), not install
	if _, ok := nodeSpec.install[platformWindows]; ok {
		t.Error("node should NOT have windows install command — uses customInstall")
	}
	if _, ok := nodeSpec.customInstall[platformWindows]; !ok {
		t.Error("node should have windows customInstall (fnm script)")
	}

	// Version parser should strip "v" prefix
	if nodeSpec.versionParse == nil {
		t.Fatal("node should have a versionParse function")
	}
	if got := nodeSpec.versionParse("v22.12.0\n"); got != "22.12.0" {
		t.Errorf("node versionParse(\"v22.12.0\\n\") = %q, want \"22.12.0\"", got)
	}
}

func TestWindowsFnmInstallScript(t *testing.T) {
	// The PowerShell script should contain all key steps
	script := windowsFnmInstallScript

	expectedFragments := []string{
		"winget install Schniz.fnm",
		"--scope user",
		"--source winget",
		"fnm install --lts",
		"fnm env",
		"node --version",
		"npm --version",
		"$PROFILE",
	}

	for _, frag := range expectedFragments {
		if !strings.Contains(script, frag) {
			t.Errorf("fnm install script missing expected fragment: %q", frag)
		}
	}
}

func TestWingetInstallCommands_HaveSourceFlag(t *testing.T) {
	// Todo comando winget install (no mapa install) deve incluir --source winget
	// para evitar resolução via msstore, que pode exigir privilégios de admin.
	for _, s := range knownDeps {
		cmds, ok := s.install[platformWindows]
		if !ok || len(cmds) == 0 || cmds[0] != testDepWinget {
			continue
		}
		hasSource := false
		for i, arg := range cmds {
			if arg == "--source" && i+1 < len(cmds) && cmds[i+1] == testDepWinget {
				hasSource = true
				break
			}
		}
		if !hasSource {
			t.Errorf("dep %q: winget install command missing --source winget: %v", s.id, cmds)
		}
	}
}

func TestCheckDependency_Node(t *testing.T) {
	var nodeSpec depSpec
	for _, s := range knownDeps {
		if s.id == "node" {
			nodeSpec = s
			break
		}
	}

	dep := checkDependency(nodeSpec)
	if dep.ID != "node" {
		t.Errorf("expected ID 'node', got %q", dep.ID)
	}
	if dep.Installed {
		if dep.Version == "" {
			t.Error("node installed but version is empty")
		}
		t.Logf("node version: %s", dep.Version)
	}
}

func TestReadWindowsUserPATH_NonWindows(t *testing.T) {
	if runtime.GOOS == platformWindows {
		t.Skip("this test is for non-Windows only")
	}
	// On non-Windows, readWindowsUserPATH should return empty string
	if got := readWindowsUserPATH(); got != "" {
		t.Errorf("expected empty string on non-Windows, got %q", got)
	}
}

func TestTryFnmNode_NonWindows(t *testing.T) {
	if runtime.GOOS == platformWindows {
		t.Skip("this test is for non-Windows only")
	}
	// On non-Windows, tryFnmNode should return empty string
	if got := tryFnmNode(); got != "" {
		t.Errorf("expected empty string on non-Windows, got %q", got)
	}
}

func TestTryFnmNode_NoFnmDir(t *testing.T) {
	if runtime.GOOS != platformWindows {
		t.Skip("fnm node detection is Windows only")
	}
	// Save and restore APPDATA
	origAppData := os.Getenv("APPDATA")
	t.Cleanup(func() { os.Setenv("APPDATA", origAppData) })

	// Point APPDATA to an empty temp dir — no fnm installed
	os.Setenv("APPDATA", t.TempDir())
	if got := tryFnmNode(); got != "" {
		t.Errorf("expected empty string when fnm is not installed, got %q", got)
	}
}
