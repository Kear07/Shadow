package engine

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/tool"
)

// ---------------------------------------------------------------------------
// convertMCPContent tests
// ---------------------------------------------------------------------------

func TestConvertMCPContent(t *testing.T) {
	tests := []struct {
		name       string
		result     *mcp.CallToolResult
		expected   string
		wantImages int
	}{
		{
			name: "single text item",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{{Type: "text", Text: "hello"}},
			},
			expected: "hello",
		},
		{
			name: "multiple text items joined with newline",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "text", Text: "line1"},
					{Type: "text", Text: "line2"},
				},
			},
			expected: "line1\nline2",
		},
		{
			name:     "empty content",
			result:   &mcp.CallToolResult{Content: []mcp.ContentItem{}},
			expected: "",
		},
		{
			name: "image with data",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "image", Data: "iVBORw0KGgo=", MimeType: "image/png"},
				},
			},
			expected: "[image: image/png, 12 bytes]",
			wantImages: 1,
		},
		{
			name: "image with default mime",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "image", Data: "abc"},
				},
			},
			expected: "[image: image/png, 3 bytes]",
			wantImages: 1,
		},
		{
			name: "image without data is skipped",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "image", MimeType: "image/jpeg"},
				},
			},
			expected: "",
		},
		{
			name: "resource with text",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "resource", Resource: &mcp.ResourceContent{
						URI:  "file:///test.txt",
						Text: "file content here",
					}},
				},
			},
			expected: "[resource: file:///test.txt]\nfile content here",
		},
		{
			name: "resource with blob",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "resource", Resource: &mcp.ResourceContent{
						URI:      "file:///test.bin",
						MimeType: "application/octet-stream",
						Blob:     "binarydata",
					}},
				},
			},
			expected: "[resource: file:///test.bin, application/octet-stream, 10 bytes base64]",
		},
		{
			name: "resource with blob default mime",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "resource", Resource: &mcp.ResourceContent{
						URI:  "file:///test.bin",
						Blob: "data",
					}},
				},
			},
			expected: "[resource: file:///test.bin, application/octet-stream, 4 bytes base64]",
		},
		{
			name: "resource URI only",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "resource", Resource: &mcp.ResourceContent{URI: "file:///test"}},
				},
			},
			expected: "[resource: file:///test]",
		},
		{
			name: "resource nil is skipped",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "resource"},
				},
			},
			expected: "",
		},
		{
			name: "mixed text and image",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "text", Text: "Screenshot:"},
					{Type: "image", Data: "imgdata", MimeType: "image/jpeg"},
					{Type: "text", Text: "Done."},
				},
			},
			expected: "Screenshot:\n[image: image/jpeg, 7 bytes]\nDone.",
			wantImages: 1,
		},
		{
			name: "unknown type with text fallback",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "custom", Text: "fallback text"},
				},
			},
			expected: "fallback text",
		},
		{
			name: "unknown type without text is skipped",
			result: &mcp.CallToolResult{
				Content: []mcp.ContentItem{
					{Type: "custom"},
				},
			},
			expected: "",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, images := convertMCPContent(tt.result)
			if got != tt.expected {
				t.Errorf("convertMCPContent() text = %q, want %q", got, tt.expected)
			}
			if len(images) != tt.wantImages {
				t.Errorf("convertMCPContent() images = %d, want %d", len(images), tt.wantImages)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// executeMCPCalls tests (with mock Manager)
// ---------------------------------------------------------------------------

func TestExecuteMCPCalls_NilManager(t *testing.T) {
	e := &Engine{mcpMgr: nil}
	calls := []tool.ToolCall{{ID: "1", Name: "server__tool", Params: json.RawMessage(`{}`)}}
	results := e.executeMCPCalls(context.Background(), calls, "test-session")
	if results != nil {
		t.Errorf("expected nil results with nil manager, got %d", len(results))
	}
}

func TestExecuteMCPCalls_EmptyCalls(t *testing.T) {
	mcpMgr := mcp.NewManager(nil, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)
	e := &Engine{mcpMgr: mcpMgr}
	results := e.executeMCPCalls(context.Background(), nil, "test-session")
	if results != nil {
		t.Error("expected nil for empty calls")
	}
}

func TestExecuteSkillCalls_NilManager(t *testing.T) {
	e := &Engine{skillsMgr: nil}
	calls := []tool.ToolCall{{ID: "1", Name: "skill_test", Params: json.RawMessage(`{}`)}}
	results := e.executeSkillCalls(context.Background(), calls, "test-session")
	if results != nil {
		t.Errorf("expected nil results with nil manager, got %d", len(results))
	}
}

func TestExecuteSkillCalls_EmptyCalls(t *testing.T) {
	e := &Engine{skillsMgr: nil}
	results := e.executeSkillCalls(context.Background(), nil, "test-session")
	if results != nil {
		t.Error("expected nil for empty calls")
	}
}

// ---------------------------------------------------------------------------
// filterMcpTools tests
// ---------------------------------------------------------------------------

func TestFilterMcpTools_NilDisabled(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "a", Tool: mcp.MCPTool{Name: "tool-a"}},
		{ServerKey: "b", Tool: mcp.MCPTool{Name: "tool-b"}},
	}
	result := filterMcpTools(tools, nil)
	if len(result) != 2 {
		t.Errorf("esperava 2 ferramentas, obteve %d", len(result))
	}
}

func TestFilterMcpTools_EmptyDisabled(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "a", Tool: mcp.MCPTool{Name: "tool-a"}},
	}
	result := filterMcpTools(tools, []string{})
	if len(result) != 1 {
		t.Errorf("esperava 1 ferramenta, obteve %d", len(result))
	}
}

func TestFilterMcpTools_FiltersBlockedServers(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "keep", Tool: mcp.MCPTool{Name: "tool-keep"}},
		{ServerKey: "block", Tool: mcp.MCPTool{Name: "tool-block"}},
		{ServerKey: "keep-2", Tool: mcp.MCPTool{Name: "tool-keep-2"}},
	}
	result := filterMcpTools(tools, []string{"block"})
	if len(result) != 2 {
		t.Fatalf("esperava 2 ferramentas, obteve %d", len(result))
	}
	if result[0].ServerKey != "keep" || result[1].ServerKey != "keep-2" {
		t.Errorf("ferramentas inesperadas: %v, %v", result[0].ServerKey, result[1].ServerKey)
	}
}

func TestFilterMcpTools_BlocksMultipleServers(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "a", Tool: mcp.MCPTool{Name: "ta"}},
		{ServerKey: "b", Tool: mcp.MCPTool{Name: "tb"}},
		{ServerKey: "c", Tool: mcp.MCPTool{Name: "tc"}},
	}
	result := filterMcpTools(tools, []string{"a", "c"})
	if len(result) != 1 {
		t.Fatalf("esperava 1 ferramenta, obteve %d", len(result))
	}
	if result[0].ServerKey != "b" {
		t.Errorf("esperava server 'b', obteve '%s'", result[0].ServerKey)
	}
}

func TestFilterMcpTools_AllBlocked(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "a", Tool: mcp.MCPTool{Name: "ta"}},
		{ServerKey: "b", Tool: mcp.MCPTool{Name: "tb"}},
	}
	result := filterMcpTools(tools, []string{"a", "b"})
	if len(result) != 0 {
		t.Errorf("esperava 0 ferramentas, obteve %d", len(result))
	}
}

func TestFilterMcpTools_EmptyTools(t *testing.T) {
	result := filterMcpTools(nil, []string{"a"})
	if len(result) != 0 {
		t.Errorf("esperava 0 ferramentas, obteve %d", len(result))
	}
}

// ---------------------------------------------------------------------------
// Engine MCP disabled store/retrieve
// ---------------------------------------------------------------------------

func TestEngine_StoreMcpDisabled(t *testing.T) {
	e := &Engine{active: make(map[string]activeEntry)}

	// Initially nil
	if got := e.getMcpDisabled("s1"); got != nil {
		t.Errorf("esperava nil, obteve %v", got)
	}

	// Store and retrieve
	e.storeMcpDisabled("s1", []string{"a", "b"})
	got := e.getMcpDisabled("s1")
	if len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Errorf("esperava [a b], obteve %v", got)
	}

	// Different session is independent
	if got2 := e.getMcpDisabled("s2"); got2 != nil {
		t.Errorf("esperava nil para s2, obteve %v", got2)
	}

	// Store empty cleans up
	e.storeMcpDisabled("s1", nil)
	if got3 := e.getMcpDisabled("s1"); got3 != nil {
		t.Errorf("esperava nil após cleanup, obteve %v", got3)
	}
}
