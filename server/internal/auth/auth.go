// Package auth provides API key management for Shadow providers.
package auth

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"

	"github.com/kear07/ghost-server/internal/secrets"
)

// Manager handles loading/saving API keys from the data directory.
type Manager struct {
	mu  sync.RWMutex
	dir string
}

// NewManager creates an auth manager that persists keys in dir.
func NewManager(dir string) *Manager {
	return &Manager{dir: dir}
}

type authFile struct {
	AnthropicKey string `json:"anthropic_key,omitempty"`
	OpenAIKey    string `json:"openai_key,omitempty"`
	GoogleKey    string `json:"google_key,omitempty"`
	OpenRouterFreeKey string `json:"openrouter_free_key,omitempty"`
}

func (m *Manager) load() (authFile, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var af authFile
	data, err := os.ReadFile(filepath.Join(m.dir, "auth.json"))
	if err != nil {
		return af, err
	}
	err = json.Unmarshal(data, &af)
	return af, err
}

func (m *Manager) save(af authFile) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	data, err := json.MarshalIndent(af, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(m.dir, "auth.json"), data, 0o600)
}

// LoadAnthropicKey returns the stored Anthropic API key (auto-decrypts ENC: values).
func (m *Manager) LoadAnthropicKey() (string, string, error) {
	af, err := m.load()
	return secrets.MaybeDecrypt(af.AnthropicKey), "auth.json", err
}

// SaveAnthropicKey persists an Anthropic API key.
func (m *Manager) SaveAnthropicKey(key, _ string) error {
	af, _ := m.load()
	af.AnthropicKey = key
	return m.save(af)
}

// LoadOpenAIKey returns the stored OpenAI API key.
func (m *Manager) LoadOpenAIKey() (string, error) {
	af, err := m.load()
	return secrets.MaybeDecrypt(af.OpenAIKey), err
}

// SaveOpenAIKey persists an OpenAI API key.
func (m *Manager) SaveOpenAIKey(key string) error {
	af, _ := m.load()
	af.OpenAIKey = key
	return m.save(af)
}

// LoadGoogleKey returns the stored Google API key.
func (m *Manager) LoadGoogleKey() (string, error) {
	af, err := m.load()
	return secrets.MaybeDecrypt(af.GoogleKey), err
}

// SaveGoogleKey persists a Google API key.
func (m *Manager) SaveGoogleKey(key string) error {
	af, _ := m.load()
	af.GoogleKey = key
	return m.save(af)
}









// DeleteAnthropicKey removes the stored Anthropic key.
func (m *Manager) DeleteAnthropicKey() error {
	af, _ := m.load()
	af.AnthropicKey = ""
	return m.save(af)
}


// RawEntry checks if a top-level key exists in auth.json with a non-empty value.
// Used for providers that store auth in auth.json outside the structured authFile fields
// (e.g. github-copilot stores {"github-copilot": {"type":"oauth","access":"..."}}).
func (m *Manager) RawEntry(key string) (string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	data, err := os.ReadFile(filepath.Join(m.dir, "auth.json"))
	if err != nil {
		return "", err
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return "", err
	}
	v, ok := raw[key]
	if !ok || len(v) == 0 || string(v) == "null" || string(v) == `""` {
		return "", nil
	}
	return string(v), nil
}


// LoadOpenRouterFreeKey returns the stored OpenRouter Free API key.
func (m *Manager) LoadOpenRouterFreeKey() (string, error) {
    af, err := m.load()
    return secrets.MaybeDecrypt(af.OpenRouterFreeKey), err
}

// SaveOpenRouterFreeKey persists an OpenRouter Free API key.
func (m *Manager) SaveOpenRouterFreeKey(key string) error {
    af, _ := m.load()
    af.OpenRouterFreeKey = key
    return m.save(af)
}
