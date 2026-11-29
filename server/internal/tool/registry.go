package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync"
)

// ToolCall represents a single tool invocation request.
type ToolCall struct {
	ID     string
	Name   string
	Params json.RawMessage
}

// ToolResult holds the result of a single tool invocation.
type ToolResult struct {
	CallID string
	Name   string
	Result *Result
}

// Registry holds all registered tools and provides execution capabilities.
type Registry struct {
	mu      sync.RWMutex
	tools   map[string]Tool
	workDir string
}

// NewRegistry creates a new tool registry with the given base working directory.
func NewRegistry(workDir string) *Registry {
	return &Registry{
		tools:   make(map[string]Tool),
		workDir: workDir,
	}
}

// Register adds a tool to the registry.
func (r *Registry) Register(t Tool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.tools[t.Name()] = t
}

// Get returns a tool by name.
func (r *Registry) Get(name string) (Tool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	t, ok := r.tools[name]
	return t, ok
}

// All returns all registered tools in no particular order.
func (r *Registry) All() []Tool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]Tool, 0, len(r.tools))
	for _, t := range r.tools {
		out = append(out, t)
	}
	return out
}

// OpenAITools returns tool definitions in the OpenAI function calling format.
func (r *Registry) OpenAITools() []map[string]any {
	return r.OpenAIToolsExcluding(nil)
}

// OpenAIToolsExcluding returns tool definitions, skipping tools whose names are in the exclude set.
// Tools implementing ConditionalTool with IsAvailable()==false are also excluded.
func (r *Registry) OpenAIToolsExcluding(exclude map[string]bool) []map[string]any {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]map[string]any, 0, len(r.tools))
	for _, t := range r.tools {
		if exclude != nil && exclude[t.Name()] {
			continue
		}

		// Skip tools that are conditionally unavailable (e.g. behind a feature flag).
		if ct, ok := t.(ConditionalTool); ok && !ct.IsAvailable() {
			continue
		}

		var params any
		if err := json.Unmarshal(t.Parameters(), &params); err != nil {
			params = map[string]any{}
		}

		out = append(out, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        t.Name(),
				"description": t.Description(),
				"parameters":  params,
			},
		})
	}
	return out
}

// RequiredParams returns the "required" field names from a tool's JSON Schema.
// Returns nil if the tool is not found or has no required params.
func (r *Registry) RequiredParams(name string) []string {
	t, ok := r.Get(name)
	if !ok {
		return nil
	}
	var schema struct {
		Required []string `json:"required"`
	}
	if err := json.Unmarshal(t.Parameters(), &schema); err != nil {
		return nil
	}
	return schema.Required
}

// SchemaHint returns a human-readable schema description and a generated example
// JSON string for a tool's parameters. Used to give LLMs enough context to
// self-correct when they emit phantom tool calls with empty arguments.
// Returns ("", "") if the tool is not found or its schema can't be parsed.
func (r *Registry) SchemaHint(name string) (schema string, example string) {
	t, ok := r.Get(name)
	if !ok {
		return "", ""
	}

	var parsed struct {
		Properties map[string]struct {
			Type        string   `json:"type"`
			Description string   `json:"description"`
			Enum        []string `json:"enum,omitempty"`
		} `json:"properties"`
		Required []string `json:"required"`
	}
	if err := json.Unmarshal(t.Parameters(), &parsed); err != nil {
		return "", ""
	}
	// Guard against null/empty schemas that unmarshal successfully but produce no useful output.
	if parsed.Properties == nil {
		return "", ""
	}

	requiredSet := make(map[string]bool, len(parsed.Required))
	for _, reqName := range parsed.Required {
		requiredSet[reqName] = true
	}

	// Build compact schema description: { "param": type (description, required), ... }
	schemaLines := make([]string, 0, len(parsed.Properties))

	for pname, prop := range parsed.Properties {
		req := ""
		if requiredSet[pname] {
			req = ", required"
		}
		desc := prop.Description
		if desc == "" {
			desc = prop.Type
		}
		schemaLines = append(schemaLines, fmt.Sprintf("  %q: %s (%s%s)", pname, prop.Type, desc, req))
	}

	// Build example by iterating Required and looking up each property.
	// If a required field is missing from Properties, we can't generate a useful example.
	// Deduplicate required entries to avoid generating invalid JSON with duplicate keys.
	exampleParts := make([]string, 0, len(parsed.Required))
	seenRequired := make(map[string]bool, len(parsed.Required))
	for _, reqName := range parsed.Required {
		if seenRequired[reqName] {
			continue
		}
		seenRequired[reqName] = true
		prop, found := parsed.Properties[reqName]
		if !found {
			// Required field not in Properties — can't render a useful example
			continue
		}
		var val string
		switch prop.Type {
		case "number", "integer":
			val = "0"
		case "boolean":
			val = "true"
		case "array":
			val = "[]"
		case "object":
			val = "{}"
		default: // string
			if len(prop.Enum) > 0 {
				val = fmt.Sprintf("%q", prop.Enum[0])
			} else {
				val = fmt.Sprintf("%q", "<"+reqName+">")
			}
		}
		exampleParts = append(exampleParts, fmt.Sprintf("%q: %s", reqName, val))
	}

	// If we couldn't render any required params in the example, return empty.
	if len(parsed.Required) > 0 && len(exampleParts) == 0 {
		return "", ""
	}

	schemaStr := "{\n" + joinSorted(schemaLines, ",\n") + "\n}"
	exampleStr := "{" + joinSorted(exampleParts, ", ") + "}"

	return schemaStr, exampleStr
}

// joinSorted sorts lines and joins with sep for deterministic output.
func joinSorted(lines []string, sep string) string {
	sorted := make([]string, len(lines))
	copy(sorted, lines)
	sort.Strings(sorted)
	return strings.Join(sorted, sep)
}

// Execute runs a single tool by name with the given parameters.
func (r *Registry) Execute(ctx context.Context, name string, params json.RawMessage) (*Result, error) {
	t, ok := r.Get(name)
	if !ok {
		return nil, fmt.Errorf("tool not found: %s", name)
	}

	// Usar o diretório da requisição (DirectoryKey) como CWD das tools,
	// fazendo fallback para o workDir estático do registry.
	workDir := r.workDir
	if reqDir := DirectoryFromContext(ctx); reqDir != "" {
		workDir = reqDir
	}
	ctx = context.WithValue(ctx, WorkDirKey, workDir)
	return t.Execute(ctx, params)
}

// ExecuteStream runs a single tool by name. If the tool implements StreamingTool
// and onProgress is non-nil, it uses ExecuteStream for incremental output.
func (r *Registry) ExecuteStream(ctx context.Context, name string, params json.RawMessage, onProgress ProgressFunc) (*Result, error) {
	t, ok := r.Get(name)
	if !ok {
		return nil, fmt.Errorf("tool not found: %s", name)
	}

	// Usar o diretório da requisição (DirectoryKey) como CWD das tools,
	// fazendo fallback para o workDir estático do registry.
	workDir := r.workDir
	if reqDir := DirectoryFromContext(ctx); reqDir != "" {
		workDir = reqDir
	}
	ctx = context.WithValue(ctx, WorkDirKey, workDir)

	if onProgress != nil {
		if st, ok := t.(StreamingTool); ok {
			return st.ExecuteStream(ctx, params, onProgress)
		}
	}

	return t.Execute(ctx, params)
}

// ExecuteParallel runs multiple tool calls concurrently and returns all results.
func (r *Registry) ExecuteParallel(ctx context.Context, calls []ToolCall) []*ToolResult {
	return r.ExecuteParallelStreaming(ctx, calls, nil)
}

// ExecuteParallelStreaming runs multiple tool calls concurrently with optional
// per-call progress callbacks. The progressMap keys are tool call IDs.
func (r *Registry) ExecuteParallelStreaming(ctx context.Context, calls []ToolCall, progressMap map[string]ProgressFunc) []*ToolResult {
	results := make([]*ToolResult, len(calls))
	var wg sync.WaitGroup

	for i, call := range calls {
		wg.Add(1)
		go func(idx int, c ToolCall) {
			defer wg.Done()

			// Inject tool call ID into context so tools can reference their
			// originating call (e.g. TaskTool emits it in SSE events).
			callCtx := context.WithValue(ctx, ToolCallIDKey, c.ID)

			var res *Result
			var err error

			progress := progressMap[c.ID]
			if progress != nil {
				res, err = r.ExecuteStream(callCtx, c.Name, c.Params, progress)
			} else {
				res, err = r.Execute(callCtx, c.Name, c.Params)
			}

			if err != nil {
				res = &Result{Error: err.Error()}
			}
			results[idx] = &ToolResult{
				CallID: c.ID,
				Name:   c.Name,
				Result: res,
			}
		}(i, call)
	}

	wg.Wait()
	return results
}
