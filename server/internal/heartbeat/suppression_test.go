package heartbeat

import (
	"testing"
)

func TestSuppressHeartbeatOK(t *testing.T) {
	tests := []struct {
		name        string
		reply       string
		ackMaxChars int
		wantResult  string
		wantSuppressed bool
	}{
		{
			name:           "HEARTBEAT_OK alone",
			reply:          "HEARTBEAT_OK",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "HEARTBEAT_OK with short text after",
			reply:          "HEARTBEAT_OK\nTudo certo por aqui.",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "HEARTBEAT_OK with long text after (exceeds ackMaxChars)",
			reply:          "HEARTBEAT_OK\n" + longString(301),
			ackMaxChars:    300,
			wantResult:     longString(301),
			wantSuppressed: false,
		},
		{
			name:           "HEARTBEAT_OK at the end",
			reply:          "Nada relevante. HEARTBEAT_OK",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "HEARTBEAT_OK at the end with long text before",
			reply:          longString(301) + "\nHEARTBEAT_OK",
			ackMaxChars:    300,
			wantResult:     longString(301),
			wantSuppressed: false,
		},
		{
			name:           "heartbeat_ok lowercase",
			reply:          "heartbeat_ok",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "HEARTBEAT_OK in the middle",
			reply:          "Algo antes HEARTBEAT_OK algo depois",
			ackMaxChars:    300,
			wantResult:     "Algo antes HEARTBEAT_OK algo depois",
			wantSuppressed: false,
		},
		{
			name:           "no HEARTBEAT_OK at all",
			reply:          "Encontrei um problema no pipeline de CI.",
			ackMaxChars:    300,
			wantResult:     "Encontrei um problema no pipeline de CI.",
			wantSuppressed: false,
		},
		{
			name:           "empty reply",
			reply:          "",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: false,
		},
		{
			name:           "HEARTBEAT_OK with whitespace",
			reply:          "  HEARTBEAT_OK  \n  ",
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "ackMaxChars zero uses default 300",
			reply:          "HEARTBEAT_OK\nShort text.",
			ackMaxChars:    0,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "exactly at ackMaxChars boundary",
			reply:          "HEARTBEAT_OK\n" + longString(300),
			ackMaxChars:    300,
			wantResult:     "",
			wantSuppressed: true,
		},
		{
			name:           "one char over ackMaxChars",
			reply:          "HEARTBEAT_OK\n" + longString(301),
			ackMaxChars:    300,
			wantResult:     longString(301),
			wantSuppressed: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			result, suppressed := SuppressHeartbeatOK(tc.reply, tc.ackMaxChars)
			if suppressed != tc.wantSuppressed {
				t.Errorf("suppressed = %v, want %v", suppressed, tc.wantSuppressed)
			}
			if result != tc.wantResult {
				t.Errorf("result = %q (len=%d), want %q (len=%d)",
					truncate(result, 50), len(result),
					truncate(tc.wantResult, 50), len(tc.wantResult))
			}
		})
	}
}

func longString(n int) string {
	s := make([]byte, n)
	for i := range s {
		s[i] = 'A'
	}
	return string(s)
}

func truncate(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen] + "..."
}

func TestIsConfusedOnly(t *testing.T) {
	tests := []struct {
		name string
		reply string
		want bool
	}{
		{"pure confused", "HEARTBEAT_CONFUSED: read the news; make coffee", true},
		{"confused lowercase", "heartbeat_confused: vague item", true},
		{"confused with whitespace", "  HEARTBEAT_CONFUSED: item  ", true},
		{"alert then confused", "USD/BRL hit 6.15\nHEARTBEAT_CONFUSED: read the news", false},
		{"heartbeat ok", "HEARTBEAT_OK", false},
		{"normal alert", "CI pipeline failed on main", false},
		{"empty", "", false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := isConfusedOnly(tc.reply)
			if got != tc.want {
				t.Errorf("isConfusedOnly(%q) = %v, want %v", tc.reply, got, tc.want)
			}
		})
	}
}
