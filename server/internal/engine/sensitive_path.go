package engine

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// sensitivePathPrefixes are the system directories the agent must not touch
// without the user's consent. Every entry is already written the way
// normalizePath writes a path: forward slashes, no "." or ".." segments,
// lower-case. A path matches when it equals a prefix or sits under it.
var sensitivePathPrefixes = []string{
	// Windows
	"c:/windows",
	"c:/program files",
	"c:/program files (x86)",
	"c:/programdata",
	"c:/system volume information",
	"c:/$recycle.bin",
	"c:/recovery",
	// Unix
	"/etc",
	"/usr",
	"/bin",
	"/sbin",
	"/lib",
	"/lib64",
	"/boot",
	"/dev",
	"/proc",
	"/sys",
	"/var/lib",
	"/var/log",
	"/var/spool",
	"/var/db",
	// macOS
	"/system",
	"/library",
	"/applications",
	"/private/etc",
	"/private/var",
}

// windowsVarPattern matches the %NAME% form Windows paths use for environment
// variables, as in %SystemRoot%\System32.
var windowsVarPattern = regexp.MustCompile(`%([A-Za-z_][A-Za-z0-9_]*)%`)

// windowsAbsPattern matches a Windows absolute path, drive letter included.
var windowsAbsPattern = regexp.MustCompile(`^[A-Za-z]:[\\/]`)

// toolPathFields maps a tool to the arguments that carry a filesystem path.
// bash is here for its workdir; its command is scanned separately.
var toolPathFields = map[string][]string{
	"read":  {"filePath"},
	"write": {"filePath"},
	"edit":  {"filePath"},
	"glob":  {"path"},
	"grep":  {"path"},
	"bash":  {"workdir"},
}

// IsSensitivePath reports whether p points at or inside a system directory.
func IsSensitivePath(p string) bool {
	normalized := normalizePath(p)
	if normalized == "" {
		return false
	}
	for _, prefix := range sensitivePathPrefixes {
		if normalized == prefix || strings.HasPrefix(normalized, prefix+"/") {
			return true
		}
	}
	return false
}

// normalizePath writes a path in the single form the prefix list uses, so a
// Windows path is recognised on any system and vice versa.
func normalizePath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	p = expandWindowsVars(p)
	p = strings.ReplaceAll(p, `\`, "/")
	p = path.Clean(p)
	if p == "." || p == "/" {
		return ""
	}
	return strings.ToLower(p)
}

// expandWindowsVars replaces %NAME% with the environment variable's value, so
// %SystemRoot%\System32 is checked as the folder it really points at.
func expandWindowsVars(p string) string {
	if !strings.Contains(p, "%") {
		return p
	}
	return windowsVarPattern.ReplaceAllStringFunc(p, func(match string) string {
		name := match[1 : len(match)-1]
		if value, ok := os.LookupEnv(name); ok && value != "" {
			return value
		}
		return match
	})
}

// isAbsolutePath reports whether p is absolute on any supported system, so a
// Windows path is still resolved when the server runs on Unix.
func isAbsolutePath(p string) bool {
	if p == "" {
		return false
	}
	if strings.HasPrefix(p, "/") || strings.HasPrefix(p, `\\`) {
		return true
	}
	return windowsAbsPattern.MatchString(p)
}

// resolveAgainst turns a relative path into the absolute one it points at,
// using the session directory, so "../../../etc/passwd" is checked as /etc/passwd.
func resolveAgainst(p, directory string) string {
	if p == "" || isAbsolutePath(p) || directory == "" {
		return p
	}
	base := strings.ReplaceAll(directory, `\`, "/")
	return path.Join(base, strings.ReplaceAll(p, `\`, "/"))
}

// escapesDirectory reports whether p, already resolved against directory,
// points outside it. A relative path that climbs out of the session folder is
// treated as sensitive even when it does not land in a known system folder.
func escapesDirectory(p, directory string) bool {
	if p == "" || directory == "" {
		return false
	}
	base := path.Clean(strings.ReplaceAll(directory, `\`, "/"))
	target := path.Clean(strings.ReplaceAll(p, `\`, "/"))
	if base == "/" || base == "." {
		return false
	}
	return target != base && !strings.HasPrefix(target, base+"/")
}

// resolveSymlinks follows symlinks when the path or its parent exists, so a
// link inside the workspace that points at a system folder is still caught.
// It is best effort: a path that does not exist is returned unchanged, and a
// path that is not absolute for this system (a Windows path on Unix) is left
// alone, since the filesystem here cannot resolve it.
func resolveSymlinks(p string) string {
	if p == "" || !filepath.IsAbs(p) {
		return p
	}
	if resolved, err := filepath.EvalSymlinks(p); err == nil {
		return resolved
	}
	if resolved, err := filepath.EvalSymlinks(filepath.Dir(p)); err == nil {
		return filepath.Join(resolved, filepath.Base(p))
	}
	return p
}

// sensitivePathInCall returns the first system path a tool call would touch.
// The returned string is the path as the model wrote it, for the question.
func sensitivePathInCall(toolName, toolInput, directory string) (string, bool) {
	fields, ok := toolPathFields[toolName]
	if !ok {
		return "", false
	}

	var args map[string]any
	if err := json.Unmarshal([]byte(toolInput), &args); err != nil {
		return "", false
	}

	for _, field := range fields {
		raw, ok := args[field].(string)
		if !ok || strings.TrimSpace(raw) == "" {
			continue
		}
		resolved := resolveSymlinks(resolveAgainst(raw, directory))
		if IsSensitivePath(resolved) {
			return raw, true
		}
		// A relative path that climbs out of the session folder can reach
		// anything on the machine, so it is asked about even when it does not
		// land in a known system folder.
		if !isAbsolutePath(raw) && escapesDirectory(resolved, directory) {
			return raw, true
		}
	}

	// A shell command can reach a system folder without a workdir.
	if toolName == "bash" {
		if command, ok := args["command"].(string); ok {
			if hit, found := sensitivePathInCommand(command); found {
				return hit, true
			}
		}
	}

	return "", false
}

// sensitivePathInCommand looks for a system directory named in a shell command,
// so "cd C:\Windows && del *" is caught even with no workdir.
func sensitivePathInCommand(command string) (string, bool) {
	if strings.TrimSpace(command) == "" {
		return "", false
	}
	lowered := strings.ToLower(strings.ReplaceAll(expandWindowsVars(command), `\`, "/"))

	for _, prefix := range sensitivePathPrefixes {
		for offset := 0; offset < len(lowered); {
			index := strings.Index(lowered[offset:], prefix)
			if index < 0 {
				break
			}
			start := offset + index
			end := start + len(prefix)
			// Both ends must sit on a segment boundary, so "/etc" matches
			// "/etc/passwd" but neither "/etcetera" nor "site.com/usr".
			startsSegment := start == 0 || isPathBoundary(lowered[start-1])
			endsSegment := end == len(lowered) || isPathBoundary(lowered[end])
			if startsSegment && endsSegment {
				return prefix, true
			}
			offset = start + 1
		}
	}
	return "", false
}

// isPathBoundary reports whether b ends a path segment, so "/etc" matches
// "/etc/passwd" but not "/etcetera".
func isPathBoundary(b byte) bool {
	switch b {
	case '/', ' ', '\t', '\n', '\r', '"', '\'', ';', '&', '|', '(', ')', '<', '>', ',', '=', '*', '?':
		return true
	}
	return false
}
