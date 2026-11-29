package provider

import "sync"

// Registry holds all registered providers and tracks the default.
type Registry struct {
	mu              sync.RWMutex
	providers       map[string]Provider
	defaultProvider string
	defaultModel    string
}

// NewRegistry creates an empty provider registry.
func NewRegistry() *Registry {
	return &Registry{
		providers: make(map[string]Provider),
	}
}

// Register adds a provider to the registry. If no default is set yet, this
// provider becomes the default.
func (r *Registry) Register(p Provider) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.providers[p.ID()] = p

	if r.defaultProvider == "" {
		r.defaultProvider = p.ID()
		models := p.Models()
		if len(models) > 0 {
			r.defaultModel = models[0].ID
		}
	}
}

// Get returns a provider by ID.
func (r *Registry) Get(id string) (Provider, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	p, ok := r.providers[id]
	return p, ok
}

// Default returns the default provider, or nil if none registered.
func (r *Registry) Default() Provider {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.providers[r.defaultProvider]
}

// DefaultModel returns the default model ID.
func (r *Registry) DefaultModel() string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.defaultModel
}

// SetDefault sets the default provider and model by ID. Both must be non-empty.
func (r *Registry) SetDefault(providerID, modelID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.defaultProvider = providerID
	r.defaultModel = modelID
}

// AllModels returns all registered models grouped by provider ID.
func (r *Registry) AllModels() map[string][]Model {
	// Snapshot the provider list under lock, then call Models() outside
	// the lock. Models() may perform I/O (HTTP fetch) and holding RLock
	// during that would block Register/Unregister for up to 15s.
	r.mu.RLock()
	providers := make(map[string]Provider, len(r.providers))
	for id, p := range r.providers {
		providers[id] = p
	}
	r.mu.RUnlock()

	out := make(map[string][]Model, len(providers))
	for id, p := range providers {
		out[id] = p.Models()
	}
	return out
}
