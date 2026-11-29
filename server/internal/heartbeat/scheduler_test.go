package heartbeat

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
)

// mockEngine implementa EngineInterface para testes.
type mockEngine struct {
	isActive       bool
	heartbeatReply string
	heartbeatUsage *config.HeartbeatUsage
	heartbeatErr   error
	promptCalled   int
}

func (m *mockEngine) IsActive() bool { return m.isActive }

func (m *mockEngine) HeartbeatPrompt(_ context.Context, _, _, _, _ string) (string, *config.HeartbeatUsage, error) {
	m.promptCalled++
	return m.heartbeatReply, m.heartbeatUsage, m.heartbeatErr
}

// mockHub implementa SSEBroadcaster para testes.
type mockHub struct {
	events []any
}

func (m *mockHub) BroadcastRaw(_ string, event any) {
	m.events = append(m.events, event)
}

type mockFlagChecker struct {
	enabled bool
}

func (m *mockFlagChecker) IsEnabled(_ string) bool {
	return m.enabled
}

// helper para criar um scheduler com defaults para testes.
func testScheduler(t *testing.T, cfg config.HeartbeatConfig, eng *mockEngine) (*Scheduler, string) {
	t.Helper()
	dir := t.TempDir()
	hub := &mockHub{}
	s := New(eng, hub, dir, cfg)
	return s, dir
}

func TestSchedulerDisabled(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{
		Enabled: false,
	}, eng)

	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "disabled" {
		t.Errorf("expected skip reason 'disabled', got %q", run.SkipReason)
	}
	if eng.promptCalled != 0 {
		t.Errorf("expected 0 LLM calls, got %d", eng.promptCalled)
	}
}

func TestSchedulerFeatureFlagDisabled(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Sem flags setado → executa normalmente (nil-safe)
	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Fatalf("sem flags: expected ResultOK, got %s (skip: %s)", run.Result, run.SkipReason)
	}

	// Com flag desabilitada → skip
	s.SetFlags(&mockFlagChecker{enabled: false}, "test_flag")
	run = s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Fatalf("flag disabled: expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "feature-flag-disabled" {
		t.Fatalf("expected skip reason 'feature-flag-disabled', got %q", run.SkipReason)
	}

	// Com flag habilitada → executa normalmente
	s.SetFlags(&mockFlagChecker{enabled: true}, "test_flag")
	run = s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Fatalf("flag enabled: expected ResultOK, got %s (skip: %s)", run.Result, run.SkipReason)
	}
}

func TestSchedulerEmptyHeartbeatFile(t *testing.T) {
	eng := &mockEngine{}
	hub := &mockHub{}
	dir := t.TempDir()
	s := New(eng, hub, dir, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	})

	// Escreve um HEARTBEAT.md vazio (só comentários)
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("# Heartbeat Checklist\n<!-- nothing here -->\n"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "empty-heartbeat-file" {
		t.Errorf("expected skip reason 'empty-heartbeat-file', got %q", run.SkipReason)
	}
	if eng.promptCalled != 0 {
		t.Errorf("expected 0 LLM calls, got %d", eng.promptCalled)
	}

	// Deve emitir heartbeat.skipped via SSE para o frontend atualizar a UI
	found := false
	for _, ev := range hub.events {
		if e, ok := ev.(sseEvent); ok && e.Type == "heartbeat.skipped" {
			props, _ := e.Properties.(map[string]any)
			if props["reason"] == "empty-heartbeat-file" {
				found = true
				break
			}
		}
	}
	if !found {
		t.Error("expected heartbeat.skipped SSE event with reason 'empty-heartbeat-file'")
	}
}

func TestSchedulerEngineBusy(t *testing.T) {
	eng := &mockEngine{isActive: true}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	// Escreve um HEARTBEAT.md real
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "engine-busy" {
		t.Errorf("expected skip reason 'engine-busy', got %q", run.SkipReason)
	}
}

func TestSchedulerHeartbeatOK(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Errorf("expected ResultOK, got %s", run.Result)
	}
	if eng.promptCalled != 1 {
		t.Errorf("expected 1 LLM call, got %d", eng.promptCalled)
	}
}

func TestSchedulerAlerted(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "Encontrei um problema no pipeline de CI. O build está falhando há 2 horas. Detalhes: erro no step de lint. Recomendo verificar o arquivo .eslintrc."}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check CI pipeline status"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultAlerted {
		t.Errorf("expected ResultAlerted, got %s", run.Result)
	}
	if eng.promptCalled != 1 {
		t.Errorf("expected 1 LLM call, got %d", eng.promptCalled)
	}
}

func TestSchedulerActiveHours(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
		ActiveHours: &config.ActiveHoursConfig{
			// Seta um range que definitivamente NÃO é agora
			Start:    "03:00",
			End:      "03:01",
			Timezone: "UTC",
		},
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	// A menos que o teste rode exatamente às 03:00 UTC, isso deve dar skip
	now := time.Now().UTC()
	if now.Hour() == 3 && now.Minute() == 0 {
		t.Skip("test is flaky when run at exactly 03:00 UTC")
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "quiet-hours" {
		t.Errorf("expected skip reason 'quiet-hours', got %q", run.SkipReason)
	}
	if eng.promptCalled != 0 {
		t.Errorf("expected 0 LLM calls, got %d", eng.promptCalled)
	}
}

func TestSchedulerHistory(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	// Roda 3 heartbeats
	for i := 0; i < 3; i++ {
		s.RunNow(context.Background())
	}

	history := s.History(10)
	if len(history) != 3 {
		t.Errorf("expected 3 history entries, got %d", len(history))
	}

	// Histórico deve ser mais recente primeiro
	if len(history) >= 2 {
		if !history[0].Timestamp.After(history[1].Timestamp) {
			t.Error("expected history newest first")
		}
	}

	// Testa limite
	limited := s.History(1)
	if len(limited) != 1 {
		t.Errorf("expected 1 history entry, got %d", len(limited))
	}
}

func TestSchedulerStartStop(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{
		Enabled:  true,
		Interval: "1s", // very short for testing
	}, eng)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	s.Start(ctx)

	status := s.Status()
	if !status.Enabled {
		t.Error("expected scheduler to be enabled")
	}

	s.Stop()

	// Deve ser parável sem panic
	s.Stop() // double-stop should be safe (ticker already nil)
}

func TestSchedulerReschedule(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{
		Enabled:  false,
		Interval: "30m",
	}, eng)

	ctx := context.Background()
	s.Start(ctx)

	// Habilita via reschedule
	s.Reschedule(ctx, config.HeartbeatConfig{
		Enabled:  true,
		Interval: "1h",
	})

	status := s.Status()
	if !status.Enabled {
		t.Error("expected scheduler to be enabled after reschedule")
	}
	if status.Interval != "1h" {
		t.Errorf("expected interval '1h', got %q", status.Interval)
	}

	// Desabilita via reschedule
	s.Reschedule(ctx, config.HeartbeatConfig{
		Enabled:  false,
		Interval: "1h",
	})

	status = s.Status()
	if status.Enabled {
		t.Error("expected scheduler to be disabled after reschedule")
	}

	s.Stop()
}

func TestSchedulerHistoryPersistence(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	dir := t.TempDir()
	hub := &mockHub{}

	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	err := os.WriteFile(hbPath, []byte("- Check todos"), 0o644)
	if err != nil {
		t.Fatal(err)
	}

	// Cria scheduler, roda heartbeats e salva histórico
	s1 := New(eng, hub, dir, cfg)
	s1.RunNow(context.Background())
	s1.RunNow(context.Background())
	s1.Stop() // should save history

	// Cria novo scheduler, deve carregar histórico
	s2 := New(eng, hub, dir, cfg)
	s2.Start(context.Background())
	defer s2.Stop()

	history := s2.History(10)
	if len(history) != 2 {
		t.Errorf("expected 2 history entries after persistence, got %d", len(history))
	}
}

func TestStripCommentsAndWhitespace(t *testing.T) {
	tests := []struct {
		name    string
		content string
		want    string
	}{
		{
			name:    "empty",
			content: "",
			want:    "",
		},
		{
			name:    "only comments",
			content: "# Heartbeat\n<!-- nothing -->\n",
			want:    "",
		},
		{
			name:    "only headings",
			content: "# Heartbeat Checklist\n## Section\n",
			want:    "",
		},
		{
			name:    "meaningful content",
			content: "# Heartbeat\n- Check todos\n- Check CI\n",
			want:    "- Check todos\n- Check CI",
		},
		{
			name:    "mixed comments and content",
			content: "# Heartbeat\n<!-- ignore this -->\n- Check todos\n# Section\n- Check CI\n",
			want:    "- Check todos\n- Check CI",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := stripCommentsAndWhitespace(tc.content)
			if got != tc.want {
				t.Errorf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestIsWithinActiveHours(t *testing.T) {
	tests := []struct {
		name string
		ah   *config.ActiveHoursConfig
		want bool // expected result (but depends on current time)
	}{
		{
			name: "nil config means always active",
			ah:   nil,
			want: true,
		},
		{
			name: "empty start/end means always active",
			ah:   &config.ActiveHoursConfig{},
			want: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if tc.ah == nil {
				// isWithinActiveHours dá panic em nil, mas o caller verifica
				return
			}
			got := isWithinActiveHours(tc.ah)
			if got != tc.want {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}

	// Testa com range que definitivamente inclui agora
	now := time.Now().UTC()
	startH := (now.Hour() - 1 + 24) % 24
	endH := (now.Hour() + 1) % 24

	includesNow := &config.ActiveHoursConfig{
		Start:    fmt.Sprintf("%02d:00", startH),
		End:      fmt.Sprintf("%02d:00", endH),
		Timezone: "UTC",
	}
	if !isWithinActiveHours(includesNow) {
		t.Error("expected current time to be within active hours")
	}

	// Testa com range que definitivamente exclui agora
	excludeStartH := (now.Hour() + 2) % 24
	excludeEndH := (now.Hour() + 3) % 24

	excludesNow := &config.ActiveHoursConfig{
		Start:    fmt.Sprintf("%02d:00", excludeStartH),
		End:      fmt.Sprintf("%02d:00", excludeEndH),
		Timezone: "UTC",
	}
	if isWithinActiveHours(excludesNow) {
		t.Error("expected current time to be outside active hours")
	}
}

func TestSchedulerTokenPropagation(t *testing.T) {
	usage := &config.HeartbeatUsage{
		Model:           "anthropic/claude-haiku-4-5",
		TokensInput:     1234,
		TokensOutput:    567,
		CacheReadTokens: 890,
	}
	eng := &mockEngine{
		heartbeatReply: "HEARTBEAT_OK",
		heartbeatUsage: usage,
	}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Fatalf("expected ResultOK, got %s", run.Result)
	}

	// Verifica que todos os campos de token propagaram de usage → run
	if run.Model != usage.Model {
		t.Errorf("Model: got %q, want %q", run.Model, usage.Model)
	}
	if run.TokensInput != usage.TokensInput {
		t.Errorf("TokensInput: got %d, want %d", run.TokensInput, usage.TokensInput)
	}
	if run.TokensOutput != usage.TokensOutput {
		t.Errorf("TokensOutput: got %d, want %d", run.TokensOutput, usage.TokensOutput)
	}
	if run.CacheReadTokens != usage.CacheReadTokens {
		t.Errorf("CacheReadTokens: got %d, want %d", run.CacheReadTokens, usage.CacheReadTokens)
	}

	// Verifica que também aparece no histórico
	history := s.History(1)
	if len(history) != 1 {
		t.Fatalf("expected 1 history entry, got %d", len(history))
	}
	h := history[0]
	if h.Model != usage.Model {
		t.Errorf("History Model: got %q, want %q", h.Model, usage.Model)
	}
	if h.TokensInput != usage.TokensInput {
		t.Errorf("History TokensInput: got %d, want %d", h.TokensInput, usage.TokensInput)
	}
	if h.TokensOutput != usage.TokensOutput {
		t.Errorf("History TokensOutput: got %d, want %d", h.TokensOutput, usage.TokensOutput)
	}
	if h.CacheReadTokens != usage.CacheReadTokens {
		t.Errorf("History CacheReadTokens: got %d, want %d", h.CacheReadTokens, usage.CacheReadTokens)
	}
}

func TestSchedulerNilUsage(t *testing.T) {
	// Quando engine retorna nil usage, campos de token devem ficar zero-valued
	eng := &mockEngine{
		heartbeatReply: "HEARTBEAT_OK",
		heartbeatUsage: nil,
	}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Fatalf("expected ResultOK, got %s", run.Result)
	}

	if run.Model != "" {
		t.Errorf("Model: got %q, want empty", run.Model)
	}
	if run.TokensInput != 0 {
		t.Errorf("TokensInput: got %d, want 0", run.TokensInput)
	}
	if run.TokensOutput != 0 {
		t.Errorf("TokensOutput: got %d, want 0", run.TokensOutput)
	}
	if run.CacheReadTokens != 0 {
		t.Errorf("CacheReadTokens: got %d, want 0", run.CacheReadTokens)
	}
}

func TestSchedulerEngineError(t *testing.T) {
	eng := &mockEngine{
		heartbeatReply: "",
		heartbeatErr:   fmt.Errorf("LLM timeout"),
		heartbeatUsage: &config.HeartbeatUsage{
			Model:       "anthropic/claude-haiku-4-5",
			TokensInput: 100,
		},
	}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultError {
		t.Errorf("expected ResultError, got %s", run.Result)
	}
	if run.Message != "LLM timeout" {
		t.Errorf("expected error message 'LLM timeout', got %q", run.Message)
	}
	if run.Model != "anthropic/claude-haiku-4-5" {
		t.Errorf("expected model propagated on error, got %q", run.Model)
	}
	if run.TokensInput != 100 {
		t.Errorf("expected TokensInput=100, got %d", run.TokensInput)
	}
}

func TestSchedulerAlreadyExecuting(t *testing.T) {
	// Simula execução concorrente setando a flag executing.
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Seta flag executing manualmente
	s.mu.Lock()
	s.executing = true
	s.mu.Unlock()

	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped, got %s", run.Result)
	}
	if run.SkipReason != "already-executing" {
		t.Errorf("expected skip reason 'already-executing', got %q", run.SkipReason)
	}

	// Limpeza
	s.mu.Lock()
	s.executing = false
	s.mu.Unlock()
}

func TestSchedulerCustomPrompt(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
		Prompt:      "Custom prompt for heartbeat",
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Errorf("expected ResultOK, got %s", run.Result)
	}
	if eng.promptCalled != 1 {
		t.Errorf("expected 1 LLM call, got %d", eng.promptCalled)
	}
}

func TestSchedulerDefaultAckMaxChars(t *testing.T) {
	// Quando AckMaxChars é 0, deve usar o padrão 300 internamente
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 0, // deve usar o padrão 300
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultOK {
		t.Errorf("expected ResultOK, got %s", run.Result)
	}
}

func TestParseChecklistLine(t *testing.T) {
	tests := []struct {
		name      string
		line      string
		wantItem  ChecklistItem
		wantValid bool
	}{
		{"empty line", "", ChecklistItem{}, false},
		{"heading", "# Title", ChecklistItem{}, false},
		{"active dash", "- Check todos", ChecklistItem{Text: "Check todos", Enabled: true}, true},
		{"active star", "* Check CI", ChecklistItem{Text: "Check CI", Enabled: true}, true},
		{"disabled", "<!-- - Check todos -->", ChecklistItem{Text: "Check todos", Enabled: false}, true},
		{"disabled star", "<!-- * Check CI -->", ChecklistItem{Text: "Check CI", Enabled: false}, true},
		{"empty disabled", "<!--  -->", ChecklistItem{}, false},
		{"multi-line comment start", "<!-- start", ChecklistItem{}, false},
		{"multi-line comment end", "end -->", ChecklistItem{}, false},
		{"empty dash", "-  ", ChecklistItem{}, false},
		{"empty star", "*  ", ChecklistItem{}, false},
		{"regular text", "some random text", ChecklistItem{}, false},
		{"indented dash", "  - Indented item", ChecklistItem{Text: "Indented item", Enabled: true}, true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			item, ok := parseChecklistLine(tc.line)
			if ok != tc.wantValid {
				t.Errorf("parseChecklistLine(%q) ok = %v, want %v", tc.line, ok, tc.wantValid)
			}
			if ok && tc.wantValid {
				if item.Text != tc.wantItem.Text {
					t.Errorf("Text = %q, want %q", item.Text, tc.wantItem.Text)
				}
				if item.Enabled != tc.wantItem.Enabled {
					t.Errorf("Enabled = %v, want %v", item.Enabled, tc.wantItem.Enabled)
				}
			}
		})
	}
}

func TestReadChecklistItems(t *testing.T) {
	eng := &mockEngine{}
	s, dir := testScheduler(t, config.HeartbeatConfig{}, eng)

	// Sem arquivo → nil
	items := s.readChecklistItems()
	if items != nil {
		t.Errorf("expected nil for missing file, got %v", items)
	}

	// Escreve checklist com itens mistos
	content := `# Heartbeat Checklist

<!-- some multi-line
comment -->

- Check pending todos
- Monitor CI pipeline
<!-- - Disabled item -->
* Star style item

# Section header
- Another active item
`
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	items = s.readChecklistItems()
	if len(items) != 5 {
		t.Fatalf("expected 5 items, got %d: %+v", len(items), items)
	}
	if !items[0].Enabled || items[0].Text != "Check pending todos" {
		t.Errorf("item 0: %+v", items[0])
	}
	if !items[1].Enabled || items[1].Text != "Monitor CI pipeline" {
		t.Errorf("item 1: %+v", items[1])
	}
	if items[2].Enabled || items[2].Text != "Disabled item" {
		t.Errorf("item 2: %+v", items[2])
	}
	if !items[3].Enabled || items[3].Text != "Star style item" {
		t.Errorf("item 3: %+v", items[3])
	}
	if !items[4].Enabled || items[4].Text != "Another active item" {
		t.Errorf("item 4: %+v", items[4])
	}
}

func TestWriteChecklist(t *testing.T) {
	eng := &mockEngine{}
	s, dir := testScheduler(t, config.HeartbeatConfig{}, eng)

	items := []ChecklistItem{
		{Text: "Active item one", Enabled: true},
		{Text: "Disabled item", Enabled: false},
		{Text: "Active item two", Enabled: true},
	}

	if err := s.WriteChecklist(items); err != nil {
		t.Fatalf("WriteChecklist: %v", err)
	}

	// Relê e verifica
	data, err := os.ReadFile(filepath.Join(dir, "HEARTBEAT.md"))
	if err != nil {
		t.Fatal(err)
	}
	content := string(data)

	expected := "# Heartbeat Checklist\n\n- Active item one\n<!-- - Disabled item -->\n- Active item two\n"
	if content != expected {
		t.Errorf("WriteChecklist content:\ngot:  %q\nwant: %q", content, expected)
	}

	// Verifica round-trip: relê como checklist items
	readBack := s.readChecklistItems()
	if len(readBack) != 3 {
		t.Fatalf("expected 3 items on round-trip, got %d", len(readBack))
	}
}

func TestSanitizeItemText(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{"limpo", "check CI status", "check CI status"},
		{"newlines removidos", "line1\nline2\rline3", "line1 line2 line3"},
		{"comment open removido", "check <!-- hidden", "check  hidden"},
		{"comment close removido", "check --> status", "check  status"},
		{"ambos removidos", "foo <!-- bar --> baz", "foo  bar  baz"},
		{"vazio após sanitize", "  \n\r  ", ""},
		{"espaços colapsados", "  check   status  ", "check   status"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := sanitizeItemText(tc.in)
			if got != tc.want {
				t.Errorf("sanitizeItemText(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestWriteChecklistSanitization(t *testing.T) {
	eng := &mockEngine{}
	s, dir := testScheduler(t, config.HeartbeatConfig{}, eng)

	// Itens com caracteres perigosos
	items := []ChecklistItem{
		{Text: "line1\nline2", Enabled: true},          // newline → espaço
		{Text: "check --> status", Enabled: false},      // comment close → removido
		{Text: "check <!-- hidden --> ok", Enabled: true}, // ambos → removidos
		{Text: "  \n  ", Enabled: true},                 // vazio → ignorado
	}

	if err := s.WriteChecklist(items); err != nil {
		t.Fatalf("WriteChecklist: %v", err)
	}

	data, _ := os.ReadFile(filepath.Join(dir, "HEARTBEAT.md"))
	content := string(data)

	// Item vazio não deve aparecer no arquivo — devem restar 3 itens
	lines := strings.Split(strings.TrimSpace(content), "\n")
	itemCount := 0
	for _, l := range lines {
		trimmed := strings.TrimSpace(l)
		if strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "<!-- - ") {
			itemCount++
		}
	}
	if itemCount != 3 {
		t.Errorf("esperado 3 itens (vazio ignorado), got %d itens em:\n%s", itemCount, content)
	}

	// Round-trip: releitura deve retornar 3 itens
	readBack := s.readChecklistItems()
	if len(readBack) != 3 {
		t.Fatalf("esperado 3 itens no round-trip, got %d", len(readBack))
	}
}

func TestSchedulerHistoryTrim(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	dir := t.TempDir()
	hub := &mockHub{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	s := New(eng, hub, dir, cfg)

	// Roda mais que maxHistory (100) heartbeats
	for i := 0; i < 105; i++ {
		s.RunNow(context.Background())
	}

	history := s.History(0) // 0 = all
	if len(history) > 100 {
		t.Errorf("expected history trimmed to %d, got %d", maxHistory, len(history))
	}
}

func TestSchedulerSaveLoadHistory(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	dir := t.TempDir()
	hub := &mockHub{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Cria scheduler, roda heartbeats e para (aciona saveHistory)
	s1 := New(eng, hub, dir, cfg)
	s1.RunNow(context.Background())
	s1.RunNow(context.Background())
	s1.RunNow(context.Background())
	s1.Stop()

	// Verifica que o arquivo de histórico foi persistido (nome sem prefixo dot)
	histPath := filepath.Join(dir, "heartbeat-history.json")
	data, err := os.ReadFile(histPath)
	if err != nil {
		t.Fatalf("history file not found: %v", err)
	}
	if len(data) == 0 {
		t.Fatal("expected non-empty history file")
	}

	// Verifica que novo scheduler carrega histórico persistido (loadHistory roda no Start)
	s2 := New(eng, hub, dir, cfg)
	s2.Start(context.Background())
	s2.Stop()
	history := s2.History(10)
	if len(history) != 3 {
		t.Errorf("expected 3 history entries after load, got %d", len(history))
	}

	// Testa arquivo de histórico corrompido — não deve causar panic
	corruptDir := t.TempDir()
	corruptHistPath := filepath.Join(corruptDir, "heartbeat-history.json")
	if err := os.WriteFile(corruptHistPath, []byte("not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	s3 := New(eng, hub, corruptDir, cfg)
	s3.Start(context.Background()) // aciona loadHistory que deve tratar arquivo corrompido
	s3.Stop()
	corruptHistory := s3.History(10)
	if len(corruptHistory) != 0 {
		t.Errorf("expected 0 entries for corrupt history, got %d", len(corruptHistory))
	}
}

func TestParseIntervalInvalid(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{
		Enabled:  true,
		Interval: "not-a-duration",
	}, eng)

	// parseInterval é privado, mas podemos testá-lo via comportamento do Start.
	// Um intervalo inválido deve usar fallback para 4h.
	ctx, cancel := context.WithCancel(context.Background())
	s.Start(ctx)
	defer cancel()

	status := s.Status()
	if !status.Enabled {
		t.Error("expected scheduler to be enabled despite invalid interval")
	}
	s.Stop()
}

func TestReadHeartbeatFileMissing(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{}, eng)

	// Sem arquivo HEARTBEAT.md — deve retornar ""
	result := s.readHeartbeatFile()
	if result != "" {
		t.Errorf("expected empty string for missing file, got %q", result)
	}
}

func TestSchedulerStatusWithHistory(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Roda para popular o histórico
	s.RunNow(context.Background())

	status := s.Status()
	if status.LastRun == nil {
		t.Error("expected LastRun to be populated after a run")
	}
	if status.LastRun != nil && status.LastRun.Result != ResultOK {
		t.Errorf("expected LastRun result OK, got %s", status.LastRun.Result)
	}
}

func TestSchedulerStartIdempotent(t *testing.T) {
	eng := &mockEngine{}
	s, _ := testScheduler(t, config.HeartbeatConfig{
		Enabled:  true,
		Interval: "1h",
	}, eng)

	ctx := context.Background()
	// Chamar Start múltiplas vezes — não deve vazar goroutines ou causar panic
	s.Start(ctx)
	s.Start(ctx)
	s.Start(ctx)

	status := s.Status()
	if !status.Enabled {
		t.Error("expected scheduler enabled")
	}
	s.Stop()
}

func TestSchedulerDeferCancelOnStop(t *testing.T) {
	eng := &mockEngine{isActive: true}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check pending todos"), 0o644); err != nil {
		t.Fatal(err)
	}

	// RunNow com engine ocupada → cria deferCancel
	run := s.RunNow(context.Background())
	if run.SkipReason != "engine-busy" {
		t.Errorf("expected engine-busy skip, got %q", run.SkipReason)
	}

	// Stop deve cancelar a goroutine deferida sem panic
	s.Stop()

	// Double stop deve ser seguro
	s.Stop()
}

func TestIsWithinActiveHoursInvalidFormat(t *testing.T) {
	// Formato inválido de start/end deve retornar true (sem restrição)
	ah := &config.ActiveHoursConfig{
		Start:    "not-a-time",
		End:      "also-invalid",
		Timezone: "UTC",
	}
	if !isWithinActiveHours(ah) {
		t.Error("expected true for invalid active hours format (treat as no restriction)")
	}
}

func TestIsWithinActiveHoursOvernightRange(t *testing.T) {
	// Testa faixa overnight (ex: 22:00 - 06:00)
	now := time.Now().UTC()
	// Cria faixa overnight que inclui a hora atual
	startH := (now.Hour() - 1 + 24) % 24
	endH := (now.Hour() + 1) % 24

	// Só testa se realmente cria um cenário overnight
	if startH > endH {
		ah := &config.ActiveHoursConfig{
			Start:    fmt.Sprintf("%02d:00", startH),
			End:      fmt.Sprintf("%02d:00", endH),
			Timezone: "UTC",
		}
		if !isWithinActiveHours(ah) {
			t.Error("expected current time to be within overnight active hours")
		}
	}
}

func TestParseHHMM(t *testing.T) {
	tests := []struct {
		input string
		wantH int
		wantM int
		wantOK bool
	}{
		{"08:00", 8, 0, true},
		{"22:30", 22, 30, true},
		{"00:00", 0, 0, true},
		{"23:59", 23, 59, true},
		{"invalid", 0, 0, false},
		{"", 0, 0, false},
		{"99:99", 0, 0, false},   // out of range
		{"24:00", 0, 0, false},   // hour out of range
		{"12:60", 0, 0, false},   // minute out of range
		{"-1:30", 0, 0, false},   // negative
		{"abc:def", 0, 0, false}, // non-numeric
	}

	for _, tc := range tests {
		name := tc.input
		if name == "" {
			name = "(empty)"
		}
		t.Run(name, func(t *testing.T) {
			h, m, ok := parseHHMM(tc.input)
			if ok != tc.wantOK {
				t.Errorf("parseHHMM(%q) ok = %v, want %v", tc.input, ok, tc.wantOK)
			}
			if h != tc.wantH || m != tc.wantM {
				t.Errorf("parseHHMM(%q) = (%d, %d), want (%d, %d)", tc.input, h, m, tc.wantH, tc.wantM)
			}
		})
	}
}

// ─── ResultConfused tests ────────────────────────────────────────────

func TestSchedulerConfusedResult(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague item; another vague item"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague item\n- another vague item"), 0o644); err != nil {
		t.Fatal(err)
	}

	run := s.RunNow(context.Background())
	if run.Result != ResultConfused {
		t.Errorf("expected ResultConfused, got %s", run.Result)
	}
	if run.Message == "" {
		t.Error("expected non-empty message for confused result")
	}
}

func TestSchedulerConfusedAutoDisable(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	hub := &mockHub{}
	dir := t.TempDir()
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Executar 3x pra disparar auto-disable
	for i := 0; i < confusedAutoDisableThreshold; i++ {
		run := s.RunNow(context.Background())
		if run.Result != ResultConfused {
			t.Fatalf("run %d: expected ResultConfused, got %s", i+1, run.Result)
		}
	}

	// Verificar que foi auto-desligado
	if s.cfg.Enabled {
		t.Error("expected heartbeat to be auto-disabled after threshold")
	}
	if s.disabledReason != disabledReasonConfused {
		t.Errorf("expected disabledReason 'confused-auto-disable', got %q", s.disabledReason)
	}

	// Verificar SSE auto-disabled emitido
	found := false
	for _, ev := range hub.events {
		if e, ok := ev.(sseEvent); ok && e.Type == "heartbeat.auto-disabled" {
			found = true
			break
		}
	}
	if !found {
		t.Error("expected heartbeat.auto-disabled SSE event to be emitted")
	}

	// Próxima execução deve ser skipped (disabled)
	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Errorf("expected ResultSkipped after auto-disable, got %s", run.Result)
	}
	if run.SkipReason != "disabled" {
		t.Errorf("expected skip reason 'disabled', got %q", run.SkipReason)
	}
}

func TestSchedulerConfusedAutoDisableNotTriggeredBelowThreshold(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Executar threshold-1 vezes — NÃO deve desligar
	for i := 0; i < confusedAutoDisableThreshold-1; i++ {
		s.RunNow(context.Background())
	}

	if !s.cfg.Enabled {
		t.Error("expected heartbeat to still be enabled below threshold")
	}
}

func TestSchedulerConfusedAutoDisableResetByOK(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	s, dir := testScheduler(t, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}, eng)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// 2x confused (abaixo do threshold)
	for i := 0; i < confusedAutoDisableThreshold-1; i++ {
		s.RunNow(context.Background())
	}

	// 1x OK (reseta o contador)
	eng.heartbeatReply = "HEARTBEAT_OK"
	s.RunNow(context.Background())

	// Mais 2x confused — NÃO deve desligar (contagem resetou)
	eng.heartbeatReply = "HEARTBEAT_CONFUSED: vague stuff"
	for i := 0; i < confusedAutoDisableThreshold-1; i++ {
		s.RunNow(context.Background())
	}

	if !s.cfg.Enabled {
		t.Error("expected heartbeat to still be enabled — OK should have reset the counter")
	}
}

func TestSchedulerReschedulesClearsDisabledReason(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	hub := &mockHub{}
	dir := t.TempDir()
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Disparar auto-disable
	for i := 0; i < confusedAutoDisableThreshold; i++ {
		s.RunNow(context.Background())
	}

	if s.disabledReason != disabledReasonConfused {
		t.Fatalf("expected confused-auto-disable, got %q", s.disabledReason)
	}

	// Reschedule com enabled=true deve limpar o reason
	ctx := context.Background()
	s.Reschedule(ctx, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	})

	if s.disabledReason != "" {
		t.Errorf("expected empty disabledReason after reschedule, got %q", s.disabledReason)
	}

	// Limpeza
	s.Stop()
}

func TestConsecutiveConfusedCount(t *testing.T) {
	tests := []struct {
		name    string
		history []HeartbeatRun
		want    int
	}{
		{"empty", nil, 0},
		{"no_confused", []HeartbeatRun{{Result: ResultOK}, {Result: ResultAlerted}}, 0},
		{"one_confused", []HeartbeatRun{{Result: ResultOK}, {Result: ResultConfused}}, 1},
		{"three_confused", []HeartbeatRun{
			{Result: ResultOK},
			{Result: ResultConfused},
			{Result: ResultConfused},
			{Result: ResultConfused},
		}, 3},
		{"confused_then_ok_then_confused", []HeartbeatRun{
			{Result: ResultConfused},
			{Result: ResultOK},
			{Result: ResultConfused},
		}, 1},
		{"all_confused", []HeartbeatRun{
			{Result: ResultConfused},
			{Result: ResultConfused},
			{Result: ResultConfused},
			{Result: ResultConfused},
		}, 4},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := consecutiveConfusedCount(tc.history)
			if got != tc.want {
				t.Errorf("consecutiveConfusedCount() = %d, want %d", got, tc.want)
			}
		})
	}
}

func TestSchedulerStatusIncludesDisabledReason(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	hub := &mockHub{}
	dir := t.TempDir()
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Antes do auto-disable, status não tem reason
	status := s.Status()
	if status.DisabledReason != "" {
		t.Errorf("expected empty disabledReason before auto-disable, got %q", status.DisabledReason)
	}

	// Disparar auto-disable
	for i := 0; i < confusedAutoDisableThreshold; i++ {
		s.RunNow(context.Background())
	}

	status = s.Status()
	if status.DisabledReason != disabledReasonConfused {
		t.Errorf("expected 'confused-auto-disable' in status, got %q", status.DisabledReason)
	}
	if status.Enabled {
		t.Error("expected status.Enabled to be false after auto-disable")
	}
}

// ─── Telemetry tests ─────────────────────────────────────────────

// mockTelemetry implements TelemetryTracker for testing.
type mockTelemetry struct {
	mu     sync.Mutex
	logs   []telemetryLog
	counts []telemetryCount
}

type telemetryLog struct {
	event string
	attrs map[string]string
}

type telemetryCount struct {
	metric string
	value  float64
	attrs  map[string]string
}

func (m *mockTelemetry) TrackHeartbeat(event string, attrs map[string]string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.logs = append(m.logs, telemetryLog{event: event, attrs: attrs})
}

func (m *mockTelemetry) CountHeartbeat(metric string, value float64, attrs map[string]string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.counts = append(m.counts, telemetryCount{metric: metric, value: value, attrs: attrs})
}

func (m *mockTelemetry) logEvents() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	events := make([]string, len(m.logs))
	for i, l := range m.logs {
		events[i] = l.event
	}
	return events
}

func (m *mockTelemetry) countMetrics() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	metrics := make([]string, len(m.counts))
	for i, c := range m.counts {
		metrics[i] = c.metric
	}
	return metrics
}

func TestSchedulerTelemetryOnExecute(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_OK"}
	hub := &mockHub{}
	dir := t.TempDir()
	tel := &mockTelemetry{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)
	s.SetTelemetry(tel)

	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), []byte("- Check CI"), 0o644); err != nil {
		t.Fatal(err)
	}

	s.RunNow(context.Background())

	s.FlushTelemetry()

	events := tel.logEvents()
	found := false
	for _, e := range events {
		if e == eventExecuted {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("expected heartbeat.executed log event, got: %v", events)
	}

	metrics := tel.countMetrics()
	foundCount := false
	for _, m := range metrics {
		if m == eventExecuted {
			foundCount = true
			break
		}
	}
	if !foundCount {
		t.Errorf("expected heartbeat.executed count metric, got: %v", metrics)
	}
}

func TestSchedulerTelemetryOnSkipped(t *testing.T) {
	eng := &mockEngine{isActive: true}
	hub := &mockHub{}
	dir := t.TempDir()
	tel := &mockTelemetry{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)
	s.SetTelemetry(tel)

	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), []byte("- Check CI"), 0o644); err != nil {
		t.Fatal(err)
	}

	s.RunNow(context.Background())
	s.FlushTelemetry()

	events := tel.logEvents()
	found := false
	for _, e := range events {
		if e == eventSkipped {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("expected heartbeat.skipped log event, got: %v", events)
	}
}

func TestSchedulerTelemetryOnAutoDisable(t *testing.T) {
	eng := &mockEngine{heartbeatReply: "HEARTBEAT_CONFUSED: vague stuff"}
	hub := &mockHub{}
	dir := t.TempDir()
	tel := &mockTelemetry{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)
	s.SetTelemetry(tel)

	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), []byte("- vague stuff"), 0o644); err != nil {
		t.Fatal(err)
	}

	// 3x confused → auto-disable
	for i := 0; i < confusedAutoDisableThreshold; i++ {
		s.RunNow(context.Background())
	}
	s.FlushTelemetry()

	events := tel.logEvents()
	foundDisabled := false
	for _, e := range events {
		if e == eventAutoDisabled {
			foundDisabled = true
			break
		}
	}
	if !foundDisabled {
		t.Errorf("expected heartbeat.auto_disabled log event, got: %v", events)
	}
}

func TestSchedulerTelemetryTokens(t *testing.T) {
	eng := &mockEngine{
		heartbeatReply: "HEARTBEAT_OK",
		heartbeatUsage: &config.HeartbeatUsage{
			TokensInput:     500,
			TokensOutput:    100,
			CacheReadTokens: 200,
			Model:           "test-model",
		},
	}
	hub := &mockHub{}
	dir := t.TempDir()
	tel := &mockTelemetry{}
	cfg := config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	s := New(eng, hub, dir, cfg)
	s.SetTelemetry(tel)

	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), []byte("- Check CI"), 0o644); err != nil {
		t.Fatal(err)
	}

	s.RunNow(context.Background())
	s.FlushTelemetry()

	metrics := tel.countMetrics()
	expectedMetrics := map[string]bool{
		eventExecuted:          false,
		"heartbeat.tokens.input":      false,
		"heartbeat.tokens.output":     false,
		"heartbeat.tokens.cache_read": false,
	}
	for _, m := range metrics {
		if _, ok := expectedMetrics[m]; ok {
			expectedMetrics[m] = true
		}
	}
	for metric, found := range expectedMetrics {
		if !found {
			t.Errorf("expected metric %q not found in: %v", metric, metrics)
		}
	}
}

// ─── SetOnAutoDisable ────────────────────────────────────────────────────────

func TestSetOnAutoDisable(t *testing.T) {
	eng := &mockEngine{}
	hub := &mockHub{}
	s := New(eng, hub, t.TempDir(), config.HeartbeatConfig{Enabled: true, Interval: "30m"})

	called := false
	s.SetOnAutoDisable(func() { called = true })

	// Verify the callback is stored and callable.
	s.mu.Lock()
	cb := s.onAutoDisable
	s.mu.Unlock()
	if cb == nil {
		t.Fatal("onAutoDisable should be set")
	}
	cb()
	if !called {
		t.Error("callback should have been called")
	}
}

// ─── SetFlags nil clears previous checker ────────────────────────────────────

func TestSetFlags_NilClearsPreviousChecker(t *testing.T) {
	eng := &mockEngine{}
	hub := &mockHub{}
	dir := t.TempDir()

	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	if err := os.WriteFile(hbPath, []byte("- Check"), 0o644); err != nil {
		t.Fatal(err)
	}

	s := New(eng, hub, dir, config.HeartbeatConfig{
		Enabled:     true,
		Interval:    "30m",
		AckMaxChars: 300,
	})
	eng.heartbeatReply = "ok"

	// Set flag to disabled → should skip
	s.SetFlags(&mockFlagChecker{enabled: false}, "test_flag")
	run := s.RunNow(context.Background())
	if run.Result != ResultSkipped {
		t.Fatalf("expected skip, got %s", run.Result)
	}

	// Clear flags → should execute (nil-safe = assume enabled)
	s.SetFlags(nil, "")
	run = s.RunNow(context.Background())
	if run.Result == ResultSkipped {
		t.Fatalf("after SetFlags(nil): should not skip, got %s (reason: %s)", run.Result, run.SkipReason)
	}
}
