package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

const (
	serverPort = "4080"
	webPort    = "3001"
)

// ANSI color helpers
const (
	reset   = "\033[0m"
	dim     = "\033[2m"
	bold    = "\033[1m"
	cyan    = "\033[36m"
	green   = "\033[32m"
	yellow  = "\033[33m"
	red     = "\033[31m"
	magenta = "\033[35m"
	white   = "\033[97m"
)

func banner() {
	fmt.Println()
	fmt.Println(dim + "  +----------------------------------------------------------+" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ███████╗██╗  ██╗ █████╗ ██████╗  ██████╗ ██╗    ██╗    " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ██╔════╝██║  ██║██╔══██╗██╔══██╗██╔═══██╗██║    ██║    " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ███████╗███████║███████║██║  ██║██║   ██║██║ █╗ ██║    " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ╚════██║██╔══██║██╔══██║██║  ██║██║   ██║██║███╗██║    " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ███████║██║  ██║██║  ██║██████╔╝╚██████╔╝╚███╔███╔╝    " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + bold + red + "   ╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚═════╝  ╚═════╝  ╚══╝╚══╝     " + reset + dim + "|" + reset)
	fmt.Println(dim + "  |" + reset + dim +        "                                                 v2.1.0   " + reset + dim + "|" + reset)
	fmt.Println(dim + "  +----------------------------------------------------------+" + reset)
	fmt.Println()
}

func step(n, total int, msg string) {
	fmt.Printf("  [%d/%d] %s\n", n, total, msg)
}

func stepOK(n, total int, msg string) {
	fmt.Printf("  [%d/%d] %s %s\n", n, total, msg, green+"OK"+reset)
}

func stepFail(n, total int, msg string) {
	fmt.Printf("  [%d/%d] %s %s\n", n, total, msg, red+"FAIL"+reset)
}

func main() {
	enableWindowsANSI()

	root := findProjectRoot()
	if root == "" {
		fatal("Could not find Shadow project root (looked for server/ and web/ dirs)")
	}

	logDir := filepath.Join(root, ".shadow-logs")
	os.MkdirAll(logDir, 0755)

	banner()

	totalSteps := 6

	// --- Step 1: Kill stale processes ---
	step(1, totalSteps, "Clearing stale processes...")
	killPort(serverPort)
	killPort(webPort)
	stepOK(1, totalSteps, "Ports clear")

	// --- Step 2: Build ghost-server (compile once, run fast) ---
	step(2, totalSteps, "Building ghost-server...")
	serverBin := filepath.Join(root, "server", "ghost-server")
	if runtime.GOOS == "windows" {
		serverBin += ".exe"
	}
	buildCmd := exec.Command("go", "build", "-o", serverBin, "./cmd/ghost-server/")
	buildCmd.Dir = filepath.Join(root, "server")
	buildLog := openLog(logDir, "build.log")
	buildCmd.Stdout = buildLog
	buildCmd.Stderr = buildLog
	if err := buildCmd.Run(); err != nil {
		buildLog.Close()
		stepFail(2, totalSteps, "Build failed")
		fatal("Failed to build ghost-server -- check " + filepath.Join(logDir, "build.log"))
	}
	buildLog.Close()
	stepOK(2, totalSteps, "ghost-server built")

	// --- Step 3: Start ghost-server (pre-built binary, instant start) ---
	step(3, totalSteps, "Starting ghost-server on :"+serverPort+"...")
	// Auth bootstrap: the launcher is the only one that knows this value.
	// The Go server requires it (GHOST_AUTH_TOKEN) and the frontend
	// exchanges it for a short-lived rotating token.
	bootstrap, bootErr := newBootstrapToken()
	if bootErr != nil {
		stepFail(3, totalSteps, "could not generate auth token")
		fatal("Failed to generate auth token: " + bootErr.Error())
	}
	serverLog := openLog(logDir, "server.log")
	defer serverLog.Close()
	serverCmd := exec.Command(serverBin, "--port", serverPort)
	serverCmd.Dir = filepath.Join(root, "server")
	serverCmd.Env = append(os.Environ(), "GHOST_AUTH_TOKEN="+bootstrap)
	serverCmd.Stdout = serverLog
	serverCmd.Stderr = serverLog
	if err := serverCmd.Start(); err != nil {
		stepFail(3, totalSteps, "ghost-server failed")
		fatal("Failed to start ghost-server: " + err.Error())
	}

	// Wait for backend to actually be ready before proceeding. /healthz is the
	// one route the token middleware leaves open, so it answers 200 even with
	// auth on; a 401 still means the process is up and enforcing the token.
	if !waitForReady("http://localhost:"+serverPort+"/healthz", 30*time.Second) {
		stepFail(3, totalSteps, "ghost-server didn't respond in 30s")
		fmt.Printf("  %sCheck logs: %s%s\n", yellow, filepath.Join(logDir, "server.log"), reset)
		// Continue anyway — frontend might still work with retries
	} else {
		stepOK(3, totalSteps, "ghost-server ready")
	}

	// --- Step 4: Install npm deps if needed ---
	webDir := filepath.Join(root, "web")
	if _, err := os.Stat(filepath.Join(webDir, "node_modules")); os.IsNotExist(err) {
		step(4, totalSteps, "Installing npm deps (first run)...")
		install := exec.Command("npm", "install", "--legacy-peer-deps")
		install.Dir = webDir
		installLog := openLog(logDir, "install.log")
		install.Stdout = installLog
		install.Stderr = installLog
		if err := install.Run(); err != nil {
			installLog.Close()
			stepFail(4, totalSteps, "npm install failed")
			fatal("npm install failed -- check " + filepath.Join(logDir, "install.log"))
		}
		installLog.Close()
		stepOK(4, totalSteps, "Dependencies installed")
	} else {
		stepOK(4, totalSteps, "Dependencies cached")
	}

	// --- Step 5: Start Next.js ---
	step(5, totalSteps, "Starting Next.js on :"+webPort+"...")
	webLog := openLog(logDir, "web.log")
	defer webLog.Close()
	webCmd := exec.Command("npm", "run", "dev")
	webCmd.Dir = webDir
	// Same bootstrap: the Next.js route /api/auth/bootstrap hands it to the
	// browser, which exchanges it for a rotating token.
	webCmd.Env = append(os.Environ(), "GHOST_AUTH_TOKEN="+bootstrap)
	webCmd.Stdout = webLog
	webCmd.Stderr = webLog
	if err := webCmd.Start(); err != nil {
		stepFail(5, totalSteps, "Next.js failed")
		fatal("Failed to start Next.js: " + err.Error())
	}
	stepOK(5, totalSteps, "Next.js started")

	// --- Step 6: Wait for frontend ---
	step(6, totalSteps, "Waiting for frontend to be ready...")
	if waitForReady("http://localhost:"+webPort, 120*time.Second) {
		stepOK(6, totalSteps, "Frontend ready")
		openBrowser("http://localhost:" + webPort)
	} else {
		stepFail(6, totalSteps, "Frontend didn't respond in 120s")
		fmt.Printf("  %sCheck logs at: %s%s\n", yellow, logDir, reset)
	}

	// --- Final status ---
	fmt.Println()
	fmt.Println("  +----------------------------------------------+")
	fmt.Println("  |  " + green + "Shadow is running" + reset + "                           |")
	fmt.Println("  |                                              |")
	fmt.Printf("  |  Frontend  -> http://localhost:%-14s|\n", webPort)
	fmt.Printf("  |  Backend   -> http://localhost:%-14s|\n", serverPort)
	fmt.Println("  |                                              |")
	fmt.Println("  |  Press Ctrl+C to stop                        |")
	fmt.Println("  +----------------------------------------------+")
	fmt.Println()

	// Wait for Ctrl+C
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig

	fmt.Println()
	fmt.Println("  Shutting down...")
	if serverCmd.Process != nil {
		if runtime.GOOS == "windows" {
			// Kill entire process tree on Windows
			exec.Command("taskkill", "/PID", fmt.Sprintf("%d", serverCmd.Process.Pid), "/T", "/F").Run()
		} else {
			serverCmd.Process.Kill()
		}
	}
	if webCmd.Process != nil {
		if runtime.GOOS == "windows" {
			exec.Command("taskkill", "/PID", fmt.Sprintf("%d", webCmd.Process.Pid), "/T", "/F").Run()
		} else {
			webCmd.Process.Kill()
		}
	}
	killPort(serverPort)
	killPort(webPort)
	fmt.Println("  Shadow stopped.")
	fmt.Println()
}

func findProjectRoot() string {
	exe, _ := os.Executable()
	candidates := []string{
		filepath.Dir(exe),
		filepath.Join(filepath.Dir(exe), ".."),
	}
	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates, cwd, filepath.Join(cwd, ".."))
	}
	for _, dir := range candidates {
		abs, _ := filepath.Abs(dir)
		if isProjectRoot(abs) {
			return abs
		}
	}
	return ""
}

func isProjectRoot(dir string) bool {
	_, errServer := os.Stat(filepath.Join(dir, "server"))
	_, errWeb := os.Stat(filepath.Join(dir, "web"))
	return errServer == nil && errWeb == nil
}

func killPort(port string) {
	if runtime.GOOS == "windows" {
		out, _ := exec.Command("cmd", "/c", fmt.Sprintf(`netstat -ano | findstr ":%s " | findstr LISTENING`, port)).Output()
		if len(out) > 0 {
			lines := splitLines(string(out))
			for _, line := range lines {
				fields := splitFields(line)
				if len(fields) > 0 {
					pid := fields[len(fields)-1]
					exec.Command("taskkill", "/PID", pid, "/F").Run()
				}
			}
		}
	} else {
		out, _ := exec.Command("lsof", "-ti:"+port).Output()
		if len(out) > 0 {
			exec.Command("kill", "-9", string(out[:len(out)-1])).Run()
		}
	}
}

// waitForReady polls url until the server answers. A 2xx means ready. A 401
// also counts: the process is up and the token middleware is enforcing auth,
// which is what the launcher needs before opening the browser. Any other
// status, or a connection error, keeps waiting.
func waitForReady(url string, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	client := &http.Client{Timeout: 2 * time.Second}
	for time.Now().Before(deadline) {
		resp, err := client.Get(url)
		if err == nil {
			code := resp.StatusCode
			resp.Body.Close()
			if (code >= 200 && code < 300) || code == http.StatusUnauthorized {
				return true
			}
		}
		time.Sleep(time.Second)
	}
	return false
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("cmd", "/c", "start", "", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	cmd.Start()
}

func openLog(dir, name string) *os.File {
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		fatal("Cannot create log file: " + err.Error())
	}
	return f
}

func fatal(msg string) {
	fmt.Fprintf(os.Stderr, "\n  ERROR: %s\n\n", msg)
	os.Exit(1)
}

func splitLines(s string) []string {
	var lines []string
	start := 0
	for i := 0; i < len(s); i++ {
		if s[i] == '\n' {
			line := s[start:i]
			if len(line) > 0 && line[len(line)-1] == '\r' {
				line = line[:len(line)-1]
			}
			if line != "" {
				lines = append(lines, line)
			}
			start = i + 1
		}
	}
	if start < len(s) {
		lines = append(lines, s[start:])
	}
	return lines
}

func splitFields(s string) []string {
	var fields []string
	inField := false
	start := 0
	for i := 0; i < len(s); i++ {
		if s[i] == ' ' || s[i] == '\t' {
			if inField {
				fields = append(fields, s[start:i])
				inField = false
			}
		} else {
			if !inField {
				start = i
				inField = true
			}
		}
	}
	if inField {
		fields = append(fields, s[start:])
	}
	return fields
}

// newBootstrapToken returns 32 random bytes as hex: the single-use bootstrap
// the ghost-server accepts in GHOST_AUTH_TOKEN.
func newBootstrapToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}
