package tool

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// ---------------------------------------------------------------------------
// Registry tests
// ---------------------------------------------------------------------------

func TestRegistryRegisterAndGet(t *testing.T) {
	reg := NewRegistry(t.TempDir())

	reg.Register(&dummyTool{name: "foo"})
	reg.Register(&dummyTool{name: "bar"})

	if _, ok := reg.Get("foo"); !ok {
		t.Error("expected to find tool 'foo'")
	}
	if _, ok := reg.Get("baz"); ok {
		t.Error("should not find tool 'baz'")
	}
}

func TestRegistryAll(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&dummyTool{name: "a"})
	reg.Register(&dummyTool{name: "b"})
	reg.Register(&dummyTool{name: "c"})

	all := reg.All()
	if len(all) != 3 {
		t.Errorf("len(All) = %d, want 3", len(all))
	}
}

func TestRegistryOpenAITools(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&dummyTool{name: "test", desc: "A test tool"})

	tools := reg.OpenAITools()
	if len(tools) != 1 {
		t.Fatalf("len(OpenAITools) = %d, want 1", len(tools))
	}

	tool := tools[0]
	if tool["type"] != "function" {
		t.Errorf("type = %v, want 'function'", tool["type"])
	}

	fn, ok := tool["function"].(map[string]any)
	if !ok {
		t.Fatal("expected function map")
	}
	if fn["name"] != "test" {
		t.Errorf("name = %v, want 'test'", fn["name"])
	}
}

func TestRegistryExecute(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&dummyTool{name: "echo", output: "hello world"})

	result, err := reg.Execute(context.Background(), "echo", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Output != "hello world" {
		t.Errorf("output = %q, want %q", result.Output, "hello world")
	}
}

func TestRegistryExecuteNotFound(t *testing.T) {
	reg := NewRegistry(t.TempDir())

	_, err := reg.Execute(context.Background(), "missing", json.RawMessage(`{}`))
	if err == nil {
		t.Error("expected error for missing tool")
	}
}

func TestRegistryExecuteParallel(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&dummyTool{name: "a", output: "out-a"})
	reg.Register(&dummyTool{name: "b", output: "out-b"})

	calls := []ToolCall{
		{ID: "c1", Name: "a", Params: json.RawMessage(`{}`)},
		{ID: "c2", Name: "b", Params: json.RawMessage(`{}`)},
	}

	results := reg.ExecuteParallel(context.Background(), calls)
	if len(results) != 2 {
		t.Fatalf("len(results) = %d, want 2", len(results))
	}

	// Results should be in order (same index as calls)
	if results[0].CallID != "c1" || results[0].Result.Output != "out-a" {
		t.Errorf("result[0] = %+v", results[0])
	}
	if results[1].CallID != "c2" || results[1].Result.Output != "out-b" {
		t.Errorf("result[1] = %+v", results[1])
	}
}

func TestExecuteParallelInjectsToolCallID(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&contextCaptureTool{name: "capture"})

	calls := []ToolCall{
		{ID: "call-abc", Name: "capture", Params: json.RawMessage(`{}`)},
		{ID: "call-xyz", Name: "capture", Params: json.RawMessage(`{}`)},
	}

	results := reg.ExecuteParallel(context.Background(), calls)
	if len(results) != 2 {
		t.Fatalf("len(results) = %d, want 2", len(results))
	}

	// Each call should receive its own tool call ID via context
	if results[0].Result.Output != "call-abc" {
		t.Errorf("result[0] toolCallID = %q, want %q", results[0].Result.Output, "call-abc")
	}
	if results[1].Result.Output != "call-xyz" {
		t.Errorf("result[1] toolCallID = %q, want %q", results[1].Result.Output, "call-xyz")
	}
}

func TestRegistryExecuteParallelMissing(t *testing.T) {
	reg := NewRegistry(t.TempDir())

	calls := []ToolCall{
		{ID: "c1", Name: "missing", Params: json.RawMessage(`{}`)},
	}

	results := reg.ExecuteParallel(context.Background(), calls)
	if results[0].Result.Error == "" {
		t.Error("expected error for missing tool")
	}
}

func TestRegistryRequiredParams(t *testing.T) {
	reg := NewRegistry(t.TempDir())

	// Tool with required params
	reg.Register(&dummyToolWithRequired{name: "read", required: []string{"filePath"}})

	// Tool without required params (dummyTool has no "required" in schema)
	reg.Register(&dummyTool{name: "echo"})

	t.Run("tool with required params", func(t *testing.T) {
		got := reg.RequiredParams("read")
		if len(got) != 1 || got[0] != "filePath" {
			t.Errorf("RequiredParams(read) = %v, want [filePath]", got)
		}
	})

	t.Run("tool without required params", func(t *testing.T) {
		got := reg.RequiredParams("echo")
		if len(got) != 0 {
			t.Errorf("RequiredParams(echo) = %v, want nil or empty", got)
		}
	})

	t.Run("tool not found", func(t *testing.T) {
		got := reg.RequiredParams("nonexistent")
		if got != nil {
			t.Errorf("RequiredParams(nonexistent) = %v, want nil", got)
		}
	})
}

func TestRegistrySchemaHint(t *testing.T) {
	reg := NewRegistry(t.TempDir())

	reg.Register(&dummyToolRichSchema{})

	t.Run("returns schema and example for known tool", func(t *testing.T) {
		schema, example := reg.SchemaHint("bash")
		if schema == "" {
			t.Fatal("expected non-empty schema")
		}
		if example == "" {
			t.Fatal("expected non-empty example")
		}
		// Schema should mention required param "command" with exact marker
		if !strings.Contains(schema, `"command"`) {
			t.Errorf("schema should contain 'command', got: %s", schema)
		}
		if !strings.Contains(schema, ", required)") {
			t.Errorf("schema should contain ', required)' marker, got: %s", schema)
		}
		// Example should be valid JSON containing exactly the required keys
		var exampleMap map[string]any
		if err := json.Unmarshal([]byte(example), &exampleMap); err != nil {
			t.Fatalf("example should be valid JSON, got: %s (err: %v)", example, err)
		}
		if _, ok := exampleMap["command"]; !ok {
			t.Errorf("example JSON should contain key 'command', got: %v", exampleMap)
		}
		// Example should NOT include optional param
		if _, ok := exampleMap["timeout"]; ok {
			t.Errorf("example JSON should not contain optional 'timeout', got: %v", exampleMap)
		}
	})

	t.Run("returns empty for unknown tool", func(t *testing.T) {
		schema, example := reg.SchemaHint("nonexistent")
		if schema != "" || example != "" {
			t.Errorf("expected empty schema/example for unknown tool, got: %q / %q", schema, example)
		}
	})

	t.Run("returns empty when required fields not in properties", func(t *testing.T) {
		reg2 := NewRegistry(t.TempDir())
		reg2.Register(&dummyToolBrokenSchema{})
		schema, example := reg2.SchemaHint("broken")
		if schema != "" || example != "" {
			t.Errorf("expected empty schema/example for broken schema, got: %q / %q", schema, example)
		}
	})
}

// ---------------------------------------------------------------------------
// Context key tests
// ---------------------------------------------------------------------------

func TestContextKeys(t *testing.T) {
	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, WorkDirKey, "/work")
	ctx = context.WithValue(ctx, DirectoryKey, "/dir")
	ctx = context.WithValue(ctx, ModelIDKey, "model1")
	ctx = context.WithValue(ctx, ProviderIDKey, "prov1")
	ctx = context.WithValue(ctx, AgentIDKey, "agent1")
	ctx = context.WithValue(ctx, ToolCallIDKey, "call1")

	if got := SessionIDFromContext(ctx); got != "s1" {
		t.Errorf("SessionIDFromContext = %q, want %q", got, "s1")
	}
	if got := WorkDirFromContext(ctx); got != "/work" {
		t.Errorf("WorkDirFromContext = %q, want %q", got, "/work")
	}
	if got := DirectoryFromContext(ctx); got != "/dir" {
		t.Errorf("DirectoryFromContext = %q, want %q", got, "/dir")
	}
	if got := ModelIDFromContext(ctx); got != "model1" {
		t.Errorf("ModelIDFromContext = %q, want %q", got, "model1")
	}
	if got := ProviderIDFromContext(ctx); got != "prov1" {
		t.Errorf("ProviderIDFromContext = %q, want %q", got, "prov1")
	}
	if got := AgentIDFromContext(ctx); got != "agent1" {
		t.Errorf("AgentIDFromContext = %q, want %q", got, "agent1")
	}
	if got := ToolCallIDFromContext(ctx); got != "call1" {
		t.Errorf("ToolCallIDFromContext = %q, want %q", got, "call1")
	}
}

func TestContextKeysEmpty(t *testing.T) {
	ctx := context.Background()
	if got := SessionIDFromContext(ctx); got != "" {
		t.Errorf("expected empty, got %q", got)
	}
	if got := AgentIDFromContext(ctx); got != "" {
		t.Errorf("expected empty AgentID, got %q", got)
	}
	if got := ToolCallIDFromContext(ctx); got != "" {
		t.Errorf("expected empty ToolCallID, got %q", got)
	}
}

// ---------------------------------------------------------------------------
// Read tool test (end-to-end with real file)
// ---------------------------------------------------------------------------

func TestReadToolExecute(t *testing.T) {
	dir := t.TempDir()
	testFile := filepath.Join(dir, "test.txt")
	os.WriteFile(testFile, []byte("line1\nline2\nline3\n"), 0644)

	readTool := &ReadTool{}
	reg := NewRegistry(dir)
	reg.Register(readTool)

	params, _ := json.Marshal(map[string]any{"filePath": testFile})
	result, err := reg.Execute(context.Background(), "read", params)
	if err != nil {
		t.Fatalf("Execute read: %v", err)
	}
	if result.Output == "" {
		t.Error("expected non-empty read output")
	}
	if result.Error != "" {
		t.Errorf("unexpected error: %s", result.Error)
	}
}

func TestReadToolFileNotFound(t *testing.T) {
	readTool := &ReadTool{}
	ctx := context.WithValue(context.Background(), WorkDirKey, t.TempDir())
	params, _ := json.Marshal(map[string]any{"filePath": "/nonexistent/file.txt"})

	result, err := readTool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for nonexistent file")
	}
}

// ---------------------------------------------------------------------------
// Glob tool test
// ---------------------------------------------------------------------------

func TestGlobToolExecute(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "file.go"), []byte("package main"), 0644)
	os.WriteFile(filepath.Join(dir, "file.txt"), []byte("text"), 0644)

	globTool := &GlobTool{}
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{"pattern": "*.go"})

	result, err := globTool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Output == "" {
		t.Error("expected non-empty glob output")
	}
}

// ---------------------------------------------------------------------------
// Write tool test
// ---------------------------------------------------------------------------

func TestWriteToolExecute(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "output.txt")

	writeTool := &WriteTool{}
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{"filePath": target, "content": "hello world"})

	result, err := writeTool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Errorf("unexpected error: %s", result.Error)
	}

	data, _ := os.ReadFile(target)
	if string(data) != "hello world" {
		t.Errorf("file content = %q, want %q", string(data), "hello world")
	}
}

// ---------------------------------------------------------------------------
// dummyTool for registry tests
// ---------------------------------------------------------------------------

type dummyTool struct {
	name   string
	desc   string
	output string
}

func (d *dummyTool) Name() string        { return d.name }
func (d *dummyTool) Description() string { return d.desc }
func (d *dummyTool) Parameters() json.RawMessage {
	return json.RawMessage(`{"type":"object","properties":{}}`)
}
func (d *dummyTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return &Result{Output: d.output}, nil
}

// dummyToolWithRequired is a test tool that includes "required" in its JSON Schema.
type dummyToolWithRequired struct {
	name     string
	required []string
}

func (d *dummyToolWithRequired) Name() string        { return d.name }
func (d *dummyToolWithRequired) Description() string { return "tool with required params" }
func (d *dummyToolWithRequired) Parameters() json.RawMessage {
	schema := map[string]any{
		"type":       "object",
		"properties": map[string]any{},
		"required":   d.required,
	}
	b, _ := json.Marshal(schema)
	return json.RawMessage(b)
}
func (d *dummyToolWithRequired) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return &Result{Output: "ok"}, nil
}

// dummyToolRichSchema simulates a tool with full property definitions and required fields.
// Used to test SchemaHint which needs types, descriptions, and required markers.
type dummyToolRichSchema struct{}

func (d *dummyToolRichSchema) Name() string        { return "bash" }
func (d *dummyToolRichSchema) Description() string { return "execute a bash command" }
func (d *dummyToolRichSchema) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"command": {
				"type": "string",
				"description": "The command to execute"
			},
			"timeout": {
				"type": "number",
				"description": "Optional timeout in milliseconds"
			}
		},
		"required": ["command"]
	}`)
}
func (d *dummyToolRichSchema) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return &Result{Output: "ok"}, nil
}

// dummyToolBrokenSchema has required fields that don't exist in properties.
type dummyToolBrokenSchema struct{}

func (d *dummyToolBrokenSchema) Name() string        { return "broken" }
func (d *dummyToolBrokenSchema) Description() string { return "tool with broken schema" }
func (d *dummyToolBrokenSchema) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {},
		"required": ["missingField"]
	}`)
}
func (d *dummyToolBrokenSchema) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return &Result{Output: "ok"}, nil
}

// contextCaptureTool returns the ToolCallID from context as output.
// Used to verify that ExecuteParallelStreaming injects ToolCallIDKey per-call.
type contextCaptureTool struct {
	name string
}

func (c *contextCaptureTool) Name() string        { return c.name }
func (c *contextCaptureTool) Description() string { return "captures context values" }
func (c *contextCaptureTool) Parameters() json.RawMessage {
	return json.RawMessage(`{"type":"object","properties":{}}`)
}
func (c *contextCaptureTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	return &Result{Output: ToolCallIDFromContext(ctx)}, nil
}

// ---------------------------------------------------------------------------
// ConditionalTool filtering tests
// ---------------------------------------------------------------------------

// conditionalDummyTool wraps dummyTool with ConditionalTool support.
type conditionalDummyTool struct {
	dummyTool
	available bool
}

func (c *conditionalDummyTool) IsAvailable() bool { return c.available }

func TestRegistryOpenAITools_ConditionalTool_Available(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&conditionalDummyTool{
		dummyTool: dummyTool{name: "always-on", desc: "always available"},
		available: true,
	})
	reg.Register(&dummyTool{name: "regular", desc: "no ConditionalTool"})

	tools := reg.OpenAITools()
	if len(tools) != 2 {
		t.Fatalf("expected 2 tools, got %d", len(tools))
	}
}

func TestRegistryOpenAITools_ConditionalTool_Unavailable(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	reg.Register(&conditionalDummyTool{
		dummyTool: dummyTool{name: "gated", desc: "behind flag"},
		available: false,
	})
	reg.Register(&dummyTool{name: "regular", desc: "no ConditionalTool"})

	tools := reg.OpenAITools()
	if len(tools) != 1 {
		t.Fatalf("expected 1 tool (gated excluded), got %d", len(tools))
	}
	fn := tools[0]["function"].(map[string]any)
	if fn["name"] != "regular" {
		t.Errorf("expected 'regular' tool, got %q", fn["name"])
	}
}

func TestRegistryOpenAITools_ConditionalTool_DynamicToggle(t *testing.T) {
	ct := &conditionalDummyTool{
		dummyTool: dummyTool{name: "invoke", desc: "invoke an agent"},
		available: false,
	}
	reg := NewRegistry(t.TempDir())
	reg.Register(ct)

	// Initially off
	if tools := reg.OpenAITools(); len(tools) != 0 {
		t.Fatalf("expected 0 tools when unavailable, got %d", len(tools))
	}

	// Toggle on
	ct.available = true
	if tools := reg.OpenAITools(); len(tools) != 1 {
		t.Fatalf("expected 1 tool after toggle, got %d", len(tools))
	}

	// Toggle off again
	ct.available = false
	if tools := reg.OpenAITools(); len(tools) != 0 {
		t.Fatalf("expected 0 tools after re-toggle, got %d", len(tools))
	}
}
