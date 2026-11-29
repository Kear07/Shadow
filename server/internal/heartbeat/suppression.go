// Package heartbeat implements the proactive agent heartbeat system.
// The agent periodically "wakes up", executes the HEARTBEAT.md checklist,
// and notifies the user only if something relevant is found.
package heartbeat

import (
	"strings"
	"unicode/utf8"
)

const heartbeatOKToken = "HEARTBEAT_OK"
const heartbeatConfusedToken = "HEARTBEAT_CONFUSED"

// isConfusedOnly retorna true se a resposta é APENAS um bloco HEARTBEAT_CONFUSED
// (sem alertas reais misturados). Um HEARTBEAT_CONFUSED puro significa que o LLM
// não encontrou itens acionáveis — não é um alerta.
//
// Aceita multi-linha desde que a primeira linha comece com HEARTBEAT_CONFUSED.
// Se houver conteúdo antes do token (ex: alerta + confused), retorna false.
func isConfusedOnly(reply string) bool {
	trimmed := strings.TrimSpace(reply)
	if trimmed == "" {
		return false
	}
	// Pega só a primeira linha — se tiver alerta misturado antes, não é confused-only
	firstLine := trimmed
	if idx := strings.IndexByte(trimmed, '\n'); idx >= 0 {
		firstLine = strings.TrimSpace(trimmed[:idx])
	}
	return strings.HasPrefix(strings.ToUpper(firstLine), heartbeatConfusedToken)
}

// SuppressHeartbeatOK strips the HEARTBEAT_OK token from the reply and
// decides whether the remaining content should be suppressed (dropped) or
// delivered to the user.
//
// Rules:
//  1. Strip "HEARTBEAT_OK" from the beginning or end of the reply (case-insensitive).
//  2. If the remaining text (trimmed) is ≤ ackMaxChars runes → suppressed (return "", true).
//  3. If the remaining text > ackMaxChars runes → deliver without the token (return remaining, false).
//  4. If "HEARTBEAT_OK" appears only in the middle → deliver the original reply (return reply, false).
//  5. If the reply doesn't contain "HEARTBEAT_OK" at all → deliver the original reply (return reply, false).
func SuppressHeartbeatOK(reply string, ackMaxChars int) (string, bool) {
	if ackMaxChars <= 0 {
		ackMaxChars = 300
	}

	trimmed := strings.TrimSpace(reply)
	upper := strings.ToUpper(trimmed)

	// Check if HEARTBEAT_OK is at the beginning
	if strings.HasPrefix(upper, heartbeatOKToken) {
		remaining := strings.TrimSpace(trimmed[len(heartbeatOKToken):])
		if utf8.RuneCountInString(remaining) <= ackMaxChars {
			return "", true // suppressed
		}
		return remaining, false // deliver without token
	}

	// Check if HEARTBEAT_OK is at the end
	if strings.HasSuffix(upper, heartbeatOKToken) {
		remaining := strings.TrimSpace(trimmed[:len(trimmed)-len(heartbeatOKToken)])
		if utf8.RuneCountInString(remaining) <= ackMaxChars {
			return "", true // suppressed
		}
		return remaining, false // deliver without token
	}

	// HEARTBEAT_OK not at start/end (or not present at all) → deliver as-is
	return reply, false
}
