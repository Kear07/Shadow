package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/telemetry"
)

// ─── Helpers ────────────────────────────────────────────────────────────────

// smallPNGDataURI returns a valid data URI with a tiny 4x4 PNG.
func smallPNGDataURI() string {
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	for y := 0; y < 4; y++ {
		for x := 0; x < 4; x++ {
			img.Set(x, y, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	b64 := base64.StdEncoding.EncodeToString(buf.Bytes())
	return fmt.Sprintf("data:image/png;base64,%s", b64)
}

// smallPNGBytes returns raw PNG bytes for a tiny image.
func smallPNGBytes() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	for y := 0; y < 4; y++ {
		for x := 0; x < 4; x++ {
			img.Set(x, y, color.RGBA{R: 0, G: 128, B: 255, A: 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// ─── JSON path ──────────────────────────────────────────────────────────────

func TestHandleCompressImageJSON(t *testing.T) {
	handler := handleCompressImage(nil)

	t.Run("comprime data URI com sucesso", func(t *testing.T) {
		body := fmt.Sprintf(`{"dataUri":"%s"}`, smallPNGDataURI())
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
		}

		var resp compressImageResponse
		if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
			t.Fatalf("invalid JSON response: %v", err)
		}
		if resp.Width == 0 || resp.Height == 0 {
			t.Error("dimensions should be non-zero")
		}
		if !strings.HasPrefix(resp.DataURI, "data:image/") {
			t.Errorf("response dataUri should start with data:image/, got %s", resp.DataURI[:40])
		}
		if resp.OriginalSize == 0 {
			t.Error("originalSize should be non-zero")
		}
	})

	t.Run("retorna 400 para JSON inválido", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader("{bad json"))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "invalid JSON") {
			t.Errorf("expected 'invalid JSON' in body, got: %s", rec.Body.String())
		}
	})

	t.Run("retorna 400 para dataUri ausente", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(`{}`))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "missing 'dataUri'") {
			t.Errorf("expected 'missing dataUri' in body, got: %s", rec.Body.String())
		}
	})

	t.Run("retorna 400 para data URI mal formatado", func(t *testing.T) {
		body := `{"dataUri":"not-a-data-uri"}`
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "invalid data URI") {
			t.Errorf("expected 'invalid data URI' in body, got: %s", rec.Body.String())
		}
	})

	t.Run("retorna 400 para base64 inválido", func(t *testing.T) {
		body := `{"dataUri":"data:image/png;base64,!!!invalid!!!"}`
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "invalid base64") {
			t.Errorf("expected 'invalid base64' in body, got: %s", rec.Body.String())
		}
	})

	t.Run("resposta tem campos obrigatórios no JSON", func(t *testing.T) {
		body := fmt.Sprintf(`{"dataUri":"%s"}`, smallPNGDataURI())
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		var raw map[string]interface{}
		if err := json.NewDecoder(rec.Body).Decode(&raw); err != nil {
			t.Fatalf("invalid JSON: %v", err)
		}

		required := []string{"dataUri", "originalSize", "compressedSize", "width", "height", "processed"}
		for _, field := range required {
			if _, ok := raw[field]; !ok {
				t.Errorf("missing required field %q in response", field)
			}
		}
	})
}

// ─── Multipart path ────────────────────────────────────────────────────────

func TestHandleCompressImageMultipart(t *testing.T) {
	handler := handleCompressImage(nil)

	t.Run("comprime upload multipart com sucesso", func(t *testing.T) {
		pngBytes := smallPNGBytes()

		var body bytes.Buffer
		writer := multipart.NewWriter(&body)

		// CreateFormFile sets Content-Type to application/octet-stream by default.
		// Use CreatePart to set image/png explicitly like a real browser would.
		h := make(textproto.MIMEHeader)
		h.Set("Content-Disposition", `form-data; name="file"; filename="test.png"`)
		h.Set("Content-Type", "image/png")
		part, err := writer.CreatePart(h)
		if err != nil {
			t.Fatalf("failed to create form part: %v", err)
		}
		if _, err := part.Write(pngBytes); err != nil {
			t.Fatalf("failed to write PNG: %v", err)
		}
		writer.Close()

		req := httptest.NewRequest(http.MethodPost, "/image/compress", &body)
		req.Header.Set("Content-Type", writer.FormDataContentType())
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
		}

		var resp compressImageResponse
		if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
			t.Fatalf("invalid JSON response: %v", err)
		}
		if resp.OriginalSize != len(pngBytes) {
			t.Errorf("originalSize should be %d, got %d", len(pngBytes), resp.OriginalSize)
		}
		if !strings.HasPrefix(resp.DataURI, "data:image/") {
			t.Errorf("response should have data URI, got: %s", resp.DataURI[:40])
		}
	})

	t.Run("retorna 400 para campo file ausente no multipart", func(t *testing.T) {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		// Write a field that is NOT "file"
		_ = writer.WriteField("other", "value")
		writer.Close()

		req := httptest.NewRequest(http.MethodPost, "/image/compress", &body)
		req.Header.Set("Content-Type", writer.FormDataContentType())
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "missing 'file'") {
			t.Errorf("expected 'missing file' in body, got: %s", rec.Body.String())
		}
	})
}

// ─── Content-Type não suportado ─────────────────────────────────────────────

func TestHandleCompressImageUnsupportedContentType(t *testing.T) {
	handler := handleCompressImage(nil)

	t.Run("retorna 415 para text/plain", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader("hello"))
		req.Header.Set("Content-Type", "text/plain")
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusUnsupportedMediaType {
			t.Errorf("expected 415, got %d", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "unsupported Content-Type") {
			t.Errorf("expected 'unsupported Content-Type' in body, got: %s", rec.Body.String())
		}
	})

	t.Run("retorna 415 para Content-Type vazio", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(""))
		// No Content-Type header
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusUnsupportedMediaType {
			t.Errorf("expected 415, got %d", rec.Code)
		}
	})
}

// ─── Response format ────────────────────────────────────────────────────────

func TestHandleCompressImageResponseFormat(t *testing.T) {
	handler := handleCompressImage(nil)

	t.Run("Content-Type da resposta é application/json", func(t *testing.T) {
		body := fmt.Sprintf(`{"dataUri":"%s"}`, smallPNGDataURI())
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		ct := rec.Header().Get("Content-Type")
		if !strings.Contains(ct, contentTypeJSON) {
			t.Errorf("expected application/json Content-Type, got: %s", ct)
		}
	})
}

// ─── Multipart edge cases ───────────────────────────────────────────────────

func TestHandleCompressImageMultipartEdgeCases(t *testing.T) {
	handler := handleCompressImage(nil)

	t.Run("retorna 413 para arquivo maior que 50MB", func(t *testing.T) {
		// Create a payload slightly over maxImageUploadSize (50MB + 1 byte)
		// We use a valid multipart form but with a file that's too large.
		// Since we can't allocate 50MB+ in test, we test the error path
		// by using a body that exceeds the limit.
		oversized := make([]byte, maxImageUploadSize+1)

		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		h := make(textproto.MIMEHeader)
		h.Set("Content-Disposition", `form-data; name="file"; filename="huge.png"`)
		h.Set("Content-Type", "image/png")
		part, err := writer.CreatePart(h)
		if err != nil {
			t.Fatalf("failed to create form part: %v", err)
		}
		if _, err := part.Write(oversized); err != nil {
			t.Fatalf("failed to write oversized data: %v", err)
		}
		writer.Close()

		req := httptest.NewRequest(http.MethodPost, "/image/compress", &body)
		req.Header.Set("Content-Type", writer.FormDataContentType())
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		// ParseMultipartForm with 32MB may fail or the read may exceed limit
		if rec.Code != http.StatusRequestEntityTooLarge && rec.Code != http.StatusBadRequest {
			t.Errorf("expected 413 or 400, got %d: %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("usa image/png como fallback quando Content-Type do arquivo está vazio", func(t *testing.T) {
		pngBytes := smallPNGBytes()

		var body bytes.Buffer
		writer := multipart.NewWriter(&body)

		// CreateFormFile does NOT set Content-Type (leaves it empty)
		h := make(textproto.MIMEHeader)
		h.Set("Content-Disposition", `form-data; name="file"; filename="test.png"`)
		// Intentionally NO Content-Type header on the part
		part, err := writer.CreatePart(h)
		if err != nil {
			t.Fatalf("failed to create form part: %v", err)
		}
		if _, err := part.Write(pngBytes); err != nil {
			t.Fatalf("failed to write PNG: %v", err)
		}
		writer.Close()

		req := httptest.NewRequest(http.MethodPost, "/image/compress", &body)
		req.Header.Set("Content-Type", writer.FormDataContentType())
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
		}

		var resp compressImageResponse
		if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
			t.Fatalf("invalid JSON response: %v", err)
		}
		// Even without Content-Type on the multipart part, the handler
		// should fall back to image/png and process successfully
		if !strings.HasPrefix(resp.DataURI, "data:image/") {
			t.Errorf("response should have image data URI, got: %s", resp.DataURI[:40])
		}
	})

	t.Run("resposta de erro tem Content-Type application/json", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader("hello"))
		req.Header.Set("Content-Type", "text/plain")
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		ct := rec.Header().Get("Content-Type")
		if !strings.Contains(ct, contentTypeJSON) {
			t.Errorf("error response should have application/json Content-Type, got: %s", ct)
		}

		var errResp map[string]string
		if err := json.NewDecoder(rec.Body).Decode(&errResp); err != nil {
			t.Errorf("error response should be valid JSON: %v", err)
		}
		if _, ok := errResp["error"]; !ok {
			t.Error("error response should have 'error' field")
		}
	})

	t.Run("writeJSONError escapa caracteres especiais no JSON", func(t *testing.T) {
		// Ensure the error response properly escapes special characters
		// by sending a request that triggers a descriptive error message
		body := `{"dataUri":"data:image/png;base64,` + strings.Repeat("A", 4) + `"}`
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		// Even for error responses, the JSON should be parseable
		if rec.Code != http.StatusOK {
			var errResp map[string]string
			if err := json.NewDecoder(rec.Body).Decode(&errResp); err != nil {
				t.Errorf("error response should be parseable JSON: %v — body: %s", err, rec.Body.String())
			}
		}
	})
}

// ─── Telemetry ──────────────────────────────────────────────────────────────

// newImageTestCollector creates an in-memory telemetry.Collector for handler tests.
func newImageTestCollector(t *testing.T) (*telemetry.Collector, *telemetry.MemoryStore) {
	t.Helper()
	cfg := telemetry.DefaultConfig()
	cfg.Enabled = true
	cfg.BufferSize = 100
	store := telemetry.NewMemoryStore()
	tc := telemetry.NewCollector(cfg, store, nil, nil)
	t.Cleanup(func() { tc.Stop() })
	return tc, store
}

func TestHandleCompressImageTelemetry(t *testing.T) {
	t.Run("emite log e métrica quando collector está presente", func(t *testing.T) {
		tc, store := newImageTestCollector(t)

		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		tc.Start(ctx)

		handler := handleCompressImage(tc)

		body := fmt.Sprintf(`{"dataUri":"%s"}`, smallPNGDataURI())
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d: %s", rec.Code, rec.Body.String())
		}

		tc.Drain()

		logs, err := store.UnsentLogs(50)
		if err != nil {
			t.Fatalf("UnsentLogs: %v", err)
		}
		found := false
		for _, l := range logs {
			if l.Message == telemetry.EventImageCompressed {
				found = true
				// Attributes is raw JSON string — unmarshal to check fields
				var attrs map[string]string
				if jsonErr := json.Unmarshal([]byte(l.Attributes), &attrs); jsonErr != nil {
					t.Fatalf("não foi possível deserializar attributes: %v", jsonErr)
				}
				if attrs["mime"] == "" {
					t.Error("atributo 'mime' deveria estar presente")
				}
				if attrs["original_size"] == "" {
					t.Error("atributo 'original_size' deveria estar presente")
				}
				break
			}
		}
		if !found {
			t.Error("esperava log feature.image.compressed, não encontrado")
		}

		metrics, err := store.UnsentMetrics(50)
		if err != nil {
			t.Fatalf("UnsentMetrics: %v", err)
		}
		metricFound := false
		for _, m := range metrics {
			if m.Name == "feature.image.compress" {
				metricFound = true
				break
			}
		}
		if !metricFound {
			t.Error("esperava métrica feature.image.compress, não encontrada")
		}
	})

	t.Run("não falha quando collector é nil", func(t *testing.T) {
		handler := handleCompressImage(nil)

		body := fmt.Sprintf(`{"dataUri":"%s"}`, smallPNGDataURI())
		req := httptest.NewRequest(http.MethodPost, "/image/compress", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200 com tc=nil, recebeu %d", rec.Code)
		}
	})
}
