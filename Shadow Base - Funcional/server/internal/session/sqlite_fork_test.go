package session

import (
	"strings"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// buildForkFixture creates a source session with the given messages and parts,
// returning the store, session, and created messages ready for test use.
//
// msgs is a list of (role, []partTypes) where partTypes are the Type values of
// the parts to attach. E.g.: [{"user", nil}, {"assistant", ["text","tool"]}]
type forkMsg struct {
	role      string
	partTypes []string
}

func buildForkFixture(t *testing.T, msgs []forkMsg) (store Store, src *Session, createdMsgs []*Message) {
	t.Helper()
	store = newTestStore(t)

	src = &Session{
		ID:         "src-sess",
		Title:      "Source Session",
		ProviderID: "anthropic",
		ModelID:    "claude-opus-4",
	}
	if err := store.CreateSession(src); err != nil {
		t.Fatalf("buildForkFixture: CreateSession: %v", err)
	}

	base := time.Date(2025, 1, 1, 12, 0, 0, 0, time.UTC)
	for i, fm := range msgs {
		m := &Message{
			ID:        "msg-" + string(rune('a'+i)),
			SessionID: src.ID,
			Role:      fm.role,
			CreatedAt: base.Add(time.Duration(i) * time.Second),
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("buildForkFixture: AddMessage[%d]: %v", i, err)
		}
		createdMsgs = append(createdMsgs, m)

		for j, pt := range fm.partTypes {
			p := &Part{
				ID:        m.ID + "-part-" + string(rune('0'+j)),
				MessageID: m.ID,
				SessionID: src.ID,
				Type:      pt,
				Text:      "content of " + pt,
				SortOrder: j,
			}
			if err := store.AddPart(p); err != nil {
				t.Fatalf("buildForkFixture: AddPart[%d][%d]: %v", i, j, err)
			}
		}
	}

	return store, src, createdMsgs
}

// ---------------------------------------------------------------------------
// 1. Basic fork — forked session metadata
// ---------------------------------------------------------------------------

func TestForkSession_BasicMetadata(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user", partTypes: []string{"text"}},
		{role: "assistant", partTypes: []string{"text"}},
	})

	lastMsg := msgs[len(msgs)-1]
	forked, err := store.ForkSession(src.ID, lastMsg.ID)
	if err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	t.Run("ID é novo UUID diferente do source", func(t *testing.T) {
		if forked.ID == "" {
			t.Error("forked.ID não deve ser vazio")
		}
		if forked.ID == src.ID {
			t.Errorf("forked.ID = %q, deve ser diferente do source %q", forked.ID, src.ID)
		}
	})

	t.Run("ForkSourceID aponta para sessão original", func(t *testing.T) {
		if forked.ForkSourceID != src.ID {
			t.Errorf("ForkSourceID = %q, want %q", forked.ForkSourceID, src.ID)
		}
	})

	t.Run("ForkMessageID aponta para última mensagem incluída", func(t *testing.T) {
		if forked.ForkMessageID != lastMsg.ID {
			t.Errorf("ForkMessageID = %q, want %q", forked.ForkMessageID, lastMsg.ID)
		}
	})

	t.Run("ParentID é vazio (sessão raiz)", func(t *testing.T) {
		if forked.ParentID != "" {
			t.Errorf("ParentID = %q, want empty string (root session)", forked.ParentID)
		}
	})

	t.Run("Título contém prefixo \"Sessão derivada:\"", func(t *testing.T) {
		want := "Sessão derivada: " + src.Title
		if forked.Title != want {
			t.Errorf("Title = %q, want %q", forked.Title, want)
		}
	})

	t.Run("ProviderID herdado", func(t *testing.T) {
		if forked.ProviderID != src.ProviderID {
			t.Errorf("ProviderID = %q, want %q", forked.ProviderID, src.ProviderID)
		}
	})

	t.Run("ModelID herdado", func(t *testing.T) {
		if forked.ModelID != src.ModelID {
			t.Errorf("ModelID = %q, want %q", forked.ModelID, src.ModelID)
		}
	})

	t.Run("sessão forked persiste e pode ser recuperada via GetSession", func(t *testing.T) {
		got, err := store.GetSession(forked.ID)
		if err != nil {
			t.Fatalf("GetSession(forked): %v", err)
		}
		if got.ID != forked.ID {
			t.Errorf("got.ID = %q, want %q", got.ID, forked.ID)
		}
		if got.ForkSourceID != src.ID {
			t.Errorf("got.ForkSourceID = %q, want %q", got.ForkSourceID, src.ID)
		}
	})
}

// ---------------------------------------------------------------------------
// 2. Fork clones the correct messages (cutoff in the middle)
// ---------------------------------------------------------------------------

func TestForkSession_MessageCutoff(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user"},
		{role: "assistant"},
		{role: "user"},
	})

	// Fork up to the 2nd message (assistant) — the 3rd (user) should not be copied
	cutoff := msgs[1]
	forked, err := store.ForkSession(src.ID, cutoff.ID)
	if err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	forkedMsgs, err := store.GetMessages(forked.ID)
	if err != nil {
		t.Fatalf("GetMessages(forked): %v", err)
	}

	t.Run("sessão forked tem exatamente 2 mensagens", func(t *testing.T) {
		if len(forkedMsgs) != 2 {
			t.Errorf("len(msgs) = %d, want 2", len(forkedMsgs))
		}
	})

	t.Run("mensagem 3 não foi copiada", func(t *testing.T) {
		for _, m := range forkedMsgs {
			if m.ID == msgs[2].ID {
				t.Errorf("mensagem %q não deveria ter sido copiada (além do cutoff)", msgs[2].ID)
			}
		}
	})

	t.Run("roles preservados na ordem correta", func(t *testing.T) {
		if len(forkedMsgs) < 2 {
			t.Skip("menos de 2 mensagens — verificado no subtest anterior")
		}
		if forkedMsgs[0].Role != "user" {
			t.Errorf("forkedMsgs[0].Role = %q, want %q", forkedMsgs[0].Role, "user")
		}
		if forkedMsgs[1].Role != "assistant" {
			t.Errorf("forkedMsgs[1].Role = %q, want %q", forkedMsgs[1].Role, "assistant")
		}
	})

	t.Run("IDs das mensagens clonadas são novos", func(t *testing.T) {
		origIDs := map[string]bool{msgs[0].ID: true, msgs[1].ID: true}
		for _, m := range forkedMsgs {
			if origIDs[m.ID] {
				t.Errorf("mensagem clonada %q reutilizou o ID original", m.ID)
			}
		}
	})

	t.Run("mensagens pertencem à sessão forked", func(t *testing.T) {
		for _, m := range forkedMsgs {
			if m.SessionID != forked.ID {
				t.Errorf("mensagem %q tem SessionID = %q, want %q", m.ID, m.SessionID, forked.ID)
			}
		}
	})
}

// ---------------------------------------------------------------------------
// 3. Fork clones parts
// ---------------------------------------------------------------------------

func TestForkSession_PartCloning(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user", partTypes: []string{"text"}},
		{role: "assistant", partTypes: []string{"text", "tool"}},
	})

	forked, err := store.ForkSession(src.ID, msgs[1].ID)
	if err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	forkedMsgs, err := store.GetMessages(forked.ID)
	if err != nil {
		t.Fatalf("GetMessages(forked): %v", err)
	}
	if len(forkedMsgs) < 2 {
		t.Fatalf("esperado 2 mensagens, got %d", len(forkedMsgs))
	}

	// The 2nd forked message should have 2 parts (text + tool)
	assistantMsg := forkedMsgs[1]
	parts, err := store.GetParts(assistantMsg.ID)
	if err != nil {
		t.Fatalf("GetParts(assistantMsg): %v", err)
	}

	t.Run("número de parts preservado", func(t *testing.T) {
		if len(parts) != 2 {
			t.Errorf("len(parts) = %d, want 2", len(parts))
		}
	})

	t.Run("IDs dos parts são novos", func(t *testing.T) {
		origPartIDs := map[string]bool{
			msgs[1].ID + "-part-0": true,
			msgs[1].ID + "-part-1": true,
		}
		for _, p := range parts {
			if origPartIDs[p.ID] {
				t.Errorf("part clonada %q reutilizou ID original", p.ID)
			}
		}
	})

	t.Run("Type e Text dos parts preservados", func(t *testing.T) {
		types := make(map[string]string, len(parts))
		for _, p := range parts {
			types[p.Type] = p.Text
		}
		for _, wantType := range []string{"text", "tool"} {
			text, ok := types[wantType]
			if !ok {
				t.Errorf("part do tipo %q não encontrada", wantType)
				continue
			}
			if !strings.Contains(text, wantType) {
				t.Errorf("part[%q].Text = %q, esperado conter %q", wantType, text, wantType)
			}
		}
	})

	t.Run("parts pertencem à sessão forked", func(t *testing.T) {
		for _, p := range parts {
			if p.SessionID != forked.ID {
				t.Errorf("part %q tem SessionID = %q, want %q", p.ID, p.SessionID, forked.ID)
			}
		}
	})
}

// ---------------------------------------------------------------------------
// 4. Fork includes upToMessageID (last message is inclusive)
// ---------------------------------------------------------------------------

func TestForkSession_UpToIsInclusive(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user"},
		{role: "assistant"},
		{role: "user"},
	})

	lastMsg := msgs[len(msgs)-1]
	forked, err := store.ForkSession(src.ID, lastMsg.ID)
	if err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	forkedMsgs, err := store.GetMessages(forked.ID)
	if err != nil {
		t.Fatalf("GetMessages(forked): %v", err)
	}

	t.Run("todas as 3 mensagens foram copiadas quando fork é na última", func(t *testing.T) {
		if len(forkedMsgs) != 3 {
			t.Errorf("len(msgs) = %d, want 3", len(forkedMsgs))
		}
	})

	t.Run("ForkMessageID aponta para última mensagem", func(t *testing.T) {
		if forked.ForkMessageID != lastMsg.ID {
			t.Errorf("ForkMessageID = %q, want %q", forked.ForkMessageID, lastMsg.ID)
		}
	})
}

// ---------------------------------------------------------------------------
// 5. Error: source session not found
// ---------------------------------------------------------------------------

func TestForkSession_SourceNotFound(t *testing.T) {
	store := newTestStore(t)

	_, err := store.ForkSession("nao-existe", "msg-qualquer")
	if err == nil {
		t.Fatal("esperado erro para sessão inexistente, got nil")
	}

	t.Run("erro contém 'not found'", func(t *testing.T) {
		if !strings.Contains(strings.ToLower(err.Error()), "not found") {
			t.Errorf("err = %q, esperado conter 'not found'", err.Error())
		}
	})
}

// ---------------------------------------------------------------------------
// 6. Error: messageID does not belong to the source session
// ---------------------------------------------------------------------------

func TestForkSession_MessageFromOtherSession(t *testing.T) {
	store := newTestStore(t)

	// Session A with its own message
	sessA := &Session{ID: "sess-a", Title: "A"}
	if err := store.CreateSession(sessA); err != nil {
		t.Fatalf("CreateSession A: %v", err)
	}
	msgA := &Message{ID: "msg-a1", SessionID: "sess-a", Role: "user"}
	if err := store.AddMessage(msgA); err != nil {
		t.Fatalf("AddMessage A: %v", err)
	}

	// Separate session B
	sessB := &Session{ID: "sess-b", Title: "B"}
	if err := store.CreateSession(sessB); err != nil {
		t.Fatalf("CreateSession B: %v", err)
	}
	msgB := &Message{ID: "msg-b1", SessionID: "sess-b", Role: "user"}
	if err := store.AddMessage(msgB); err != nil {
		t.Fatalf("AddMessage B: %v", err)
	}

	// Try to fork sess-a using a message from sess-b
	_, err := store.ForkSession(sessA.ID, msgB.ID)
	if err == nil {
		t.Fatal("esperado erro ao usar messageID de outra sessão, got nil")
	}

	t.Run("erro contém 'not found'", func(t *testing.T) {
		if !strings.Contains(strings.ToLower(err.Error()), "not found") {
			t.Errorf("err = %q, esperado conter 'not found'", err.Error())
		}
	})
}

// ---------------------------------------------------------------------------
// 7. Forked session appears in ListSessions with correct ForkSourceID
// ---------------------------------------------------------------------------

func TestForkSession_AppearsInListSessions(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user"},
		{role: "assistant"},
	})

	forked, err := store.ForkSession(src.ID, msgs[1].ID)
	if err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	all, err := store.ListSessions()
	if err != nil {
		t.Fatalf("ListSessions: %v", err)
	}

	t.Run("ListSessions retorna 2 sessões (source + fork)", func(t *testing.T) {
		if len(all) != 2 {
			t.Errorf("len(sessions) = %d, want 2", len(all))
		}
	})

	t.Run("sessão forked aparece com ForkSourceID correto", func(t *testing.T) {
		var found *Session
		for _, s := range all {
			if s.ID == forked.ID {
				found = s
				break
			}
		}
		if found == nil {
			t.Fatalf("sessão forked %q não encontrada em ListSessions", forked.ID)
		}
		if found.ForkSourceID != src.ID {
			t.Errorf("ForkSourceID = %q, want %q", found.ForkSourceID, src.ID)
		}
	})
}

// ---------------------------------------------------------------------------
// 8. Fork with no messages / nonexistent messageID returns error
// ---------------------------------------------------------------------------

func TestForkSession_SessionWithoutMessages(t *testing.T) {
	store := newTestStore(t)

	empty := &Session{ID: "empty-sess", Title: "Empty"}
	if err := store.CreateSession(empty); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	_, err := store.ForkSession(empty.ID, "msg-inexistente")
	if err == nil {
		t.Fatal("esperado erro ao fazer fork de sessão sem mensagens, got nil")
	}

	t.Run("erro contém 'not found'", func(t *testing.T) {
		if !strings.Contains(strings.ToLower(err.Error()), "not found") {
			t.Errorf("err = %q, esperado conter 'not found'", err.Error())
		}
	})
}

// ---------------------------------------------------------------------------
// Bonus: Fork does not mutate the source session
// ---------------------------------------------------------------------------

func TestForkSession_DoesNotMutateSource(t *testing.T) {
	store, src, msgs := buildForkFixture(t, []forkMsg{
		{role: "user", partTypes: []string{"text"}},
		{role: "assistant", partTypes: []string{"text"}},
	})

	srcMsgsBefore, err := store.GetMessages(src.ID)
	if err != nil {
		t.Fatalf("GetMessages(source) antes: %v", err)
	}

	if _, err := store.ForkSession(src.ID, msgs[1].ID); err != nil {
		t.Fatalf("ForkSession: %v", err)
	}

	srcMsgsAfter, err := store.GetMessages(src.ID)
	if err != nil {
		t.Fatalf("GetMessages(source) depois: %v", err)
	}

	t.Run("número de mensagens na source não muda", func(t *testing.T) {
		if len(srcMsgsAfter) != len(srcMsgsBefore) {
			t.Errorf("source tem %d msgs após fork, esperado %d", len(srcMsgsAfter), len(srcMsgsBefore))
		}
	})

	t.Run("IDs das mensagens source não mudam", func(t *testing.T) {
		for i, m := range srcMsgsBefore {
			if srcMsgsAfter[i].ID != m.ID {
				t.Errorf("msgs[%d].ID = %q, want %q (source mutado?)", i, srcMsgsAfter[i].ID, m.ID)
			}
		}
	})
}
