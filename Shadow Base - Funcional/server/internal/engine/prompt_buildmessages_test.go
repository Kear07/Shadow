package engine

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// buildMessages — agentID override (linhas 70-89 de prompt.go)
// ---------------------------------------------------------------------------

func TestBuildMessages_SemOverride_UsaAgenteDefault(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-no-override"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// User message
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	msgs := eng.buildMessages(sessID, "")

	// Should have system + user = 2 messages
	if len(msgs) != 2 {
		t.Fatalf("esperava 2 mensagens, recebeu %d", len(msgs))
	}
	if msgs[0].Role != "system" {
		t.Errorf("primeira mensagem deveria ser system, recebeu %q", msgs[0].Role)
	}
	if msgs[1].Role != "user" {
		t.Errorf("segunda mensagem deveria ser user, recebeu %q", msgs[1].Role)
	}
}

func TestBuildMessages_OverrideValido_UsaAgenteDoOverride(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-override-valid"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Create an agent in DB
	agent := &session.Agent{
		ID:       "agent-override-1",
		Name:     "Agente Especial",
		Role:     "especialista",
		Behavior: "Comportamento customizado do agente especial",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	msgs := eng.buildMessages(sessID, "", "agent-override-1")

	if len(msgs) < 1 {
		t.Fatal("esperava ao menos 1 mensagem (system)")
	}
	// System prompt should contain the agent persona
	sysPrompt := msgs[0].Content
	if !strings.Contains(sysPrompt, "Agente Especial") {
		t.Error("system prompt deveria conter o nome do agente do override")
	}
}

func TestBuildMessages_OverrideInvalido_FazFallbackProAgenteDefault(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-override-invalid"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Pass a non-existent agent ID — should not panic, should fallback
	msgs := eng.buildMessages(sessID, "", "non-existent-agent-id")

	if len(msgs) < 2 {
		t.Fatalf("esperava ao menos 2 mensagens (system + user), recebeu %d", len(msgs))
	}
	// Should still work — system prompt without the non-existent agent
	if msgs[0].Role != "system" {
		t.Errorf("primeira mensagem deveria ser system, recebeu %q", msgs[0].Role)
	}
}

func TestBuildMessages_OverrideVazio_EquivaleASemOverride(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-override-empty"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Explicit empty string override — same as no override
	msgs := eng.buildMessages(sessID, "", "")

	if len(msgs) < 2 {
		t.Fatalf("esperava ao menos 2 mensagens, recebeu %d", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// buildMessages — atribuição de pm.Name em mensagens assistant (linhas 330-340)
// ---------------------------------------------------------------------------

func TestBuildMessages_AssistantComAgentID_AtribuiNome(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-agent-name"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Create agent
	agent := &session.Agent{
		ID:   "agent-namer",
		Name: "Bot Nomeado",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// User message
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Assistant message WITH AgentID
	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant", AgentID: "agent-namer"})
	store.AddPart(&session.Part{ID: "pa1", MessageID: "a1", SessionID: sessID, Type: "text", Text: "resposta do bot"})

	msgs := eng.buildMessages(sessID, "")

	// Find assistant message
	var assistantMsg *struct {
		Name    string
		Content string
	}
	for _, m := range msgs {
		if m.Role == "assistant" {
			assistantMsg = &struct {
				Name    string
				Content string
			}{Name: m.Name, Content: m.Content}
			break
		}
	}

	if assistantMsg == nil {
		t.Fatal("não encontrou mensagem assistant")
	}
	if assistantMsg.Name != "Bot Nomeado" {
		t.Errorf("esperava Name='Bot Nomeado', recebeu %q", assistantMsg.Name)
	}
}

func TestBuildMessages_AssistantSemAgentID_NomeVazio(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-no-agent-id"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// User message
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Assistant message WITHOUT AgentID
	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant"})
	store.AddPart(&session.Part{ID: "pa1", MessageID: "a1", SessionID: sessID, Type: "text", Text: "resposta sem agente"})

	msgs := eng.buildMessages(sessID, "")

	for _, m := range msgs {
		if m.Role == "assistant" {
			if m.Name != "" {
				t.Errorf("esperava Name vazio para assistant sem AgentID, recebeu %q", m.Name)
			}
			return
		}
	}
	t.Fatal("não encontrou mensagem assistant")
}

func TestBuildMessages_AgentCache_NaoConsultaDBDuasVezes(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-agent-cache"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Create agent
	agent := &session.Agent{
		ID:   "agent-cached",
		Name: "Agente Cacheado",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// User + assistant (agent) + user + assistant (same agent)
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "pergunta 1"})

	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant", AgentID: "agent-cached"})
	store.AddPart(&session.Part{ID: "pa1", MessageID: "a1", SessionID: sessID, Type: "text", Text: "resposta 1"})

	store.AddMessage(&session.Message{ID: "u2", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p2", MessageID: "u2", SessionID: sessID, Type: "text", Text: "pergunta 2"})

	store.AddMessage(&session.Message{ID: "a2", SessionID: sessID, Role: "assistant", AgentID: "agent-cached"})
	store.AddPart(&session.Part{ID: "pa2", MessageID: "a2", SessionID: sessID, Type: "text", Text: "resposta 2"})

	msgs := eng.buildMessages(sessID, "")

	// Both assistant messages should have the agent name
	assistantCount := 0
	for _, m := range msgs {
		if m.Role == "assistant" {
			assistantCount++
			if m.Name != "Agente Cacheado" {
				t.Errorf("assistant #%d: esperava Name='Agente Cacheado', recebeu %q", assistantCount, m.Name)
			}
		}
	}
	if assistantCount != 2 {
		t.Errorf("esperava 2 mensagens assistant, encontrou %d", assistantCount)
	}
}

func TestBuildMessages_AgentIDInexistente_NomeVazio(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-agent-not-found"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// User message
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Assistant with non-existent AgentID
	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant", AgentID: "ghost-agent"})
	store.AddPart(&session.Part{ID: "pa1", MessageID: "a1", SessionID: sessID, Type: "text", Text: "resposta fantasma"})

	msgs := eng.buildMessages(sessID, "")

	for _, m := range msgs {
		if m.Role == "assistant" {
			// Agent not found in DB — name should remain empty (graceful degradation)
			if m.Name != "" {
				t.Errorf("esperava Name vazio para agent inexistente, recebeu %q", m.Name)
			}
			return
		}
	}
	t.Fatal("não encontrou mensagem assistant")
}

// ---------------------------------------------------------------------------
// buildMessages — mensagem assistant vazia é pulada (linhas 325-329)
// ---------------------------------------------------------------------------

func TestBuildMessages_AssistantVazio_Pulado(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-empty-assistant"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// User message
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "oi"})

	// Empty assistant — no text, no tool calls (from failed/cancelled prompt)
	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant"})
	// No parts at all

	// Second user message
	store.AddMessage(&session.Message{ID: "u2", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p2", MessageID: "u2", SessionID: sessID, Type: "text", Text: "tentando de novo"})

	msgs := eng.buildMessages(sessID, "")

	// Should be: system + user("oi") + user("tentando de novo") = 3
	// The empty assistant should be skipped
	for _, m := range msgs {
		if m.Role == "assistant" {
			t.Error("mensagem assistant vazia deveria ter sido pulada")
		}
	}
	if len(msgs) != 3 {
		t.Errorf("esperava 3 mensagens (system + 2 user), recebeu %d", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// createUserMessage — file part handling (linhas 44-58 de prompt.go)
// ---------------------------------------------------------------------------

func TestCreateUserMessage_TextPart(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "text", Text: "olá mundo"},
		},
	}

	msg, parts := eng.createUserMessage("sess-1", req)

	if msg.Role != "user" {
		t.Errorf("esperava role=user, recebeu %q", msg.Role)
	}
	if len(parts) != 1 {
		t.Fatalf("esperava 1 part, recebeu %d", len(parts))
	}
	if parts[0].Type != "text" {
		t.Errorf("esperava type=text, recebeu %q", parts[0].Type)
	}
	if parts[0].Text != "olá mundo" {
		t.Errorf("esperava text='olá mundo', recebeu %q", parts[0].Text)
	}
}

func TestCreateUserMessage_FilePartComFilePath(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "file", FilePath: "/tmp/test.go", Filename: "test.go", Mime: "text/x-go"},
		},
	}

	_, parts := eng.createUserMessage("sess-1", req)

	if len(parts) != 1 {
		t.Fatalf("esperava 1 part, recebeu %d", len(parts))
	}
	if parts[0].Text != "/tmp/test.go" {
		t.Errorf("esperava path armazenado em Text, recebeu %q", parts[0].Text)
	}
	if parts[0].ToolTitle != "test.go" {
		t.Errorf("esperava filename em ToolTitle, recebeu %q", parts[0].ToolTitle)
	}
	if parts[0].ToolInput != "text/x-go" {
		t.Errorf("esperava mime em ToolInput, recebeu %q", parts[0].ToolInput)
	}
}

func TestCreateUserMessage_FilePartComFileURL(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "file", URL: "file:///home/user/doc.pdf", Filename: "doc.pdf", Mime: "application/pdf"},
		},
	}

	_, parts := eng.createUserMessage("sess-1", req)

	if len(parts) != 1 {
		t.Fatalf("esperava 1 part, recebeu %d", len(parts))
	}
	// Should extract path from file:// URL
	if parts[0].Text != "/home/user/doc.pdf" {
		t.Errorf("esperava path extraído do file:// URL, recebeu %q", parts[0].Text)
	}
}

func TestCreateUserMessage_FilePartComDataURI(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	dataURI := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="
	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "file", URL: dataURI, Filename: "screenshot.png", Mime: "image/png"},
		},
	}

	_, parts := eng.createUserMessage("sess-1", req)

	if len(parts) != 1 {
		t.Fatalf("esperava 1 part, recebeu %d", len(parts))
	}
	// Data URI should be stored as-is for buildMessages
	if parts[0].Text != dataURI {
		t.Errorf("esperava data URI armazenada em Text, recebeu %q", parts[0].Text)
	}
}

func TestCreateUserMessage_FilePartPrefeFilePath(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	// When both FilePath and URL are present, FilePath takes precedence
	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "file", FilePath: "/tmp/real.go", URL: "file:///tmp/old.go", Filename: "real.go"},
		},
	}

	_, parts := eng.createUserMessage("sess-1", req)

	if parts[0].Text != "/tmp/real.go" {
		t.Errorf("esperava FilePath ter precedência sobre URL, recebeu %q", parts[0].Text)
	}
}

func TestCreateUserMessage_MultipleParts_OrdemPreservada(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	req := PromptRequest{
		Parts: []PromptPart{
			{Type: "text", Text: "primeiro"},
			{Type: "file", FilePath: "/tmp/a.go"},
			{Type: "text", Text: "terceiro"},
		},
	}

	_, parts := eng.createUserMessage("sess-1", req)

	if len(parts) != 3 {
		t.Fatalf("esperava 3 parts, recebeu %d", len(parts))
	}
	if parts[0].SortOrder != 0 || parts[1].SortOrder != 1 || parts[2].SortOrder != 2 {
		t.Errorf("SortOrder incorreto: %d, %d, %d", parts[0].SortOrder, parts[1].SortOrder, parts[2].SortOrder)
	}
}

func TestCreateUserMessage_PropagaAgentComoFlag(t *testing.T) {
	eng, _ := newTestEngineWithStore(t)

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "retry"}},
		Agent: "retry",
	}

	msg, _ := eng.createUserMessage("sess-1", req)

	if msg.Agent != "retry" {
		t.Errorf("esperava Agent='retry', recebeu %q", msg.Agent)
	}
}

// ---------------------------------------------------------------------------
// buildMessages — compaction summary (linhas 117-153)
// ---------------------------------------------------------------------------

func TestBuildMessages_CompactionSummary_PulaAntigas(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-compaction"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Old messages (before compaction)
	store.AddMessage(&session.Message{ID: "old1", SessionID: sessID, Role: "user", IsSummary: true})
	store.AddPart(&session.Part{ID: "po1", MessageID: "old1", SessionID: sessID, Type: "text", Text: "mensagem antiga"})

	// Compaction summary
	store.AddMessage(&session.Message{ID: "comp1", SessionID: sessID, Role: "user", Agent: "compaction"})
	store.AddPart(&session.Part{ID: "pc1", MessageID: "comp1", SessionID: sessID, Type: "text", Text: "resumo da conversa"})

	// New message after compaction
	store.AddMessage(&session.Message{ID: "new1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "pn1", MessageID: "new1", SessionID: sessID, Type: "text", Text: "mensagem nova"})

	msgs := eng.buildMessages(sessID, "")

	// Should have: system + compaction summary + new message = 3
	if len(msgs) != 3 {
		t.Fatalf("esperava 3 mensagens, recebeu %d", len(msgs))
	}
	// First user msg should be the compaction summary
	if msgs[1].Content != "resumo da conversa" {
		t.Errorf("segunda mensagem deveria ser o resumo de compaction, recebeu %q", msgs[1].Content)
	}
	// Second user msg should be the new message
	if msgs[2].Content != "mensagem nova" {
		t.Errorf("terceira mensagem deveria ser a nova, recebeu %q", msgs[2].Content)
	}
	// "mensagem antiga" should NOT appear
	for _, m := range msgs {
		if m.Content == "mensagem antiga" {
			t.Error("mensagem antiga marcada como IsSummary deveria ter sido pulada")
		}
	}
}

// ---------------------------------------------------------------------------
// buildMessages — mixed multi-agent conversation
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// buildMessages — file handling dentro do loop user (linhas 184-269)
// ---------------------------------------------------------------------------

func TestBuildMessages_UserComDataURI_IncluiImagePart(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-data-uri"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	dataURI := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "file", Text: dataURI})

	msgs := eng.buildMessages(sessID, "")

	// Should have system + user with content parts
	found := false
	for _, m := range msgs {
		if m.Role == "user" && len(m.ContentParts) > 0 {
			for _, cp := range m.ContentParts {
				if cp.Type == "image_url" && cp.ImageURL != nil && cp.ImageURL.URL == dataURI {
					found = true
				}
			}
		}
	}
	if !found {
		t.Error("esperava content part com data URI como image_url")
	}
}

func TestBuildMessages_UserComDiretorio_IncluiMetadata(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-dir-attach"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	dirPath := t.TempDir() // real directory on disk
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: dirPath, ToolTitle: "mydir",
	})

	msgs := eng.buildMessages(sessID, "")

	found := false
	for _, m := range msgs {
		if m.Role == "user" && strings.Contains(m.Content, "Diretório anexado") {
			found = true
		}
	}
	if !found {
		t.Error("esperava texto de metadados de diretório na mensagem user")
	}
}

func TestBuildMessages_UserComImagem_EncodeBase64(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-img-encode"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Create a tiny PNG file (1x1 pixel)
	tmpDir := t.TempDir()
	imgPath := filepath.Join(tmpDir, "pixel.png")
	// Minimal valid PNG (1x1 pixel, transparent)
	pngData := []byte{
		0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG header
		0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR chunk
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
		0xDE, 0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41,
		0x54, 0x08, 0xD7, 0x63, 0xF8, 0xCF, 0xC0, 0x00,
		0x00, 0x00, 0x02, 0x00, 0x01, 0xE2, 0x21, 0xBC,
		0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E,
		0x44, 0xAE, 0x42, 0x60, 0x82, // IEND
	}
	if err := os.WriteFile(imgPath, pngData, 0644); err != nil {
		t.Fatalf("falha ao criar arquivo PNG: %v", err)
	}

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: imgPath, ToolTitle: "pixel.png", ToolInput: "image/png",
	})

	msgs := eng.buildMessages(sessID, "")

	found := false
	for _, m := range msgs {
		if m.Role == "user" && len(m.ContentParts) > 0 {
			for _, cp := range m.ContentParts {
				if cp.Type == "image_url" && cp.ImageURL != nil &&
					strings.HasPrefix(cp.ImageURL.URL, "data:image/png;base64,") {
					found = true
				}
			}
		}
	}
	if !found {
		t.Error("esperava content part com base64-encoded PNG")
	}
}

func TestBuildMessages_UserComTextFilePequeno_InlineConteudo(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-text-inline"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	tmpDir := t.TempDir()
	txtPath := filepath.Join(tmpDir, "hello.go")
	if err := os.WriteFile(txtPath, []byte("package main\nfunc main() {}"), 0644); err != nil {
		t.Fatalf("falha ao criar arquivo: %v", err)
	}

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: txtPath, ToolTitle: "hello.go", ToolInput: "text/x-go",
	})

	msgs := eng.buildMessages(sessID, "")

	found := false
	for _, m := range msgs {
		if m.Role == "user" && strings.Contains(m.Content, "package main") {
			found = true
		}
	}
	if !found {
		t.Error("esperava conteúdo do arquivo Go inline na mensagem user")
	}
}

func TestBuildMessages_UserComBinario_MetadataOnly(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-binary-metadata"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	tmpDir := t.TempDir()
	binPath := filepath.Join(tmpDir, "data.bin")
	if err := os.WriteFile(binPath, []byte{0x00, 0x01, 0x02}, 0644); err != nil {
		t.Fatalf("falha ao criar arquivo: %v", err)
	}

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: binPath, ToolTitle: "data.bin", ToolInput: "application/octet-stream",
	})

	msgs := eng.buildMessages(sessID, "")

	found := false
	for _, m := range msgs {
		if m.Role == "user" && strings.Contains(m.Content, "Arquivo anexado") {
			found = true
		}
	}
	if !found {
		t.Error("esperava texto de metadados de arquivo binário na mensagem user")
	}
}

func TestBuildMessages_UserComFileVazio_PuladoSemErro(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-empty-file-path"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	// File part with empty Text (path) — should be skipped
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: "", ToolTitle: "ghost.txt",
	})

	msgs := eng.buildMessages(sessID, "")

	// Only system message — user message should be skipped (no content)
	userMsgs := 0
	for _, m := range msgs {
		if m.Role == "user" {
			userMsgs++
		}
	}
	if userMsgs != 0 {
		t.Errorf("esperava 0 mensagens user (file vazio deveria ser pulado), recebeu %d", userMsgs)
	}
}

func TestBuildMessages_UserComFilenameVazio_UsaBasename(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-no-filename"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	tmpDir := t.TempDir()
	txtPath := filepath.Join(tmpDir, "autoname.go")
	if err := os.WriteFile(txtPath, []byte("package auto"), 0644); err != nil {
		t.Fatalf("falha ao criar arquivo: %v", err)
	}

	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{
		ID: "p1", MessageID: "u1", SessionID: sessID,
		Type: "file", Text: txtPath, ToolTitle: "", ToolInput: "text/x-go",
	})

	msgs := eng.buildMessages(sessID, "")

	// Should use filepath.Base as fallback filename
	found := false
	for _, m := range msgs {
		if m.Role == "user" && strings.Contains(m.Content, "autoname.go") {
			found = true
		}
	}
	if !found {
		t.Error("esperava filepath.Base como fallback de filename")
	}
}

func TestBuildMessages_MultiAgent_AtribuiNomePorMensagem(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "sess-multi-agent"
	store.CreateSession(&session.Session{ID: sessID, Title: "teste"})

	// Create two agents
	store.CreateAgent(&session.Agent{ID: "agent-a", Name: "Alice"})
	store.CreateAgent(&session.Agent{ID: "agent-b", Name: "Bob"})

	// Conversation with alternating agents
	store.AddMessage(&session.Message{ID: "u1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "u1", SessionID: sessID, Type: "text", Text: "pergunta 1"})

	store.AddMessage(&session.Message{ID: "a1", SessionID: sessID, Role: "assistant", AgentID: "agent-a"})
	store.AddPart(&session.Part{ID: "pa1", MessageID: "a1", SessionID: sessID, Type: "text", Text: "Alice respondendo"})

	store.AddMessage(&session.Message{ID: "u2", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p2", MessageID: "u2", SessionID: sessID, Type: "text", Text: "pergunta 2"})

	store.AddMessage(&session.Message{ID: "a2", SessionID: sessID, Role: "assistant", AgentID: "agent-b"})
	store.AddPart(&session.Part{ID: "pa2", MessageID: "a2", SessionID: sessID, Type: "text", Text: "Bob respondendo"})

	msgs := eng.buildMessages(sessID, "")

	// Verify each assistant has the correct agent name
	assistants := []struct{ Name, Content string }{}
	for _, m := range msgs {
		if m.Role == "assistant" {
			assistants = append(assistants, struct{ Name, Content string }{m.Name, m.Content})
		}
	}

	if len(assistants) != 2 {
		t.Fatalf("esperava 2 assistants, encontrou %d", len(assistants))
	}
	if assistants[0].Name != "Alice" {
		t.Errorf("primeiro assistant deveria ser Alice, recebeu %q", assistants[0].Name)
	}
	if assistants[1].Name != "Bob" {
		t.Errorf("segundo assistant deveria ser Bob, recebeu %q", assistants[1].Name)
	}
}
