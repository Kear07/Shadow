// Package tool fornece o verificador de segurança do bash que intercepta
// comandos destrutivos antes da execução.
//
// Arquitetura: sistema de hard-block em 2 camadas:
//   - Hard-blocks built-in (sempre ativos, imutáveis)
//   - Hard-blocks remotos (configuráveis, sempre ativos, apenas adição)
//
// Soft-blocks (ask/allow) foram intencionalmente excluídos desta PR —
// serão adicionados em uma PR futura com UX completa (SSE, endpoint, componente).
//
// O motor de matching é uma função pura — sem I/O, sem side effects.
// Patterns são pré-compilados e trocados atomicamente quando atualizados.
package tool

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// ── Ações ──────────────────────────────────────────────────────────────────

const (
	ActionBlock = "block"
)

// ── Severidade / Origem ──────────────────────────────────────────────────

const (
	SeverityHard = "hard"

	SourceBuiltin     = "builtin"
	SourceRemoteHard = "remote-hard" // was "houston-hard", kept for compatibility
)

// ── Tipos ──────────────────────────────────────────────────────────────────

// SafetyVerdict é o resultado da verificação de um comando contra os patterns de segurança.
type SafetyVerdict struct {
	Blocked   bool   `json:"blocked"`
	Reason    string `json:"reason"`
	PatternID string `json:"patternId"`
	Severity  string `json:"severity"` // "hard"
	Source    string `json:"source"`   // "builtin" | "remote-hard"
	Action    string `json:"action"`   // "block"
}

// PatternDef é a definição de um pattern de segurança (antes da compilação).
type PatternDef struct {
	ID      string `json:"id"`
	Pattern string `json:"pattern"`
	Reason  string `json:"reason"`
}

// CompiledPattern é um regex pré-compilado com metadados.
type CompiledPattern struct {
	ID       string
	Regex    *regexp.Regexp
	Reason   string
	Action   string // sempre "block" para hard-blocks
	Severity string // sempre "hard"
	Source   string // "builtin" | "remote-hard"
}

// CompiledPatterns contém todos os patterns compilados, agrupados por camada.
type CompiledPatterns struct {
	HardBuiltin []CompiledPattern
	HardRemote  []CompiledPattern
}

// RemoteConfig é o payload JSON para configuração remota de bloqueios bash.
type RemoteConfig struct {
	HardBlockPatterns []PatternDef `json:"hard_block_patterns"`
}

// ── Hard-block patterns (built-in, imutáveis) ─────────────────────────────

var hardBlockBuiltinDefs = []PatternDef{
	{
		ID:      "rm_rf_root",
		Pattern: `\brm\s+(-[a-zA-Z]*r[a-zA-Z]*\s+)*(\/|~\/?)\s*$`,
		Reason:  "Remoção recursiva do diretório raiz ou home",
	},
	{
		ID:      "rm_rf_home_var",
		Pattern: `\brm\s+(-[a-zA-Z]*r[a-zA-Z]*\s+)*\$HOME`,
		Reason:  "Remoção recursiva do home via variável $HOME",
	},
	{
		ID:      "fork_bomb",
		Pattern: `:\(\)\s*\{.*:\|:.*\}`,
		Reason:  "Fork bomb",
	},
	{
		ID:      "dev_sda_write",
		Pattern: `>\s*/dev/sd[a-z]`,
		Reason:  "Escrita direta em dispositivo de bloco",
	},
	{
		ID:      "dev_zero_redirect",
		Pattern: `/dev/(zero|urandom).*>\s*/dev/`,
		Reason:  "Redirecionamento de /dev/zero ou /dev/urandom para dispositivo",
	},
	{
		ID:      "mkfs",
		Pattern: `\bmkfs\b`,
		Reason:  "Formatação de filesystem",
	},
	{
		ID:      "dd_of_dev",
		Pattern: `\bdd\b.*\bof=/dev/`,
		Reason:  "dd escrevendo em dispositivo",
	},
	{
		ID:      "find_delete",
		Pattern: `\bfind\b.*\s-delete\b`,
		Reason:  "find com flag -delete (deleção recursiva de arquivos)",
	},
	{
		ID:      "find_exec_rm",
		Pattern: `\bfind\b.*-exec\s+rm\b`,
		Reason:  "find com -exec rm (deleção recursiva de arquivos)",
	},
	{
		ID:      "peass_ng",
		Pattern: `(?i)(peass-ng|winpeas|linpeas|linenum|linux-exploit-suggester)`,
		Reason:  "Toolkit de escalação de privilégio / pentesting (PEASS-ng)",
	},
}

// ── Regex pré-compilados ──────────────────────────────────────────────────

// whitespaceNormalizer colapsa múltiplos espaços/tabs em um único espaço.
// Pré-compilado para evitar recompilação a cada chamada de normalizeCommand.
var whitespaceNormalizer = regexp.MustCompile(`\s+`)

// subcommandSplitter separa em ;, &&, ||, e | (simples mas cobre a maioria dos patterns de LLM).
var subcommandSplitter = regexp.MustCompile(`\s*(?:&&|\|\||[;|])\s*`)

// ── Função de matching pura ───────────────────────────────────────────────

// CheckCommand verifica um comando contra os patterns compilados.
// Ordem de avaliação: hard-builtin → hard-remote. Primeiro match vence dentro de cada camada.
//
// Primeiro verifica o comando COMPLETO normalizado (captura patterns que cruzam subcomandos,
// como fork bombs e curl|bash). Depois separa em subcomandos e verifica cada segmento.
func CheckCommand(cmd string, patterns *CompiledPatterns) *SafetyVerdict {
	if patterns == nil {
		return nil
	}

	normalized := normalizeCommand(cmd)
	if normalized == "" {
		return nil
	}

	// Fase 1: Verifica o comando COMPLETO (captura patterns que cruzam separadores como :|:)
	if v := checkSingle(normalized, patterns); v != nil {
		return v
	}

	// Fase 2: Separa em subcomandos e verifica cada segmento individualmente
	segments := splitSubcommands(normalized)
	if len(segments) <= 1 {
		return nil // já verificado como comando completo
	}

	for _, segment := range segments {
		segment = strings.TrimSpace(segment)
		if segment == "" {
			continue
		}
		if v := checkSingle(segment, patterns); v != nil {
			return v
		}
	}

	return nil // sem match, comando permitido
}

// checkSingle verifica uma string de comando contra todas as camadas de patterns.
func checkSingle(cmd string, patterns *CompiledPatterns) *SafetyVerdict {
	// Camada 1: hard-blocks built-in (sempre ativos)
	if v := matchPatterns(cmd, patterns.HardBuiltin); v != nil {
		return v
	}

	// Camada 2: hard-blocks remotos (sempre ativos)
	if v := matchPatterns(cmd, patterns.HardRemote); v != nil {
		return v
	}

	return nil
}

// matchPatterns executa um segmento de comando contra uma lista de patterns compilados.
// Retorna o primeiro match como SafetyVerdict, ou nil.
//
// Nota sobre âncoras: os patterns usam \b (word boundary) como âncora semântica
// em vez de ^ e $. Isso é intencional — queremos detectar comandos destrutivos
// em qualquer posição do segmento (ex: "VAR=1 rm -rf /" ou "sudo rm -rf /").
// O \b garante que "rm" não dê match em "terraform" ou "inform".
func matchPatterns(segment string, patterns []CompiledPattern) *SafetyVerdict {
	for _, p := range patterns {
		if p.Regex.MatchString(segment) {
			return &SafetyVerdict{
				Blocked:   true, // hard-blocks são sempre bloqueados
				Reason:    p.Reason,
				PatternID: p.ID,
				Severity:  p.Severity,
				Source:    p.Source,
				Action:    ActionBlock,
			}
		}
	}
	return nil
}

// normalizeCommand colapsa whitespace e faz trim do comando.
func normalizeCommand(cmd string) string {
	return strings.TrimSpace(whitespaceNormalizer.ReplaceAllString(cmd, " "))
}

// splitSubcommands separa uma string de comando em subcomandos por ;, &&, ||, |.
func splitSubcommands(cmd string) []string {
	return subcommandSplitter.Split(cmd, -1)
}

// ── Compilação ────────────────────────────────────────────────────────────

// CompilePatterns compila todas as definições de patterns em um CompiledPatterns.
// Regexes inválidas são logadas e ignoradas (nunca panic).
func CompilePatterns(remoteCfg *RemoteConfig) *CompiledPatterns {
	cp := &CompiledPatterns{}

	// 1. Hard-blocks built-in
	cp.HardBuiltin = compileList(hardBlockBuiltinDefs, SeverityHard, SourceBuiltin)

	// Monta set de IDs built-in para detecção de colisão
	builtinIDs := make(map[string]bool, len(cp.HardBuiltin))
	for _, p := range cp.HardBuiltin {
		builtinIDs[p.ID] = true
	}

	// 2. Hard-blocks remotos (apenas adição, ignora colisões com built-in)
	if remoteCfg != nil {
		var filtered []PatternDef
		for _, pd := range remoteCfg.HardBlockPatterns {
			if builtinIDs[pd.ID] {
				slog.Warn("bash-safety: ID de hard-block remoto colide com built-in, ignorando",
					"id", pd.ID)
				continue
			}
			filtered = append(filtered, pd)
		}
		cp.HardRemote = compileList(filtered, SeverityHard, SourceRemoteHard)
	}

	return cp
}

// compileList compila uma slice de PatternDefs em CompiledPatterns.
func compileList(defs []PatternDef, severity, source string) []CompiledPattern {
	result := make([]CompiledPattern, 0, len(defs))
	for _, pd := range defs {
		compiled := compileOne(pd, severity, source)
		if compiled != nil {
			result = append(result, *compiled)
		}
	}
	return result
}

// compileOne compila um único PatternDef. Retorna nil se o regex for inválido.
func compileOne(pd PatternDef, severity, source string) *CompiledPattern {
	// Rejeita patterns excessivamente amplos
	trimmed := strings.TrimSpace(pd.Pattern)
	if trimmed == "" || trimmed == ".*" || trimmed == ".+" || trimmed == "^$" {
		slog.Error("bash-safety: rejeitando pattern excessivamente amplo",
			"id", pd.ID, "pattern", pd.Pattern)
		return nil
	}

	re, err := regexp.Compile(pd.Pattern)
	if err != nil {
		slog.Error("bash-safety: regex inválida, ignorando pattern",
			"id", pd.ID, "pattern", pd.Pattern, "err", err)
		return nil
	}

	return &CompiledPattern{
		ID:       pd.ID,
		Regex:    re,
		Reason:   pd.Reason,
		Action:   ActionBlock,
		Severity: severity,
		Source:   source,
	}
}

// ── Parsing de remote config ──────────────────────────────────────────────

const maxRemoteConfigSize = 100 * 1024 // 100KB

// ParseRemoteConfig parseia o payload JSON da flag Houston para config de segurança do bash.
// Retorna (nil, nil) se o payload estiver vazio ("", "false", "null").
// Retorna (nil, error) se o payload for inválido ou exceder o tamanho máximo.
func ParseRemoteConfig(raw string) (*RemoteConfig, error) {
	if raw == "" || raw == "false" || raw == "null" {
		return nil, nil
	}

	if len(raw) > maxRemoteConfigSize {
		return nil, fmt.Errorf("bash-safety: config remota muito grande (%d bytes, máx %d)", len(raw), maxRemoteConfigSize)
	}

	var cfg RemoteConfig
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return nil, fmt.Errorf("bash-safety: JSON inválido: %w", err)
	}

	return &cfg, nil
}

// ── SafetyChecker (wrapper stateful com swap atômico) ──────────────────────

// SafetyChecker é o wrapper stateful que mantém patterns compilados e
// suporta swap atômico quando Houston atualiza.
//
// O refresh é "preguiçoso": a cada Check(), compara o valor atual da flag
// com o último valor usado na compilação. Se mudou, recompila antes de verificar.
// Isso garante que atualizações do Houston surtem efeito sem precisar de callback.
type SafetyChecker struct {
	compiled   atomic.Value // *CompiledPatterns
	flagReader flags.FlagReader
	telemetry  atomic.Pointer[telemetry.Collector] // nil-safe: metrics emitted only when set
	lastRaw    string                              // last raw flag value used for compilation
	mu         sync.Mutex                          // guards lastRaw and recompilation
}

// NewSafetyChecker creates a new SafetyChecker with initial compilation.
func NewSafetyChecker(fr flags.FlagReader) *SafetyChecker {
	sc := &SafetyChecker{
		flagReader: fr,
	}

	// Initial compilation with whatever Houston has cached
	sc.Refresh()

	return sc
}

// SetTelemetry attaches the telemetry collector for metrics emission.
// Safe to call after construction (the collector may not be ready at New time).
func (sc *SafetyChecker) SetTelemetry(tc *telemetry.Collector) {
	sc.telemetry.Store(tc)
}

// Refresh recarrega a config remota do Houston e recompila os patterns.
// Seguro para uso concorrente (swap atômico).
func (sc *SafetyChecker) Refresh() {
	raw := ""
	if sc.flagReader != nil {
		raw = sc.flagReader.StringValue(flags.FlagBashSafetyConfig)
	}

	remoteCfg, err := ParseRemoteConfig(raw)
	if err != nil {
		slog.Error("bash-safety: falha ao parsear config remota, usando fallback", "err", err)
		remoteCfg = nil
	}

	compiled := CompilePatterns(remoteCfg)
	sc.compiled.Store(compiled)

	sc.mu.Lock()
	sc.lastRaw = raw
	sc.mu.Unlock()

	hardCount := len(compiled.HardBuiltin) + len(compiled.HardRemote)
	slog.Info("bash-safety: patterns compilados",
		"hard_builtin", len(compiled.HardBuiltin),
		"hard_remote", len(compiled.HardRemote),
		"total", hardCount,
	)

	// Telemetria: registra refresh de patterns (recompilação por config remota)
	if tc := sc.telemetry.Load(); tc != nil {
		attrs := map[string]string{
			"hard_builtin": fmt.Sprintf("%d", len(compiled.HardBuiltin)),
			"hard_remote":  fmt.Sprintf("%d", len(compiled.HardRemote)),
			"total":        fmt.Sprintf("%d", hardCount),
		}
		tc.TrackLog(telemetry.LogEvent{
			Message:    telemetry.EventBashSafetyRefresh,
			Severity:   telemetry.SeverityInfo,
			Module:     "tool.bash_safety",
			Attributes: attrs,
		})
	}
}

// refreshIfChanged verifica se a flag do Houston mudou desde a última compilação.
// Se mudou, recompila os patterns antes de retornar.
func (sc *SafetyChecker) refreshIfChanged() {
	if sc.flagReader == nil {
		return
	}

	raw := sc.flagReader.StringValue(flags.FlagBashSafetyConfig)

	sc.mu.Lock()
	changed := raw != sc.lastRaw
	sc.mu.Unlock()

	if changed {
		slog.Info("bash-safety: config remota mudou, recompilando patterns")
		sc.Refresh()
	}
}

// Check avalia um comando contra todos os hard-block patterns.
// Hard-blocks rodam SEMPRE — não há gating por feature flag.
// Faz refresh preguiçoso se a config remota do Houston mudou.
func (sc *SafetyChecker) Check(cmd string) *SafetyVerdict {
	// Refresh preguiçoso: recompila se Houston atualizou a flag
	sc.refreshIfChanged()

	patterns, ok := sc.compiled.Load().(*CompiledPatterns)
	if !ok || patterns == nil {
		// Nenhum pattern compilado ainda — fail open (permite)
		return nil
	}

	verdict := CheckCommand(cmd, patterns)

	// Telemetry: record check and block events
	if tc := sc.telemetry.Load(); tc != nil {
		if verdict != nil && verdict.Blocked {
			attrs := map[string]string{
				"pattern_id": verdict.PatternID,
				"source":     verdict.Source,
				"severity":   verdict.Severity,
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventBashSafetyBlocked,
				Severity:   telemetry.SeverityWarn,
				Module:     "tool.bash_safety",
				Attributes: attrs,
			})
			tc.Count("bash.safety.blocked", 1, attrs)
		}
		// Contador geral: cada verificação conta, seja permitida ou bloqueada
		result := "allowed"
		if verdict != nil && verdict.Blocked {
			result = "blocked"
		}
		tc.Count("bash.safety.checked", 1, map[string]string{"result": result})
	}

	return verdict
}

// GetPatterns retorna os patterns compilados atuais (para debugging/API).
func (sc *SafetyChecker) GetPatterns() *CompiledPatterns {
	patterns, ok := sc.compiled.Load().(*CompiledPatterns)
	if !ok {
		return nil
	}
	return patterns
}
