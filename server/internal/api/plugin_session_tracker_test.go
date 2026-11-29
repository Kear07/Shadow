package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
)

// mockProfileStore implements ProfileStore for testing.
type mockProfileStore struct {
	profile *session.Profile
	err     error
}

func (m *mockProfileStore) GetProfile() (*session.Profile, error) {
	return m.profile, m.err
}
func (m *mockProfileStore) SaveProfile(p *session.Profile) error { return m.err }
func (m *mockProfileStore) DeleteProfile() error                 { return m.err }
func (m *mockProfileStore) IsSetupComplete() (bool, error) {
	if m.profile != nil {
		return m.profile.SetupComplete, m.err
	}
	return false, m.err
}

// ---------------------------------------------------------------------------
// PluginSessionTracker unit tests
// ---------------------------------------------------------------------------

func TestPluginSessionTracker_GetInitial(t *testing.T) {
	tracker := NewPluginSessionTracker()

	sid, title, busy, workDir := tracker.Get()

	if sid != "" {
		t.Errorf("expected empty sessionID, got %q", sid)
	}
	if title != "" {
		t.Errorf("expected empty title, got %q", title)
	}
	if busy {
		t.Error("expected busy=false initially")
	}
	if workDir != "" {
		t.Errorf("expected empty workDir, got %q", workDir)
	}
}

func TestPluginSessionTracker_UpdateThenGet(t *testing.T) {
	tests := []struct {
		name    string
		sid     string
		title   string
		busy    bool
		workDir string
	}{
		{
			name:    "basic values",
			sid:     "sess-1",
			title:   "My Session",
			busy:    false,
			workDir: "/home/user",
		},
		{
			name:    "busy session",
			sid:     "sess-2",
			title:   "Working",
			busy:    true,
			workDir: "/tmp",
		},
		{
			name:    "empty values",
			sid:     "",
			title:   "",
			busy:    false,
			workDir: "",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tracker := NewPluginSessionTracker()
			tracker.Update(tt.sid, tt.title, tt.busy, tt.workDir)

			sid, title, busy, workDir := tracker.Get()

			if sid != tt.sid {
				t.Errorf("sessionID: got %q, want %q", sid, tt.sid)
			}
			if title != tt.title {
				t.Errorf("title: got %q, want %q", title, tt.title)
			}
			if busy != tt.busy {
				t.Errorf("busy: got %v, want %v", busy, tt.busy)
			}
			if workDir != tt.workDir {
				t.Errorf("workDir: got %q, want %q", workDir, tt.workDir)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// GET /plugins/session-context
// ---------------------------------------------------------------------------

func TestHandlePluginSessionContext(t *testing.T) {
	tests := []struct {
		name         string
		setup        func(tracker *PluginSessionTracker)
		wantBusy     bool
		wantSID      *string
		wantTitle    *string
		wantWorkDir  string
	}{
		{
			name:        "empty tracker returns zero context",
			setup:       func(tracker *PluginSessionTracker) {},
			wantBusy:    false,
			wantSID:     nil,
			wantTitle:   nil,
			wantWorkDir: "",
		},
		{
			name: "tracker with active session",
			setup: func(tracker *PluginSessionTracker) {
				tracker.Update("sess-abc", "Chat Title", true, "/projects/app")
			},
			wantBusy:    true,
			wantSID:     strPtr("sess-abc"),
			wantTitle:   strPtr("Chat Title"),
			wantWorkDir: "/projects/app",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tracker := NewPluginSessionTracker()
			tt.setup(tracker)

			req := httptest.NewRequest(http.MethodGet, "/plugins/session-context", nil)
			rec := httptest.NewRecorder()

			handlePluginSessionContext(tracker).ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status: got %d, want %d", rec.Code, http.StatusOK)
			}

			var got PluginSessionContext
			if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
				t.Fatalf("decode response: %v", err)
			}

			if got.IsBusy != tt.wantBusy {
				t.Errorf("isBusy: got %v, want %v", got.IsBusy, tt.wantBusy)
			}
			if got.WorkingDirectory != tt.wantWorkDir {
				t.Errorf("workingDirectory: got %q, want %q", got.WorkingDirectory, tt.wantWorkDir)
			}
			if !strPtrEqual(got.SessionID, tt.wantSID) {
				t.Errorf("sessionId: got %v, want %v", ptrStr(got.SessionID), ptrStr(tt.wantSID))
			}
			if !strPtrEqual(got.SessionTitle, tt.wantTitle) {
				t.Errorf("sessionTitle: got %v, want %v", ptrStr(got.SessionTitle), ptrStr(tt.wantTitle))
			}
		})
	}
}

// ---------------------------------------------------------------------------
// POST /plugins/session-context  →  GET /plugins/session-context
// ---------------------------------------------------------------------------

func TestHandleUpdatePluginSessionContext(t *testing.T) {
	tests := []struct {
		name        string
		body        string
		wantCode    int
		wantSID     *string
		wantTitle   *string
		wantBusy    bool
		wantWorkDir string
	}{
		{
			name:        "update with all fields",
			body:        `{"sessionId":"s1","sessionTitle":"Title","isBusy":true,"workingDirectory":"/tmp"}`,
			wantCode:    http.StatusNoContent,
			wantSID:     strPtr("s1"),
			wantTitle:   strPtr("Title"),
			wantBusy:    true,
			wantWorkDir: "/tmp",
		},
		{
			name:     "invalid JSON returns 400",
			body:     `{broken`,
			wantCode: http.StatusBadRequest,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tracker := NewPluginSessionTracker()

			// POST update
			postReq := httptest.NewRequest(http.MethodPost, "/plugins/session-context", strings.NewReader(tt.body))
			postReq.Header.Set("Content-Type", contentTypeJSON)
			postRec := httptest.NewRecorder()

			handleUpdatePluginSessionContext(tracker).ServeHTTP(postRec, postReq)

			if postRec.Code != tt.wantCode {
				t.Fatalf("POST status: got %d, want %d", postRec.Code, tt.wantCode)
			}

			if tt.wantCode != http.StatusNoContent {
				return // don't verify GET for error cases
			}

			// GET to verify
			getReq := httptest.NewRequest(http.MethodGet, "/plugins/session-context", nil)
			getRec := httptest.NewRecorder()

			handlePluginSessionContext(tracker).ServeHTTP(getRec, getReq)

			if getRec.Code != http.StatusOK {
				t.Fatalf("GET status: got %d, want %d", getRec.Code, http.StatusOK)
			}

			var got PluginSessionContext
			if err := json.NewDecoder(getRec.Body).Decode(&got); err != nil {
				t.Fatalf("decode GET response: %v", err)
			}

			if !strPtrEqual(got.SessionID, tt.wantSID) {
				t.Errorf("sessionId: got %v, want %v", ptrStr(got.SessionID), ptrStr(tt.wantSID))
			}
			if !strPtrEqual(got.SessionTitle, tt.wantTitle) {
				t.Errorf("sessionTitle: got %v, want %v", ptrStr(got.SessionTitle), ptrStr(tt.wantTitle))
			}
			if got.IsBusy != tt.wantBusy {
				t.Errorf("isBusy: got %v, want %v", got.IsBusy, tt.wantBusy)
			}
			if got.WorkingDirectory != tt.wantWorkDir {
				t.Errorf("workingDirectory: got %q, want %q", got.WorkingDirectory, tt.wantWorkDir)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// GET /plugins/user-info
// ---------------------------------------------------------------------------

func TestHandlePluginUserInfo(t *testing.T) {
	tests := []struct {
		name     string
		store    ProfileStore
		wantName string
		wantMail string
		wantUser string
		wantOS   string
		wantArch string
	}{
		{
			name:  "nil store returns empty info",
			store: nil,
		},
		{
			name: "store with profile returns user info",
			store: &mockProfileStore{
				profile: &session.Profile{
					Name:     "Lucas",
					Email:    "lucas@example.com",
					Username: "lucas",
					OS:       "darwin",
					Arch:     "arm64",
				},
			},
			wantName: "Lucas",
			wantMail: "lucas@example.com",
			wantUser: "lucas",
			wantOS:   "darwin",
			wantArch: "arm64",
		},
		{
			name:  "store with nil profile returns empty info",
			store: &mockProfileStore{profile: nil},
		},
		{
			name:  "store returning error returns empty info",
			store: &mockProfileStore{err: errMock},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/plugins/user-info", nil)
			rec := httptest.NewRecorder()

			handlePluginUserInfo(tt.store).ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status: got %d, want %d", rec.Code, http.StatusOK)
			}

			var got PluginUserInfo
			if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
				t.Fatalf("decode response: %v", err)
			}

			if got.Name != tt.wantName {
				t.Errorf("name: got %q, want %q", got.Name, tt.wantName)
			}
			if got.Email != tt.wantMail {
				t.Errorf("email: got %q, want %q", got.Email, tt.wantMail)
			}
			if got.Username != tt.wantUser {
				t.Errorf("username: got %q, want %q", got.Username, tt.wantUser)
			}
			if got.OS != tt.wantOS {
				t.Errorf("os: got %q, want %q", got.OS, tt.wantOS)
			}
			if got.Arch != tt.wantArch {
				t.Errorf("arch: got %q, want %q", got.Arch, tt.wantArch)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

var errMock = &mockError{}

type mockError struct{}

func (e *mockError) Error() string { return "mock error" }

func strPtr(s string) *string { return &s }

func ptrStr(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}

func strPtrEqual(a, b *string) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}
