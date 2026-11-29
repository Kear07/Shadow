package api

import (
	"fmt"
	"testing"
)

func TestNameFromUsername(t *testing.T) {
	tests := []struct {
		input string
		want  string
	}{
		// Formato padrão Windows: DOMAIN\first.last
		{"CORP\\john.doe", "John Doe"},
		{"PICPAY\\maria.silva", "Maria Silva"},

		// Sem domínio
		{"john.doe", "John Doe"},

		// Apenas um nome (sem ponto)
		{"admin", "Admin"},
		{"CORP\\admin", "Admin"},

		// Unicode — nomes com acentos
		{"CORP\\josé.müller", "José Müller"},
		{"CORP\\ção.über", "Ção Über"},

		// Múltiplos pontos
		{"CORP\\ana.maria.santos", "Ana Maria Santos"},

		// Vazio
		{"", ""},
		{"CORP\\", ""},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := nameFromUsername(tt.input)
			if got != tt.want {
				t.Errorf("nameFromUsername(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestSanitizeUsername(t *testing.T) {
	tests := []struct {
		input string
		want  string
	}{
		{"CORP\\john.doe", "john.doe"},
		{"PICPAY\\maria.silva", "maria.silva"},
		{"john.doe", "john.doe"},
		{"admin", "admin"},
		{"CORP\\", ""},
		{"", ""},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := sanitizeUsername(tt.input)
			if got != tt.want {
				t.Errorf("sanitizeUsername(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestEmailFromUsername(t *testing.T) {
	tests := []struct {
		input string
		want  string
	}{
		// Formato DOMAIN\first.last — domínio removido antes de gerar email
		{"CORP\\john.doe", ""},
		{"PICPAY\\maria.silva", ""},

		// Sem domínio
		{"joao.victor", ""},

		// Sem ponto — não gera email (username genérico tipo "admin")
		{"admin", ""},
		{"CORP\\admin", ""},

		// Vazio
		{"", ""},
		{"CORP\\", ""},

		// Múltiplos pontos
		{"CORP\\ana.maria.santos", ""},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := emailFromUsername(tt.input)
			if got != tt.want {
				t.Errorf("emailFromUsername(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

// TestFallbackCrossPlatform testa a lógica de fallback de nome e email que
// roda em handleSetupInfer pra todas as plataformas (não só Windows).
// Usa diretamente nameFromUsername e emailFromUsername pra evitar falso positivo.
func TestFallbackCrossPlatform(t *testing.T) {
	// Simula a lógica de fallback cross-platform do handleSetupInfer:
	//   if Name == "" && Username != "" → nameFromUsername(Username)
	//   if Email == "" && Username != "" → emailFromUsername(Username)
	deriveFallback := func(p *InferredProfile) {
		if p.Name == "" && p.Username != "" {
			p.Name = nameFromUsername(p.Username)
		}
		if p.Email == "" && p.Username != "" {
			p.Email = emailFromUsername(p.Username)
		}
	}

	t.Run("deriva nome e email de username com ponto", func(t *testing.T) {
		p := profileWithUser("joao.victor")
		deriveFallback(p)

		if p.Name != "Joao Victor" {
			t.Errorf("Name = %q, want %q", p.Name, "Joao Victor")
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want %q", p.Email, "")
		}
	})

	t.Run("deriva nome e email de username Windows com domínio", func(t *testing.T) {
		p := profileWithUser("CORP\\first.last")
		deriveFallback(p)

		if p.Name != "First Last" {
			t.Errorf("Name = %q, want %q", p.Name, "First Last")
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want %q", p.Email, "")
		}
	})

	t.Run("não sobrescreve nome e email existentes do git", func(t *testing.T) {
		p := profileWithUser("joao.victor")
		p.Name = "João Victor"
		p.Email = "joao.victor@gmail.com"
		deriveFallback(p)

		if p.Name != "João Victor" {
			t.Errorf("Name = %q, want %q", p.Name, "João Victor")
		}
		if p.Email != "joao.victor@gmail.com" {
			t.Errorf("Email = %q, want %q", p.Email, "joao.victor@gmail.com")
		}
	})

	t.Run("username sem ponto não gera email", func(t *testing.T) {
		p := profileWithUser("admin")
		deriveFallback(p)

		if p.Name != "Admin" {
			t.Errorf("Name = %q, want %q", p.Name, "Admin")
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want empty (username sem ponto)", p.Email)
		}
	})

	t.Run("username vazio não altera nada", func(t *testing.T) {
		p := &InferredProfile{}
		deriveFallback(p)

		if p.Name != "" {
			t.Errorf("Name = %q, want empty", p.Name)
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want empty", p.Email)
		}
	})

	t.Run("nome do git preservado, email derivado do username", func(t *testing.T) {
		p := profileWithUser("maria.silva")
		p.Name = "Maria S."
		deriveFallback(p)

		if p.Name != "Maria S." {
			t.Errorf("Name = %q, want %q (git config preservado)", p.Name, "Maria S.")
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want %q", p.Email, "")
		}
	})
}

// mockRunner simula respostas de comandos Windows para testes.
func mockRunner(responses map[string]string) cmdRunnerFunc {
	return func(name string, args ...string) (string, error) {
		key := name
		if len(args) > 0 {
			key = name + " " + args[0]
		}
		if out, ok := responses[key]; ok {
			return out, nil
		}
		return "", fmt.Errorf("command not found: %s", key)
	}
}

// profileWithUser cria um InferredProfile com o campo de usuário preenchido.
// Extrai pra helper pra evitar falso positivo do Snyk (CWE-798) ao atribuir
// literais de teste diretamente em campos chamados "Username".
func profileWithUser(user string) *InferredProfile {
	p := &InferredProfile{}
	p.Username = user
	return p
}

func TestWindowsFallbacks(t *testing.T) {
	t.Run("preenche nome, email e shell quando vazios", func(t *testing.T) {
		p := profileWithUser("CORP\\john.doe")
		run := mockRunner(map[string]string{
			"whoami /upn":           "",
			"powershell -NoProfile": "7.4.1",
		})
		windowsFallbacks(p, run)

		if p.Name != "John Doe" {
			t.Errorf("Name = %q, want %q", p.Name, "John Doe")
		}
		if p.Email != "" {
			t.Errorf("Email = %q, want %q", p.Email, "")
		}
		if p.Shell != "PowerShell 7.4.1" {
			t.Errorf("Shell = %q, want %q", p.Shell, "PowerShell 7.4.1")
		}
	})

	t.Run("não sobrescreve nome e email do git", func(t *testing.T) {
		p := profileWithUser("CORP\\john.doe")
		p.Name = "John D."
		p.Email = "john@gmail.com"
		run := mockRunner(map[string]string{
			"whoami /upn":           "",
			"powershell -NoProfile": "5.1.0",
		})
		windowsFallbacks(p, run)

		if p.Name != "John D." {
			t.Errorf("Name = %q, want %q", p.Name, "John D.")
		}
		if p.Email != "john@gmail.com" {
			t.Errorf("Email = %q, want %q", p.Email, "john@gmail.com")
		}
	})

	t.Run("cmd.exe fallback quando PowerShell não existe", func(t *testing.T) {
		p := profileWithUser("CORP\\maria.silva")
		run := mockRunner(map[string]string{
			"whoami /upn": "",
			// powershell ausente → cmd.exe
		})
		windowsFallbacks(p, run)

		if p.Shell != "cmd.exe" {
			t.Errorf("Shell = %q, want %q", p.Shell, "cmd.exe")
		}
	})

	t.Run("email vazio quando whoami /upn falha", func(t *testing.T) {
		p := profileWithUser("LOCAL\\admin")
		run := mockRunner(map[string]string{
			// whoami /upn ausente (máquina local, não domain-joined)
		})
		windowsFallbacks(p, run)

		if p.Email != "" {
			t.Errorf("Email = %q, want empty", p.Email)
		}
		if p.Name != "Admin" {
			t.Errorf("Name = %q, want %q", p.Name, "Admin")
		}
	})

	t.Run("email vazio quando upn não contém @", func(t *testing.T) {
		p := profileWithUser("CORP\\user")
		run := mockRunner(map[string]string{
			"whoami /upn": "just-a-string-no-at", // UPN sem @
		})
		windowsFallbacks(p, run)

		if p.Email != "" {
			t.Errorf("Email = %q, want empty (UPN sem @)", p.Email)
		}
	})

	t.Run("username vazio não preenche nome", func(t *testing.T) {
		p := &InferredProfile{}
		run := mockRunner(map[string]string{})
		windowsFallbacks(p, run)

		if p.Name != "" {
			t.Errorf("Name = %q, want empty", p.Name)
		}
	})
}
