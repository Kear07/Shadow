package engine

import (
	"testing"
)

func TestParseMentionedSlugs(t *testing.T) {
	tests := []struct {
		name string
		text string
		want []string
	}{
		{"single unquoted", "@skill:debugging foo bar", []string{"debugging"}},
		{"single quoted", `@skill:"my skill" foo`, []string{"my skill"}},
		{"multiple unquoted", "@skill:foo @skill:bar baz", []string{"foo", "bar"}},
		{"multiple mixed", `@skill:foo @skill:"bar baz" @skill:qux`, []string{"foo", "bar baz", "qux"}},
		{"deduplicated", "@skill:foo @skill:foo @skill:bar", []string{"foo", "bar"}},
		{"with other mentions", "@agent:test @skill:foo @mcp:server @skill:bar", []string{"foo", "bar"}},
		{"end of line", "please use @skill:testing", []string{"testing"}},
		{"comma separated", "@skill:foo, @skill:bar", []string{"foo", "bar"}},
		{"semicolon separated", "@skill:foo; @skill:bar", []string{"foo", "bar"}},
		{"in parens", "(@skill:foo)", []string{"foo"}},
		{"trailing punctuation stripped", "use @skill:debugging. Depois @skill:testing!", []string{"debugging", "testing"}},
		{"no mentions", "just regular text", nil},
		{"empty", "", nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := parseMentionedSlugs(tt.text)
			if len(got) != len(tt.want) {
				t.Fatalf("parseMentionedSlugs(%q) = %v, want %v", tt.text, got, tt.want)
			}
			for i, slug := range got {
				if slug != tt.want[i] {
					t.Errorf("slug[%d] = %q, want %q", i, slug, tt.want[i])
				}
			}
		})
	}
}

func TestFilterDisabledSlugs(t *testing.T) {
	tests := []struct {
		name     string
		slugs    []string
		disabled []string
		want     []string
	}{
		{"no disabled", []string{"foo", "bar"}, nil, []string{"foo", "bar"}},
		{"bare slug blocked", []string{"foo", "bar"}, []string{"foo"}, []string{"bar"}},
		{"source:slug format blocked", []string{"foo", "bar"}, []string{"agent:foo"}, []string{"bar"}},
		{"all blocked", []string{"foo"}, []string{"foo"}, nil},
		{"none blocked", []string{"foo", "bar"}, []string{"baz"}, []string{"foo", "bar"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := filterDisabledSlugs(tt.slugs, tt.disabled)
			if len(got) != len(tt.want) {
				t.Fatalf("filterDisabledSlugs = %v, want %v", got, tt.want)
			}
			for i, slug := range got {
				if slug != tt.want[i] {
					t.Errorf("slug[%d] = %q, want %q", i, slug, tt.want[i])
				}
			}
		})
	}
}
