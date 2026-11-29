package api

import (
	"net/http"
	"time"
)

// NewServer creates an *http.Server with sensible timeouts.
func NewServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadTimeout:       10 * time.Second,
		ReadHeaderTimeout: 10 * time.Second, // mitiga Slowloris (CWE-400)
		WriteTimeout:      0,                // disabled to allow SSE streaming
		IdleTimeout:       120 * time.Second,
	}
}
