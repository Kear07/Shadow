package engine

import "testing"

// ---------------------------------------------------------------------------
// filterTestOnlyTools
// ---------------------------------------------------------------------------

func TestFilterTestOnlyTools_AllAllowed(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "read"}},
		{"type": "function", "function": map[string]any{"name": "glob"}},
		{"type": "function", "function": map[string]any{"name": "grep"}},
		{"type": "function", "function": map[string]any{"name": "webfetch"}},
		{"type": "function", "function": map[string]any{"name": "write"}},
		{"type": "function", "function": map[string]any{"name": "edit"}},
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "todowrite"}},
		{"type": "function", "function": map[string]any{"name": "question"}},
		{"type": "function", "function": map[string]any{"name": "plans"}},
		{"type": "function", "function": map[string]any{"name": "memory_search"}},
		{"type": "function", "function": map[string]any{"name": "memory_list"}},
		{"type": "function", "function": map[string]any{"name": "memory_save"}},
		{"type": "function", "function": map[string]any{"name": "load_skill"}},
	}

	result := filterTestOnlyTools(tools)

	if len(result) != len(testOnlyAllowedTools) {
		t.Errorf("esperava %d tools passando, got %d", len(testOnlyAllowedTools), len(result))
	}

	got := map[string]bool{}
	for _, tool := range result {
		fn := tool["function"].(map[string]any)
		got[fn["name"].(string)] = true
	}
	for name := range testOnlyAllowedTools {
		if !got[name] {
			t.Errorf("tool %q deveria passar pelo filtro test-only", name)
		}
	}
}

func TestFilterTestOnlyTools_FiltersNonAllowed(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "read"}},
		{"type": "function", "function": map[string]any{"name": "task"}},
		{"type": "function", "function": map[string]any{"name": "memory_save"}},
		{"type": "function", "function": map[string]any{"name": "invoke"}},
		{"type": "function", "function": map[string]any{"name": "delegate"}},
		{"type": "function", "function": map[string]any{"name": "suggest_plugin"}},
		{"type": "function", "function": map[string]any{"name": "suggest_skill"}},
		{"type": "function", "function": map[string]any{"name": "load_skill"}},
	}

	result := filterTestOnlyTools(tools)

	// Only "read" and "memory_save" and "load_skill" should pass
	if len(result) != 3 {
		t.Errorf("esperava apenas 3 tools (read, memory_save, load_skill), got %d", len(result))
	}
}

func TestFilterTestOnlyTools_EmptyInput(t *testing.T) {
	result := filterTestOnlyTools(nil)
	if len(result) != 0 {
		t.Errorf("esperava 0 tools, got %d", len(result))
	}

	result = filterTestOnlyTools([]map[string]any{})
	if len(result) != 0 {
		t.Errorf("esperava 0 tools para slice vazio, got %d", len(result))
	}
}

func TestFilterTestOnlyTools_MixedInput(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "task"}},
		{"type": "function", "function": map[string]any{"name": "write"}},
		{"type": "function", "function": map[string]any{"name": "invoke"}},
		{"type": "function", "function": map[string]any{"name": "grep"}},
		{"type": "function", "function": map[string]any{"name": "memory_save"}},
		{"type": "function", "function": map[string]any{"name": "memory_search"}},
	}

	result := filterTestOnlyTools(tools)

	allowed := map[string]bool{}
	for _, tool := range result {
		fn := tool["function"].(map[string]any)
		allowed[fn["name"].(string)] = true
	}

	expected := []string{"bash", "write", "grep", "memory_search", "memory_save"}
	for _, name := range expected {
		if !allowed[name] {
			t.Errorf("tool %q deveria estar no resultado", name)
		}
	}

	forbidden := []string{"task", "invoke"}
	for _, name := range forbidden {
		if allowed[name] {
			t.Errorf("tool %q NÃO deveria estar no resultado", name)
		}
	}

	if len(result) != len(expected) {
		t.Errorf("esperava %d tools, got %d", len(expected), len(result))
	}
}

func TestFilterTestOnlyTools_MalformedEntries(t *testing.T) {
	tools := []map[string]any{
		{"type": "function"},                                              // sem "function" key
		{"type": "function", "function": "not a map"},                     // function tipo errado
		{"type": "function", "function": map[string]any{}},                // sem "name"
		{"type": "function", "function": map[string]any{"name": 42}},      // name tipo errado
		{"type": "function", "function": map[string]any{"name": "bash"}},  // válido
	}

	result := filterTestOnlyTools(tools)
	if len(result) != 1 {
		t.Errorf("esperava 1 tool válido, got %d", len(result))
	}
}

func TestFilterTestOnlyTools_AllNonAllowed(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "task"}},
		{"type": "function", "function": map[string]any{"name": "invoke"}},
		{"type": "function", "function": map[string]any{"name": "delegate"}},
	}

	result := filterTestOnlyTools(tools)
	if len(result) != 0 {
		t.Errorf("esperava 0 tools, got %d", len(result))
	}
}

func TestFilterTestOnlyTools_SupersetOfReadOnly(t *testing.T) {
	// test-only deve conter tudo que read-only tem, mais write/edit/bash
	for name := range planModeAllowedTools {
		if !testOnlyAllowedTools[name] {
			t.Errorf("tool %q está em planModeAllowedTools mas não em testOnlyAllowedTools — test-only deveria ser superset", name)
		}
	}
	// Verifica que os extras existem
	extras := []string{"write", "edit", "bash"}
	for _, name := range extras {
		if !testOnlyAllowedTools[name] {
			t.Errorf("tool %q deveria estar em testOnlyAllowedTools", name)
		}
		if planModeAllowedTools[name] {
			t.Errorf("tool %q não deveria estar em planModeAllowedTools", name)
		}
	}
}
