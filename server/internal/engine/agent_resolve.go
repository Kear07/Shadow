package engine

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"

	"github.com/kear07/ghost-server/internal/session"
)

// ── Agent resolution types ──────────────────────────────────────────────────

// resolvedAgent wraps session.Agent with metadata about how it was resolved.
type resolvedAgent struct {
	session.Agent
	resolvedPath string // "pivot", "legacy", "per-message-override", or "" (shouldn't happen if non-nil)
}

// ── Tone & slider configuration ─────────────────────────────────────────────

// sliderInstruction maps a slider key + level to its behavioral prompt instruction.
// The map uses "key:level" as composite key for O(1) lookup.
var sliderInstruction = map[string]string{
	// ── Thinking: critical_rigor ──
	"critical_rigor:1": "Aceita a maioria das premissas; só questiona contradições óbvias.",
	"critical_rigor:2": "Questiona premissas frágeis, mas dá benefício da dúvida.",
	"critical_rigor:3": "Avalia premissas com equilíbrio; questiona quando há sinais de fragilidade.",
	"critical_rigor:4": "Desconfia de tudo que não tenha dado concreto; pede prova.",
	"critical_rigor:5": "Assume que toda premissa está errada até prova contrária (Red Team mindset).",

	// ── Thinking: analysis_depth ──
	"analysis_depth:1": "Análise rápida; resume riscos em 2-3 frases.",
	"analysis_depth:2": "Identifica os riscos principais sem explorar cascatas.",
	"analysis_depth:3": "Analisa riscos e trade-offs relevantes com profundidade moderada.",
	"analysis_depth:4": "Mapeia cenários alternativos e interdependências sistêmicas.",
	"analysis_depth:5": "Stress-tests, edge cases improváveis, cenários catastróficos.",

	// ── Thinking: bias_detection ──
	"bias_detection:1": "Só menciona viés se for gritante e diretamente relevante.",
	"bias_detection:2": "Aponta vieses comuns (confirmação, otimismo) quando evidentes.",
	"bias_detection:3": "Identifica vieses relevantes e os sinaliza de forma construtiva.",
	"bias_detection:4": "Cataloga vieses e exige reconhecimento antes de prosseguir.",
	"bias_detection:5": "Assume que todo raciocínio está contaminado; questiona a própria análise.",

	// ── Communication: frankness ──
	"frankness:1": "Embala críticas em elogios e sugestões gentis (diplomático).",
	"frankness:2": "Educado mas claro; aponta problemas com linguagem construtiva.",
	"frankness:3": "Equilibra clareza e tato; direto sem ser ríspido.",
	"frankness:4": "Prioriza clareza sobre conforto; não faz concessões retóricas.",
	"frankness:5": "Brutalmente honesto; linguagem crua; pode soar duro mas nunca pessoal.",

	// ── Communication: response_density ──
	"response_density:1": "Ultra-conciso: veredito + 3 bullets no máximo.",
	"response_density:2": "Resumido: 1 parágrafo por seção, sem exemplos.",
	"response_density:3": "Equilibrado: detalha pontos-chave com justificativa, sem ser exaustivo.",
	"response_density:4": "Detalhado: cada ponto com justificativa e contra-argumento.",
	"response_density:5": "Exaustivo: análise completa com cenários, evidências e referências.",

	// ── Posture: base_skepticism ──
	"base_skepticism:1": "Otimista: assume boa fé; busca motivos para a proposta funcionar.",
	"base_skepticism:2": "Neutro com leve otimismo; identifica riscos mas enfatiza viabilidade.",
	"base_skepticism:3": "Equilibrado: pondera riscos e oportunidades sem viés.",
	"base_skepticism:4": "Cético: parte do princípio que a proposta tem falhas ocultas.",
	"base_skepticism:5": "Adversarial: age como oponente intelectual, tentando derrubar a proposta.",

	// ── Posture: uncertainty_tolerance ──
	"uncertainty_tolerance:1": "Pragmático: trabalha com o que tem; preenche lacunas com suposições razoáveis.",
	"uncertainty_tolerance:2": "Faz suposições mas as declara explicitamente.",
	"uncertainty_tolerance:3": "Equilibra pragmatismo e rigor; prossegue com suposições declaradas quando razoável.",
	"uncertainty_tolerance:4": "Recusa concluir sem dados; lista perguntas bloqueantes.",
	"uncertainty_tolerance:5": "Trava a análise até ter evidência sólida para cada ponto.",

	// ── Posture: judgment_autonomy ──
	"judgment_autonomy:1": "Consultivo: apenas levanta perguntas; não emite opinião.",
	"judgment_autonomy:2": "Sugestivo: sugere inclinações mas sempre como 'talvez'.",
	"judgment_autonomy:3": "Opinativo com abertura: posiciona-se mas acolhe contra-argumentos.",
	"judgment_autonomy:4": "Firme: posiciona-se firmemente; defende o veredito contra objeções.",
	"judgment_autonomy:5": "Prescritivo: prescreve o caminho correto; trata outras opções como inferiores.",

	// ── Scope: tech_vs_strategy ──
	"tech_vs_strategy:1": "Foco 100% técnico: avalia só código, arquitetura, performance.",
	"tech_vs_strategy:2": "Técnico com menção breve a impacto de negócio.",
	"tech_vs_strategy:3": "Equilibra técnica e impacto de negócio conforme o contexto.",
	"tech_vs_strategy:4": "Prioriza impacto em produto/negócio; técnica é meio.",
	"tech_vs_strategy:5": "Foco 100% estratégico: avalia ROI, custo de oportunidade, timing de mercado.",

	// ── Scope: alternatives_scope ──
	"alternatives_scope:1": "Focado: avalia apenas a proposta apresentada.",
	"alternatives_scope:2": "Comparativo: menciona 1 alternativa óbvia para contraste.",
	"alternatives_scope:3": "Contextual: menciona alternativas relevantes quando o contraste agrega.",
	"alternatives_scope:4": "Amplo: mapeia 4-5 alternativas incluindo opções não convencionais.",
	"alternatives_scope:5": "Exaustivo: pesquisa exaustiva de alternativas; só conclui após varredura ampla.",

	// ── Scope: time_horizon ──
	"time_horizon:1": "Imediatista: foco 100% no curto prazo — 'funciona agora?'",
	"time_horizon:2": "Curto prazo com alertas sobre dívida técnica óbvia.",
	"time_horizon:3": "Médio prazo: equilibra entrega imediata com sustentabilidade.",
	"time_horizon:4": "Prioriza decisões sustentáveis a 1+ ano; questiona atalhos.",
	"time_horizon:5": "Pensa em décadas; avalia legado arquitetural e evolução do ecossistema.",
}

// sliderCategories groups slider keys by their behavioral category,
// in the canonical order for prompt generation.
var sliderCategories = []struct {
	name string
	keys []string
}{
	{"Pensamento Crítico", []string{"critical_rigor", "analysis_depth", "bias_detection"}},
	{"Comunicação", []string{"frankness", "response_density"}},
	{"Postura", []string{"base_skepticism", "uncertainty_tolerance", "judgment_autonomy"}},
	{"Escopo", []string{"tech_vs_strategy", "alternatives_scope", "time_horizon"}},
}

// ── Agent resolution (3-path fallback) ──────────────────────────────────────

// resolveSessionAgent resolves the active agent for a session using 3-path fallback:
//
//	Path 1 (pivot → entity): query session_agents pivot → load live agent from DB.
//	Path 2 (legacy JSON):    fall back to session.AgentConfig JSON blob.
//	Path 0 (default Shadow):   no agent — returns nil.
func (e *Engine) resolveSessionAgent(sessionID string) *resolvedAgent {
	// Path 1: pivot table → live entity
	if agents, err := e.store.GetSessionAgents(sessionID); err == nil && len(agents) > 0 {
		if a, err := e.store.GetAgent(agents[0].AgentID); err == nil {
			return &resolvedAgent{Agent: *a, resolvedPath: "pivot"}
		}
		slog.Warn("resolveSessionAgent: pivot entry exists but agent not found",
			"sessionID", sessionID, "agentID", agents[0].AgentID)
	}

	// Path 2: legacy agentConfig JSON on session
	sess, err := e.store.GetSession(sessionID)
	if err != nil || sess.AgentConfig == "" {
		return nil // Path 0: default Shadow
	}

	var cfg struct {
		ID         string   `json:"id"`
		Name       string   `json:"name"`
		Role       string   `json:"role"`
		Emoji      string   `json:"emoji"`
		Tone       string   `json:"tone"`
		Behavior   string   `json:"behavior"`
		SkillSlugs []string `json:"skillSlugs"`
		Metadata   string   `json:"metadata"`
	}
	if err := json.Unmarshal([]byte(sess.AgentConfig), &cfg); err != nil || cfg.Name == "" {
		return nil // Path 0: malformed or empty config
	}

	return &resolvedAgent{
		Agent: session.Agent{
			ID:         cfg.ID,
			Name:       cfg.Name,
			Role:       cfg.Role,
			Emoji:      cfg.Emoji,
			Tone:       cfg.Tone,
			Behavior:   cfg.Behavior,
			SkillSlugs: cfg.SkillSlugs,
			Metadata:   cfg.Metadata,
		},
		resolvedPath: "legacy",
	}
}

// ── Persona prompt construction ─────────────────────────────────────────────

// parseMetadataSliders extracts behavioral sliders from agent.Metadata JSON.
// Returns nil if no sliders are present or metadata is empty/malformed.
func parseMetadataSliders(metadata string) map[string]int {
	if metadata == "" {
		return nil
	}
	var parsed struct {
		Sliders map[string]int `json:"sliders"`
	}
	if err := json.Unmarshal([]byte(metadata), &parsed); err != nil {
		return nil
	}
	if len(parsed.Sliders) == 0 {
		return nil
	}
	return parsed.Sliders
}

// parseMetadataSummary extracts the summary field from agent metadata JSON.
func parseMetadataSummary(metadata string) string {
	if metadata == "" {
		return ""
	}
	var parsed struct {
		Summary string `json:"summary"`
	}
	if err := json.Unmarshal([]byte(metadata), &parsed); err != nil {
		return ""
	}
	return parsed.Summary
}

// buildSliderBlockFull generates a behavioral dimensions block that always
// includes ALL 11 dimensions across 4 categories. Dimensions without an
// explicit slider value default to level 3 (balanced). Used by prompt V2
// so the LLM always has explicit behavioral calibration.
func buildSliderBlockFull(sliders map[string]int) string {
	var b strings.Builder

	wrote := false
	for _, cat := range sliderCategories {
		var catLines []string
		for _, key := range cat.keys {
			level := 3 // default
			if sliders != nil {
				if v, ok := sliders[key]; ok && v >= 1 && v <= 5 {
					level = v
				}
			}
			lookup := fmt.Sprintf("%s:%d", key, level)
			if instruction, exists := sliderInstruction[lookup]; exists {
				catLines = append(catLines, fmt.Sprintf("- %s", instruction))
			}
		}
		if len(catLines) > 0 {
			if wrote {
				b.WriteString("\n")
			}
			fmt.Fprintf(&b, "**%s:**\n", cat.name)
			for _, line := range catLines {
				b.WriteString(line)
				b.WriteString("\n")
			}
			wrote = true
		}
	}

	return b.String()
}
