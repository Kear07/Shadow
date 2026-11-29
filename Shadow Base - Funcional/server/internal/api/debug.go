package api

import (
	"bytes"
	"io"
	"net/http"
	"sync/atomic"
	"time"
)

// maxBodyCapture is the max bytes captured from request/response bodies.
const maxBodyCapture = 4096

// skipDebugPaths are endpoints excluded from debug capture.
// SSE streams, health checks, static assets, and HTML pages.
var skipDebugPaths = map[string]bool{
	"/event":       true, // SSE — infinite stream
	"/healthz":     true, // noise (health polling)
	"/favicon.ico": true, // binary asset
	"/":            true, // debug chat UI
	"/monitor":     true, // monitor dashboard
}

// debugSeq is an atomic counter for unique event IDs.
var debugSeq atomic.Uint64

// DebugMiddleware captures HTTP request/response traffic and broadcasts
// it as "debug.http" SSE events so the /monitor dashboard can display
// a real-time timeline of all client ↔ server communication.
//
// Only active when the -debug flag is set. Bodies are truncated to
// maxBodyCapture bytes to avoid memory pressure.
func DebugMiddleware(next http.Handler, hub *SSEHub, dir string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Skip noisy / streaming endpoints.
		if skipDebugPaths[r.URL.Path] {
			next.ServeHTTP(w, r)
			return
		}

		start := time.Now()
		seq := debugSeq.Add(1)

		// ── capture request body ────────────────────────────────
		// Use a cappedBuffer so the full body still reaches the handler
		// but we only keep maxBodyCapture bytes for the debug event.
		reqBuf := &cappedBuffer{max: maxBodyCapture}
		if r.Body != nil {
			r.Body = io.NopCloser(io.TeeReader(r.Body, reqBuf))
		}

		// ── wrap response writer to capture body + status ───────
		rec := &bodyRecorder{
			ResponseWriter: w,
			status:         http.StatusOK,
		}

		next.ServeHTTP(rec, r)

		// ── build & broadcast event ─────────────────────────────
		reqBody := reqBuf.String()
		truncatedReq := reqBuf.Len() >= maxBodyCapture

		respBody := rec.body.String()
		truncatedResp := false
		if len(respBody) > maxBodyCapture {
			respBody = respBody[:maxBodyCapture]
			truncatedResp = true
		}

		hub.Broadcast(dir, SSEEvent{
			Type: "debug.http",
			Properties: map[string]any{
				"id":            seq,
				"timestamp":     start.UnixMilli(),
				"method":        r.Method,
				"path":          r.URL.Path,
				"query":         r.URL.RawQuery,
				"status":        rec.status,
				"duration":      time.Since(start).String(),
				"durationMs":    float64(time.Since(start).Microseconds()) / 1000.0,
				"requestBody":   reqBody,
				"responseBody":  respBody,
				"requestSize":   reqBuf.Len(),
				"responseSize":  rec.totalSize,
				"truncatedReq":  truncatedReq,
				"truncatedResp": truncatedResp,
			},
		})
	})
}

// cappedBuffer captures writes up to a max size, silently discarding the rest.
// Used to limit memory when recording request bodies without truncating the
// actual stream the handler reads.
type cappedBuffer struct {
	buf bytes.Buffer
	max int
}

func (cb *cappedBuffer) Write(p []byte) (int, error) {
	if cb.buf.Len() >= cb.max {
		return len(p), nil // discard, but report full write so TeeReader continues
	}
	remaining := cb.max - cb.buf.Len()
	if len(p) > remaining {
		cb.buf.Write(p[:remaining])
	} else {
		cb.buf.Write(p)
	}
	return len(p), nil
}

func (cb *cappedBuffer) String() string { return cb.buf.String() }
func (cb *cappedBuffer) Len() int       { return cb.buf.Len() }

// bodyRecorder wraps http.ResponseWriter to capture the status code and
// a prefix of the response body without interfering with normal writes.
type bodyRecorder struct {
	http.ResponseWriter
	status    int
	body      bytes.Buffer
	totalSize int
	wroteHead bool
}

func (br *bodyRecorder) WriteHeader(code int) {
	if !br.wroteHead {
		br.status = code
		br.wroteHead = true
	}
	br.ResponseWriter.WriteHeader(code)
}

func (br *bodyRecorder) Write(b []byte) (int, error) {
	// Write to the real client first.
	n, err := br.ResponseWriter.Write(b)
	br.totalSize += n

	// Capture up to maxBodyCapture bytes.
	if br.body.Len() < maxBodyCapture {
		remaining := maxBodyCapture - br.body.Len()
		capture := n
		if capture > remaining {
			capture = remaining
		}
		br.body.Write(b[:capture])
	}
	return n, err
}

// Flush implements http.Flusher so SSE streaming works through the recorder.
func (br *bodyRecorder) Flush() {
	if f, ok := br.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap returns the underlying ResponseWriter for http.ResponseController.
func (br *bodyRecorder) Unwrap() http.ResponseWriter {
	return br.ResponseWriter
}
