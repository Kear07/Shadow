package mcp

import (
	"context"
	"sync"
	"testing"

	"github.com/kear07/ghost-server/internal/config"
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// sliceSameBackingArray returns true when two non-empty slices share the same
// backing array (i.e. they point to the same underlying data).
func sliceSameBackingArray(a, b []MCPToolRef) bool {
	if len(a) == 0 || len(b) == 0 {
		return false
	}
	return &a[0] == &b[0]
}

// ---------------------------------------------------------------------------
// Tests: AllTools cache behavior
// ---------------------------------------------------------------------------

func TestAllToolsCache_ReturnsCachedSliceOnSecondCall(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"srv": {Command: config.StringOrArray{"echo"}},
	}
	mgr := newTestMgr(t, cfgs)

	mock := &mockClient{
		name:  "srv",
		tools: []MCPTool{{Name: "tool_a"}, {Name: "tool_b"}},
	}
	injectShared(mgr, "srv", mock)

	first := mgr.AllTools()
	second := mgr.AllTools()

	if len(first) != 2 {
		t.Fatalf("expected 2 tools, got %d", len(first))
	}
	if !sliceSameBackingArray(first, second) {
		t.Error("second AllTools() call should return the exact same cached slice (same backing array)")
	}
}

func TestAllToolsCache_InvalidatedAfterConnect(t *testing.T) {
	// Start with one server already connected via mock injection.
	cfgs := map[string]config.MCPConfig{
		"existing": {Command: config.StringOrArray{"echo"}},
	}
	mgr := newTestMgr(t, cfgs)

	mock := &mockClient{
		name:  "existing",
		tools: []MCPTool{{Name: "tool_a"}},
	}
	injectShared(mgr, "existing", mock)

	// Populate cache.
	before := mgr.AllTools()
	if len(before) != 1 {
		t.Fatalf("expected 1 tool before connect, got %d", len(before))
	}

	// Simulate Connect() completing for a new server: inject a new client and
	// manually invalidate the cache the same way Connect() does.
	newMock := &mockClient{
		name:  "new-srv",
		tools: []MCPTool{{Name: "tool_b"}, {Name: "tool_c"}},
	}
	mgr.mu.Lock()
	mgr.configs["new-srv"] = config.MCPConfig{Command: config.StringOrArray{"node"}}
	mgr.clients["new-srv"] = newMock
	mgr.status["new-srv"] = &ServerStatus{Key: "new-srv", Status: StatusConnected, Tools: 2}
	mgr.invalidateToolCache()
	mgr.mu.Unlock()

	after := mgr.AllTools()
	if len(after) != 3 {
		t.Fatalf("expected 3 tools after connect, got %d", len(after))
	}
	if sliceSameBackingArray(before, after) {
		t.Error("AllTools() after cache invalidation should return a new slice")
	}
}

func TestAllToolsCache_InvalidatedAfterDisconnect(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"srv-a": {Command: config.StringOrArray{"echo"}},
		"srv-b": {Command: config.StringOrArray{"node"}},
	}
	mgr := newTestMgr(t, cfgs)

	mockA := &mockClient{name: "srv-a", tools: []MCPTool{{Name: "ta"}}}
	mockB := &mockClient{name: "srv-b", tools: []MCPTool{{Name: "tb"}}}
	injectShared(mgr, "srv-a", mockA)
	injectShared(mgr, "srv-b", mockB)

	before := mgr.AllTools()
	if len(before) != 2 {
		t.Fatalf("expected 2 tools before disconnect, got %d", len(before))
	}

	if err := mgr.Disconnect("srv-b"); err != nil {
		t.Fatalf("Disconnect error: %v", err)
	}

	after := mgr.AllTools()
	if len(after) != 1 {
		t.Fatalf("expected 1 tool after disconnect, got %d", len(after))
	}
	if after[0].Tool.Name != "ta" {
		t.Errorf("remaining tool = %q, want %q", after[0].Tool.Name, "ta")
	}
}

func TestAllToolsCache_InvalidatedAfterReconcile(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"srv": {Command: config.StringOrArray{"echo"}},
	}
	mgr := newTestMgr(t, cfgs)

	mock := &mockClient{name: "srv", tools: []MCPTool{{Name: "old_tool"}}}
	injectShared(mgr, "srv", mock)

	before := mgr.AllTools()
	if len(before) != 1 {
		t.Fatalf("expected 1 tool before reconcile, got %d", len(before))
	}

	// Reconcile with empty config removes the server.
	mgr.Reconcile(context.Background(), map[string]config.MCPConfig{})

	after := mgr.AllTools()
	if len(after) != 0 {
		t.Errorf("expected 0 tools after reconcile removed server, got %d", len(after))
	}
}

func TestAllToolsCache_InvalidatedAfterCloseAll(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"srv": {Command: config.StringOrArray{"echo"}},
	}
	mgr := NewManager(cfgs, t.TempDir())
	// Don't use newTestMgr here because it registers CloseAll as cleanup and
	// we want to call CloseAll explicitly mid-test.

	mock := &mockClient{name: "srv", tools: []MCPTool{{Name: "tool_x"}}}
	injectShared(mgr, "srv", mock)

	before := mgr.AllTools()
	if len(before) != 1 {
		t.Fatalf("expected 1 tool before CloseAll, got %d", len(before))
	}

	mgr.CloseAll()

	after := mgr.AllTools()
	if len(after) != 0 {
		t.Errorf("expected 0 tools after CloseAll, got %d", len(after))
	}
}

func TestAllToolsCache_ConcurrentAccessNoRace(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"srv": {Command: config.StringOrArray{"echo"}},
	}
	mgr := newTestMgr(t, cfgs)

	mock := &mockClient{
		name:  "srv",
		tools: []MCPTool{{Name: "concurrent_tool"}},
	}
	injectShared(mgr, "srv", mock)

	const goroutines = 50
	var wg sync.WaitGroup
	wg.Add(goroutines)

	// Half the goroutines read AllTools, the other half invalidate by
	// toggling a fake connect/disconnect cycle.
	for i := 0; i < goroutines; i++ {
		if i%2 == 0 {
			go func() {
				defer wg.Done()
				tools := mgr.AllTools()
				// Just access the result to trigger any race.
				_ = len(tools)
			}()
		} else {
			go func() {
				defer wg.Done()
				mgr.mu.Lock()
				mgr.invalidateToolCache()
				mgr.mu.Unlock()
			}()
		}
	}

	wg.Wait()

	// Final sanity check — AllTools should still return a valid result.
	tools := mgr.AllTools()
	if len(tools) != 1 {
		t.Errorf("expected 1 tool after concurrent access, got %d", len(tools))
	}
}
