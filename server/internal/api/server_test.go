package api

import (
	"testing"
	"time"
)

func TestNewServer(t *testing.T) {
	t.Run("uses provided addr", func(t *testing.T) {
		srv := NewServer("127.0.0.1:4078", nil)
		if srv.Addr != "127.0.0.1:4078" {
			t.Errorf("expected addr 127.0.0.1:4078, got %s", srv.Addr)
		}
	})

	t.Run("preserves explicit host in addr", func(t *testing.T) {
		tests := []struct {
			addr string
		}{
			{"127.0.0.1:4078"},
			{"0.0.0.0:8080"},
			{"[::1]:3000"},
			{"localhost:3000"},
		}
		for _, tt := range tests {
			t.Run(tt.addr, func(t *testing.T) {
				srv := NewServer(tt.addr, nil)
				if srv.Addr != tt.addr {
					t.Errorf("expected %s, got %s", tt.addr, srv.Addr)
				}
			})
		}
	})

	t.Run("sensible timeouts", func(t *testing.T) {
		srv := NewServer("127.0.0.1:4078", nil)
		if srv.ReadTimeout != 10*time.Second {
			t.Errorf("expected ReadTimeout 10s, got %v", srv.ReadTimeout)
		}
		if srv.WriteTimeout != 0 {
			t.Errorf("expected WriteTimeout 0 (SSE), got %v", srv.WriteTimeout)
		}
		if srv.IdleTimeout != 120*time.Second {
			t.Errorf("expected IdleTimeout 120s, got %v", srv.IdleTimeout)
		}
	})
}
