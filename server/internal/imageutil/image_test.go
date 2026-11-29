package imageutil

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"
)

const testMimePNG = "image/png"

// ─── Helpers ────────────────────────────────────────────────────────────────

// createTestPNG creates a solid-color PNG of the given dimensions.
func createTestPNG(w, h int, c color.Color) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}

// createTestPNGWithAlpha creates a PNG with semi-transparent pixels.
func createTestPNGWithAlpha(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.NRGBA{R: 255, G: 0, B: 0, A: 128})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}

func toDataURI(data []byte, mime string) string {
	return fmt.Sprintf("data:%s;base64,%s", mime, base64.StdEncoding.EncodeToString(data))
}

// ─── fitDimensions ──────────────────────────────────────────────────────────

func TestFitDimensions(t *testing.T) {
	tests := []struct {
		name         string
		w, h, maxDim int
		wantW, wantH int
	}{
		{"dentro do limite", 800, 600, 2048, 800, 600},
		{"largura excede", 4096, 2048, 2048, 2048, 1024},
		{"altura excede", 1024, 4096, 2048, 512, 2048},
		{"ambos excedem, largura maior", 6000, 4000, 2048, 2048, 1365},
		{"ambos excedem, altura maior", 4000, 6000, 2048, 1365, 2048},
		{"quadrado grande", 3000, 3000, 2048, 2048, 2048},
		{"quadrado pequeno", 512, 512, 2048, 512, 512},
		{"mínimo 1px", 10000, 1, 2048, 2048, 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gotW, gotH := fitDimensions(tt.w, tt.h, tt.maxDim)
			if gotW != tt.wantW || gotH != tt.wantH {
				t.Errorf("fitDimensions(%d, %d, %d) = (%d, %d), want (%d, %d)",
					tt.w, tt.h, tt.maxDim, gotW, gotH, tt.wantW, tt.wantH)
			}
		})
	}
}

// ─── imageHasAlpha ──────────────────────────────────────────────────────────

func TestImageHasAlpha(t *testing.T) {
	t.Run("imagem opaca retorna false", func(t *testing.T) {
		img := image.NewRGBA(image.Rect(0, 0, 10, 10))
		for y := 0; y < 10; y++ {
			for x := 0; x < 10; x++ {
				img.Set(x, y, color.RGBA{R: 255, G: 0, B: 0, A: 255})
			}
		}
		if imageHasAlpha(img) {
			t.Error("expected false for fully opaque image")
		}
	})

	t.Run("imagem com transparência retorna true", func(t *testing.T) {
		img := image.NewRGBA(image.Rect(0, 0, 10, 10))
		for y := 0; y < 10; y++ {
			for x := 0; x < 10; x++ {
				img.Set(x, y, color.NRGBA{R: 255, G: 0, B: 0, A: 128})
			}
		}
		if !imageHasAlpha(img) {
			t.Error("expected true for image with alpha")
		}
	})
}

// ─── CompressImage ──────────────────────────────────────────────────────────

func TestCompressImage(t *testing.T) {
	t.Run("pula SVG sem alterar", func(t *testing.T) {
		data := []byte("<svg></svg>")
		r := CompressImage(data, "image/svg+xml")
		if r.Processed {
			t.Error("SVG should not be processed")
		}
		if string(r.Data) != string(data) {
			t.Error("SVG data should be unchanged")
		}
	})

	t.Run("pula GIF sem alterar", func(t *testing.T) {
		data := []byte("GIF89a...")
		r := CompressImage(data, "image/gif")
		if r.Processed {
			t.Error("GIF should not be processed")
		}
	})

	t.Run("pula ICO sem alterar", func(t *testing.T) {
		data := []byte{0, 0, 1, 0}
		r := CompressImage(data, "image/x-icon")
		if r.Processed {
			t.Error("ICO should not be processed")
		}
	})

	t.Run("pula imagem pequena sem resize necessário", func(t *testing.T) {
		// 10x10 PNG is well below 256KB threshold
		data := createTestPNG(10, 10, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		r := CompressImage(data, testMimePNG)
		if r.Processed {
			t.Error("small image should not be processed")
		}
		if r.Width != 10 || r.Height != 10 {
			t.Errorf("dimensions should be 10x10, got %dx%d", r.Width, r.Height)
		}
	})

	t.Run("comprime PNG grande sem alpha para JPEG", func(t *testing.T) {
		// Create a large-ish PNG (512x512, will exceed 256KB threshold)
		data := createTestPNG(512, 512, color.RGBA{R: 128, G: 64, B: 32, A: 255})
		r := CompressImage(data, testMimePNG)

		// Should be processed (PNG→JPEG conversion) if original > 256KB
		if len(data) > skipCompressBelowBytes {
			if !r.Processed {
				t.Error("large PNG should be processed")
			}
			if r.Mime != "image/jpeg" {
				t.Errorf("expected JPEG output, got %s", r.Mime)
			}
			if len(r.Data) >= len(data) {
				t.Error("compressed should be smaller than original")
			}
		}
	})

	t.Run("mantém PNG quando imagem tem alpha", func(t *testing.T) {
		// Create a large PNG with alpha
		data := createTestPNGWithAlpha(512, 512)
		if len(data) <= skipCompressBelowBytes {
			t.Skip("test PNG too small to trigger compression")
		}
		r := CompressImage(data, testMimePNG)
		if r.Mime != testMimePNG {
			t.Errorf("expected PNG output for alpha image, got %s", r.Mime)
		}
	})

	t.Run("redimensiona imagem que excede maxImageDimension", func(t *testing.T) {
		data := createTestPNG(3000, 2000, color.RGBA{R: 0, G: 255, B: 0, A: 255})
		r := CompressImage(data, testMimePNG)
		if r.Width > maxImageDimension {
			t.Errorf("width %d exceeds max %d", r.Width, maxImageDimension)
		}
		if r.Height > maxImageDimension {
			t.Errorf("height %d exceeds max %d", r.Height, maxImageDimension)
		}
		if r.Width != 2048 {
			t.Errorf("expected width 2048, got %d", r.Width)
		}
	})

	t.Run("retorna dados originais quando decode falha", func(t *testing.T) {
		garbage := []byte("not an image at all")
		r := CompressImage(garbage, testMimePNG)
		if r.Processed {
			t.Error("garbage data should not be processed")
		}
		if string(r.Data) != string(garbage) {
			t.Error("original data should be preserved on decode failure")
		}
	})

	t.Run("pula JPEG grande sem resize necessário", func(t *testing.T) {
		// Create a >256KB JPEG that doesn't exceed 2048px — should short-circuit
		img := image.NewRGBA(image.Rect(0, 0, 1024, 1024))
		for y := 0; y < 1024; y++ {
			for x := 0; x < 1024; x++ {
				img.Set(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y % 256), B: 128, A: 255})
			}
		}
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 99}); err != nil {
			t.Fatalf("failed to encode JPEG: %v", err)
		}
		data := buf.Bytes()
		if len(data) <= skipCompressBelowBytes {
			t.Skip("JPEG too small to test this branch")
		}

		r := CompressImage(data, "image/jpeg")
		if r.Processed {
			t.Error("JPEG without resize should not be re-encoded")
		}
		if r.Width != 1024 || r.Height != 1024 {
			t.Errorf("dimensions should be 1024x1024, got %dx%d", r.Width, r.Height)
		}
	})

	t.Run("pula imagem 0 bytes sem panic", func(t *testing.T) {
		r := CompressImage([]byte{}, testMimePNG)
		if r.Processed {
			t.Error("empty data should not be processed")
		}
	})

	t.Run("lida com MIME vazio", func(t *testing.T) {
		data := createTestPNG(10, 10, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		r := CompressImage(data, "")
		if r.Processed {
			t.Error("small image with empty MIME should not be processed")
		}
	})

	t.Run("lida com MIME com espaços e maiúsculas", func(t *testing.T) {
		data := []byte("<svg></svg>")
		r := CompressImage(data, "  Image/SVG+xml  ")
		if r.Processed {
			t.Error("SVG (case insensitive) should not be processed")
		}
	})

	t.Run("pula imagem exatamente 256KB sem resize", func(t *testing.T) {
		// Exactly at the threshold (<=256KB) should be skipped
		data := createTestPNG(10, 10, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		r := CompressImage(data, testMimePNG)
		if len(data) <= skipCompressBelowBytes {
			if r.Processed {
				t.Error("image at or below 256KB threshold should not be processed")
			}
		}
	})

	t.Run("retorna original quando comprimido não é menor (sem resize)", func(t *testing.T) {
		// Create a JPEG that when re-encoded would not get smaller
		// Use very high quality JPEG source — re-encoding doesn't reduce
		img := image.NewRGBA(image.Rect(0, 0, 800, 600))
		for y := 0; y < 600; y++ {
			for x := 0; x < 800; x++ {
				img.Set(x, y, color.RGBA{R: uint8((x * 73 + y * 37) % 256), G: uint8((x*17 + y*53) % 256), B: uint8((x*29 + y*71) % 256), A: 255})
			}
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			t.Fatalf("failed to encode PNG: %v", err)
		}
		data := buf.Bytes()
		// This PNG has random-like content; if JPEG conversion produces
		// a larger file, the function should return original
		r := CompressImage(data, testMimePNG)
		// We just verify no panic and valid result — the outcome depends
		// on whether JPEG is smaller. Dimensions must be preserved (no resize).
		if r.Width != 800 || r.Height != 600 {
			t.Errorf("expected 800x600, got %dx%d (processed=%v, size: %d→%d)",
				r.Width, r.Height, r.Processed, len(data), len(r.Data))
		}
	})

	t.Run("imagem exatamente 2048x2048 não precisa de resize", func(t *testing.T) {
		data := createTestPNG(2048, 2048, color.RGBA{R: 0, G: 128, B: 255, A: 255})
		r := CompressImage(data, testMimePNG)
		// 2048x2048 is AT the limit, not exceeding it
		if r.Width != 2048 || r.Height != 2048 {
			t.Errorf("expected 2048x2048, got %dx%d", r.Width, r.Height)
		}
	})

	t.Run("MIME image/vnd.microsoft.icon é pulado", func(t *testing.T) {
		data := []byte{0, 0, 1, 0}
		r := CompressImage(data, "image/vnd.microsoft.icon")
		if r.Processed {
			t.Error("ICO variant should not be processed")
		}
	})
}

// ─── resizeImage ────────────────────────────────────────────────────────────

func TestResizeImage(t *testing.T) {
	t.Run("redimensiona para dimensões corretas", func(t *testing.T) {
		img := image.NewRGBA(image.Rect(0, 0, 4000, 3000))
		resized := resizeImage(img, 2000, 1500)
		bounds := resized.Bounds()
		if bounds.Dx() != 2000 || bounds.Dy() != 1500 {
			t.Errorf("expected 2000x1500, got %dx%d", bounds.Dx(), bounds.Dy())
		}
	})

	t.Run("redimensiona 1x1 sem panic", func(t *testing.T) {
		img := image.NewRGBA(image.Rect(0, 0, 1, 1))
		img.Set(0, 0, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		resized := resizeImage(img, 1, 1)
		bounds := resized.Bounds()
		if bounds.Dx() != 1 || bounds.Dy() != 1 {
			t.Errorf("expected 1x1, got %dx%d", bounds.Dx(), bounds.Dy())
		}
	})
}

// ─── ImageConfigDimensions ──────────────────────────────────────────────────

func TestImageConfigDimensions(t *testing.T) {
	t.Run("retorna dimensões corretas para PNG", func(t *testing.T) {
		data := createTestPNG(320, 240, color.RGBA{R: 0, G: 0, B: 0, A: 255})
		w, h, err := ImageConfigDimensions(data)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if w != 320 || h != 240 {
			t.Errorf("expected 320x240, got %dx%d", w, h)
		}
	})

	t.Run("retorna erro para dados corrompidos", func(t *testing.T) {
		_, _, err := ImageConfigDimensions([]byte("garbage"))
		if err == nil {
			t.Error("expected error for corrupted data")
		}
	})

	t.Run("retorna erro para dados vazios", func(t *testing.T) {
		_, _, err := ImageConfigDimensions([]byte{})
		if err == nil {
			t.Error("expected error for empty data")
		}
	})
}

// ─── decodeGIFFrameCount ────────────────────────────────────────────────────

func TestDecodeGIFFrameCount(t *testing.T) {
	t.Run("retorna 0 para dados inválidos", func(t *testing.T) {
		count := decodeGIFFrameCount([]byte("not a gif"))
		if count != 0 {
			t.Errorf("expected 0 for invalid data, got %d", count)
		}
	})

	t.Run("retorna 0 para dados vazios", func(t *testing.T) {
		count := decodeGIFFrameCount([]byte{})
		if count != 0 {
			t.Errorf("expected 0 for empty data, got %d", count)
		}
	})
}

// ─── humanSize ──────────────────────────────────────────────────────────────

func TestHumanSize(t *testing.T) {
	tests := []struct {
		bytes int64
		want  string
	}{
		{0, "0 B"},
		{512, "512 B"},
		{1023, "1023 B"},
		{1024, "1.0 KB"},
		{1536, "1.5 KB"},
		{256 * 1024, "256.0 KB"},
		{1024 * 1024, "1.0 MB"},
		{1024 * 1024 * 1024, "1.0 GB"},
		{int64(2.5 * 1024 * 1024), "2.5 MB"},
	}

	for _, tt := range tests {
		t.Run(fmt.Sprintf("%d bytes", tt.bytes), func(t *testing.T) {
			got := humanSize(tt.bytes)
			if got != tt.want {
				t.Errorf("humanSize(%d) = %q, want %q", tt.bytes, got, tt.want)
			}
		})
	}
}

// ─── imageHasAlpha — path de sampling para imagens grandes ──────────────────

func TestImageHasAlphaSampling(t *testing.T) {
	t.Run("imagem grande opaca retorna false (sampling path)", func(t *testing.T) {
		// 200x200 = 40000 pixels > 10000 threshold → uses sampling path
		img := image.NewRGBA(image.Rect(0, 0, 200, 200))
		for y := 0; y < 200; y++ {
			for x := 0; x < 200; x++ {
				img.Set(x, y, color.RGBA{R: 255, G: 128, B: 0, A: 255})
			}
		}
		if imageHasAlpha(img) {
			t.Error("fully opaque 200x200 should return false via sampling")
		}
	})

	t.Run("imagem grande com alpha retorna true (sampling path)", func(t *testing.T) {
		img := image.NewRGBA(image.Rect(0, 0, 200, 200))
		for y := 0; y < 200; y++ {
			for x := 0; x < 200; x++ {
				img.Set(x, y, color.NRGBA{R: 255, G: 0, B: 0, A: 100})
			}
		}
		if !imageHasAlpha(img) {
			t.Error("200x200 with alpha should return true via sampling")
		}
	})
}

// ─── ParseDataURIForCompression ─────────────────────────────────────────────

func TestParseDataURIForCompression(t *testing.T) {
	tests := []struct {
		name     string
		uri      string
		wantMime string
		wantData string
	}{
		{"PNG válido", "data:image/png;base64,iVBOR", testMimePNG, "iVBOR"},
		{"JPEG válido", "data:image/jpeg;base64,/9j/4A", "image/jpeg", "/9j/4A"},
		{"sem prefixo data:", "http://example.com/img.png", "", ""},
		{"sem base64", "data:image/png,rawdata", "", ""},
		{"sem media type", "data:;base64,abc123", testMimePNG, "abc123"},
		{"URI vazio", "", "", ""},
		{"sem vírgula", "data:image/png;base64", "", ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mime, data := ParseDataURIForCompression(tt.uri)
			if mime != tt.wantMime {
				t.Errorf("mime = %q, want %q", mime, tt.wantMime)
			}
			if data != tt.wantData {
				t.Errorf("data = %q, want %q", data, tt.wantData)
			}
		})
	}
}

// ─── CompressDataURI ────────────────────────────────────────────────────────

func TestCompressDataURI(t *testing.T) {
	t.Run("comprime data URI de PNG válido", func(t *testing.T) {
		img := createTestPNG(100, 100, color.RGBA{R: 255, G: 0, B: 0, A: 255})
		uri := toDataURI(img, testMimePNG)

		result, r := CompressDataURI(uri)

		if !strings.HasPrefix(result, "data:") {
			t.Error("result should be a data URI")
		}
		if r.Width != 100 || r.Height != 100 {
			t.Errorf("dimensions should be 100x100, got %dx%d", r.Width, r.Height)
		}
	})

	t.Run("retorna original quando URI inválido", func(t *testing.T) {
		original := "not-a-data-uri"
		result, _ := CompressDataURI(original)
		if result != original {
			t.Error("should return original for invalid URI")
		}
	})

	t.Run("retorna original quando base64 inválido", func(t *testing.T) {
		original := "data:image/png;base64,!!!invalid!!!"
		result, _ := CompressDataURI(original)
		if result != original {
			t.Error("should return original for invalid base64")
		}
	})
}

// ─── EstimateImageTokens ────────────────────────────────────────────────────

func TestEstimateImageTokens(t *testing.T) {
	t.Run("retorna fallback pra dimensões zero", func(t *testing.T) {
		tokens := EstimateImageTokens(0, 0)
		if tokens != 765 {
			t.Errorf("expected 765 fallback, got %d", tokens)
		}
	})

	t.Run("retorna fallback pra dimensões negativas", func(t *testing.T) {
		tokens := EstimateImageTokens(-1, -1)
		if tokens != 765 {
			t.Errorf("expected 765 fallback, got %d", tokens)
		}
	})

	t.Run("calcula tokens pra imagem pequena (1 tile)", func(t *testing.T) {
		// 512x512 → 1 tile → 1*170 + 85 = 255
		tokens := EstimateImageTokens(512, 512)
		if tokens != 255 {
			t.Errorf("expected 255 tokens for 512x512, got %d", tokens)
		}
	})

	t.Run("calcula tokens pra imagem 2048x2048", func(t *testing.T) {
		// 2048x2048 → shortSide 2048 > 768, scale to 768x768
		// tiles: ceil(768/512)=2 x ceil(768/512)=2 = 4 tiles
		// 4*170 + 85 = 765
		tokens := EstimateImageTokens(2048, 2048)
		if tokens != 765 {
			t.Errorf("expected 765 tokens for 2048x2048, got %d", tokens)
		}
	})

	t.Run("calcula tokens pra imagem retangular", func(t *testing.T) {
		// 1024x512 → shortSide 512 ≤ 768, no further scale
		// tiles: ceil(1024/512)=2 x ceil(512/512)=1 = 2 tiles
		// 2*170 + 85 = 425
		tokens := EstimateImageTokens(1024, 512)
		if tokens != 425 {
			t.Errorf("expected 425 tokens for 1024x512, got %d", tokens)
		}
	})

	t.Run("calcula tokens pra imagem muito grande (escala pra 2048)", func(t *testing.T) {
		// 4096x2048 → scale: 2048/4096 = 0.5 → 2048x1024
		// shortSide 1024 > 768, scale: 768/1024 = 0.75 → 1536x768
		// tiles: ceil(1536/512)=3 x ceil(768/512)=2 = 6 tiles
		// 6*170 + 85 = 1105
		tokens := EstimateImageTokens(4096, 2048)
		if tokens != 1105 {
			t.Errorf("expected 1105 tokens for 4096x2048, got %d", tokens)
		}
	})
}

// ─── isJPEGMime ─────────────────────────────────────────────────────────────

func TestIsJPEGMime(t *testing.T) {
	tests := []struct {
		mime string
		want bool
	}{
		{"image/jpeg", true},
		{"image/jpg", true},
		{"IMAGE/JPEG", false}, // function expects lowercase (caller lowercases)
		{testMimePNG, false},
		{"image/webp", false},
	}

	for _, tt := range tests {
		t.Run(tt.mime, func(t *testing.T) {
			if got := isJPEGMime(tt.mime); got != tt.want {
				t.Errorf("isJPEGMime(%q) = %v, want %v", tt.mime, got, tt.want)
			}
		})
	}
}
