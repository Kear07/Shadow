package api

import (
	_ "embed"
	"net/http"
)

//go:embed web.html
var webHTML []byte

//go:embed monitor.html
var monitorHTML []byte

//go:embed favicon.ico
var faviconICO []byte

// handleDebugUI serves the embedded debug/test web UI at /_debug.
func handleDebugUI() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(webHTML)
	}
}

// handleMonitor serves the embedded monitor dashboard.
func handleMonitor() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(monitorHTML)
	}
}

// handleFavicon serves the embedded Shadow favicon.
func handleFavicon() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/x-icon")
		w.Header().Set("Cache-Control", "public, max-age=86400")
		w.Write(faviconICO)
	}
}
