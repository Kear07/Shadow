package engine

import (
	"strings"
	"testing"
)

func TestBuildRefusalMessage(t *testing.T) {
	tests := []struct {
		name        string
		category    string
		explanation string
		wantContains    []string
		wantNotContains []string
	}{
		{
			name:         "no details",
			category:     "",
			explanation:  "",
			wantContains: []string{"modelo se recusou"},
			wantNotContains: []string{"(", ")"},
		},
		{
			name:         "category only",
			category:     "cyber",
			explanation:  "",
			wantContains: []string{"modelo se recusou", "categoria: cyber"},
		},
		{
			name:         "explanation only",
			category:     "",
			explanation:  "Request involves hacking",
			wantContains: []string{"modelo se recusou", "Request involves hacking"},
		},
		{
			name:         "both",
			category:     "bio",
			explanation:  "Dangerous content",
			wantContains: []string{"categoria: bio", "Dangerous content", "\u2014"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := buildRefusalMessage(tt.category, tt.explanation)
			for _, want := range tt.wantContains {
				if !strings.Contains(got, want) {
					t.Errorf("expected to contain %q, got %q", want, got)
				}
			}
			for _, notWant := range tt.wantNotContains {
				if strings.Contains(got, notWant) {
					t.Errorf("should NOT contain %q, got %q", notWant, got)
				}
			}
		})
	}
}

func TestNormalizeToolContent(t *testing.T) {
	tests := []struct {
		output, errMsg, want string
	}{
		{"some output", "", "some output"},
		{"", "something failed", "Error: something failed"},
		{"", "", "(no output)"},
		{"output", "also error", "output"}, // output takes priority
	}
	for _, tt := range tests {
		got := normalizeToolContent(tt.output, tt.errMsg)
		if got != tt.want {
			t.Errorf("normalizeToolContent(%q, %q) = %q, want %q", tt.output, tt.errMsg, got, tt.want)
		}
	}
}
