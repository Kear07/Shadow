package api

import "sync"

// PluginSessionTracker tracks the active session state for plugin endpoints.
// The frontend updates this via POST /plugins/session-context, and plugins
// read it via GET /plugins/session-context.
type PluginSessionTracker struct {
	mu               sync.RWMutex
	activeSessionID  string
	sessionTitle     string
	isBusy           bool
	workingDirectory string
}

// NewPluginSessionTracker creates a new tracker.
func NewPluginSessionTracker() *PluginSessionTracker {
	return &PluginSessionTracker{}
}

// Update sets the current session state.
func (t *PluginSessionTracker) Update(sessionID, title string, busy bool, workDir string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.activeSessionID = sessionID
	t.sessionTitle = title
	t.isBusy = busy
	t.workingDirectory = workDir
}

// Get returns the current session state.
func (t *PluginSessionTracker) Get() (sessionID, title string, busy bool, workDir string) {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.activeSessionID, t.sessionTitle, t.isBusy, t.workingDirectory
}
