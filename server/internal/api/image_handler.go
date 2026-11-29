package api

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/kear07/ghost-server/internal/imageutil"
	"github.com/kear07/ghost-server/internal/telemetry"
)

const (
	maxImageUploadSize = 50 << 20 // 50MB safety limit for image uploads

	contentTypeJSON = "application/json"
	contentTypeKey  = "Content-Type"
	fallbackMime    = "image/png"
)

// compressImageRequest is the JSON body for data URI input.
type compressImageRequest struct {
	DataURI string `json:"dataUri"`
}

// compressImageResponse is the JSON response from POST /image/compress.
type compressImageResponse struct {
	DataURI        string `json:"dataUri"`
	OriginalSize   int    `json:"originalSize"`
	CompressedSize int    `json:"compressedSize"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	Processed      bool   `json:"processed"`
}

// writeJSONError writes a JSON error response, properly escaping the message.
func writeJSONError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set(contentTypeKey, contentTypeJSON)
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

// parseMultipartImage extracts raw image bytes and MIME type from a
// multipart/form-data request (Electron binary upload path).
func parseMultipartImage(r *http.Request) ([]byte, string, int, error) {
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return nil, "", http.StatusBadRequest, fmt.Errorf("failed to parse multipart: %w", err)
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		return nil, "", http.StatusBadRequest, fmt.Errorf("missing 'file' field in multipart form")
	}
	defer file.Close()

	rawData, err := io.ReadAll(io.LimitReader(file, maxImageUploadSize+1))
	if err != nil {
		return nil, "", http.StatusInternalServerError, fmt.Errorf("failed to read file: %w", err)
	}
	if len(rawData) > maxImageUploadSize {
		return nil, "", http.StatusRequestEntityTooLarge, fmt.Errorf("file too large (max 50MB)")
	}

	mimeType := header.Header.Get(contentTypeKey)
	if mimeType == "" {
		mimeType = fallbackMime
	}
	return rawData, mimeType, 0, nil
}

// parseJSONImage extracts raw image bytes and MIME type from an
// application/json request containing a data URI (Web path).
func parseJSONImage(r *http.Request) ([]byte, string, int, error) {
	var req compressImageRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, maxImageUploadSize+1)).Decode(&req); err != nil {
		return nil, "", http.StatusBadRequest, fmt.Errorf("invalid JSON: %w", err)
	}
	if req.DataURI == "" {
		return nil, "", http.StatusBadRequest, fmt.Errorf("missing 'dataUri' field")
	}

	mt, b64data := imageutil.ParseDataURIForCompression(req.DataURI)
	if b64data == "" {
		return nil, "", http.StatusBadRequest, fmt.Errorf("invalid data URI format")
	}

	rawData, err := base64.StdEncoding.DecodeString(b64data)
	if err != nil {
		return nil, "", http.StatusBadRequest, fmt.Errorf("invalid base64: %w", err)
	}
	return rawData, mt, 0, nil
}

// handleCompressImage returns an http.HandlerFunc that compresses images.
//
// Accepts two input modes:
//   - multipart/form-data with a "file" field (binary upload, used by Electron)
//   - application/json with a "dataUri" field (base64 data URI, used by Web)
//
// Returns JSON with the compressed data URI and metadata.
func handleCompressImage(tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ct := r.Header.Get(contentTypeKey)

		var rawData []byte
		var mimeType string
		var errCode int
		var err error

		switch {
		case strings.HasPrefix(ct, "multipart/form-data"):
			rawData, mimeType, errCode, err = parseMultipartImage(r)
			if err == nil {
				defer r.MultipartForm.RemoveAll()
			}
		case strings.HasPrefix(ct, contentTypeJSON):
			rawData, mimeType, errCode, err = parseJSONImage(r)
		default:
			writeJSONError(w, "unsupported Content-Type; use multipart/form-data or application/json", http.StatusUnsupportedMediaType)
			return
		}

		if err != nil {
			writeJSONError(w, err.Error(), errCode)
			return
		}
		originalSize := len(rawData)

		// Compress
		result := imageutil.CompressImage(rawData, mimeType)

		b64 := base64.StdEncoding.EncodeToString(result.Data)
		dataURI := fmt.Sprintf("data:%s;base64,%s", result.Mime, b64)

		compressedSize := len(result.Data)
		resp := compressImageResponse{
			DataURI:        dataURI,
			OriginalSize:   originalSize,
			CompressedSize: compressedSize,
			Width:          result.Width,
			Height:         result.Height,
			Processed:      result.Processed,
		}

		slog.Debug("image/compress",
			"originalSize", originalSize,
			"compressedSize", compressedSize,
			"processed", result.Processed,
			"dimensions", fmt.Sprintf("%dx%d", result.Width, result.Height),
		)

		if tc != nil {
			attrs := map[string]string{
				"mime":           result.Mime,
				"processed":      strconv.FormatBool(result.Processed),
				"original_size":  strconv.Itoa(originalSize),
				"compressed_size": strconv.Itoa(compressedSize),
				"dimensions":     fmt.Sprintf("%dx%d", result.Width, result.Height),
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventImageCompressed,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: attrs,
			})
			tc.Count("feature.image.compress", 1, attrs)
		}

		w.Header().Set(contentTypeKey, contentTypeJSON)
		json.NewEncoder(w).Encode(resp)
	}
}
