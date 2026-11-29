package imageutil

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"log/slog"
	"strings"

	"golang.org/x/image/draw"
	// Registra decoder BMP para image.Decode reconhecer o formato.
	_ "golang.org/x/image/bmp"
	// Registra decoder WebP para image.Decode reconhecer o formato.
	_ "golang.org/x/image/webp"
)

// ---------------------------------------------------------------------------
// Compressão / redimensionamento de imagens para anexos de visão (vision).
//
// Objetivos:
//   - Reduzir consumo de tokens (APIs cobram por tile / resolução)
//   - Reduzir bandwidth (payloads base64 menores)
//   - Preservar qualidade visual pra OCR e legibilidade de screenshots
// ---------------------------------------------------------------------------

const (
	// maxImageDimension é a largura ou altura máxima (em pixels) das imagens
	// enviadas aos LLMs. Anthropic e OpenAI reescalam internamente acima de
	// ~2048px, então enviar mais pixels é desperdício puro.
	maxImageDimension = 2048

	// jpegQuality é a qualidade de encoding JPEG (1-100). 85 é o sweet spot:
	// visualmente lossless pra screenshots, com compressão ~10-20x sobre PNG.
	jpegQuality = 85

	// skipCompressBelowBytes pula compressão pra imagens já menores que este
	// threshold. Imagens pequenas (ícones, diagramas) ganham pouco com
	// re-encoding e podem perder qualidade.
	skipCompressBelowBytes = 256 * 1024 // 256 KB

	// maxDecodablePixels é o limite de segurança contra imagens com headers
	// maliciosos que declaram dimensões absurdas (ex: 100000x100000).
	// Decodificar uma imagem assim causaria alocação de ~40GB e OOM/DoS.
	// 50 megapixels (~8165x6124) cobre qualquer câmera razoável.
	maxDecodablePixels = 50_000_000
)

// CompressImageResult contains the output of a compression operation.
type CompressImageResult struct {
	Data      []byte
	Mime      string
	Width     int
	Height    int
	Processed bool // true if the image was actually resized or re-encoded
}

// skipResult is a convenience for returning an unprocessed result with optional
// known dimensions.
func skipResult(data []byte, mime string, w, h int) CompressImageResult {
	return CompressImageResult{Data: data, Mime: mime, Width: w, Height: h}
}

// shouldSkipFormat returns true for image formats that cannot be meaningfully
// compressed (vector, animated, icon). These are returned as-is.
func shouldSkipFormat(mime string) bool {
	return strings.Contains(mime, "svg") ||
		strings.Contains(mime, "gif") ||
		strings.Contains(mime, "x-icon") ||
		strings.Contains(mime, "ico")
}

// shouldSkipCompression decides whether compression can be skipped entirely
// based on image header analysis (size, format, dimensions).
// Returns (skip bool, result CompressImageResult) — if skip is true, use result directly.
func shouldSkipCompression(data []byte, mime string) (bool, CompressImageResult) {
	originalSize := len(data)

	if shouldSkipFormat(mime) {
		return true, skipResult(data, mime, 0, 0)
	}

	cfgW, cfgH, cfgErr := ImageConfigDimensions(data)
	needsResize := cfgErr == nil && (cfgW > maxImageDimension || cfgH > maxImageDimension)

	// OOM protection: refuse to decode absurdly large images.
	if cfgErr == nil && int64(cfgW)*int64(cfgH) > maxDecodablePixels {
		slog.Warn("CompressImage: image exceeds decodable pixel limit, skipping",
			"dimensions", fmt.Sprintf("%dx%d", cfgW, cfgH),
			"maxPixels", maxDecodablePixels)
		return true, skipResult(data, mime, cfgW, cfgH)
	}

	// Small images that don't need resize — skip.
	if originalSize <= skipCompressBelowBytes && !needsResize {
		return true, skipResult(data, mime, cfgW, cfgH)
	}

	// JPEG that doesn't need resize — already optimally encoded.
	if !needsResize && cfgErr == nil && isJPEGMime(mime) {
		slog.Debug("CompressImage: JPEG without resize, returning original",
			"dimensions", fmt.Sprintf("%dx%d", cfgW, cfgH),
			"size", humanSize(int64(originalSize)))
		return true, skipResult(data, mime, cfgW, cfgH)
	}

	return false, CompressImageResult{}
}

// CompressImage recebe bytes raw de imagem e um MIME type, retornando
// bytes otimizados e metadados.
//
// Fluxo:
//  1. Pula formatos não comprimíveis (SVG, GIF, ICO).
//  2. Pula imagens abaixo de skipCompressBelowBytes que não precisam de resize.
//  3. Decodifica, redimensiona se exceder maxImageDimension, e re-encoda
//     como JPEG (quality 85). Mantém PNG se tem alpha (transparência).
//  4. Só retorna a versão comprimida se for realmente menor (ou se houve resize).
//
// Em qualquer erro (imagem corrompida, formato desconhecido) retorna os dados
// originais inalterados — é uma otimização best-effort, nunca um bloqueio.
func CompressImage(data []byte, mime string) CompressImageResult {
	mime = strings.ToLower(strings.TrimSpace(mime))
	originalSize := len(data)

	if skip, result := shouldSkipCompression(data, mime); skip {
		return result
	}

	// Decode full image
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		slog.Debug("CompressImage: decode failed, returning original", "mime", mime, "err", err)
		return skipResult(data, mime, 0, 0)
	}

	bounds := img.Bounds()
	origW, origH := bounds.Dx(), bounds.Dy()
	width, height := origW, origH
	needsResize := origW > maxImageDimension || origH > maxImageDimension

	if needsResize {
		width, height = fitDimensions(origW, origH, maxImageDimension)
		img = resizeImage(img, width, height)
		slog.Debug("CompressImage: resized",
			"from", fmt.Sprintf("%dx%d", origW, origH),
			"to", fmt.Sprintf("%dx%d", width, height))
	}

	// Encode to output format
	originalMime := mime
	compressed, mime := encodeImage(img, mime)
	if compressed == nil {
		return skipResult(data, originalMime, origW, origH)
	}

	// Only use compressed if actually smaller OR if resize happened
	if !needsResize && len(compressed) >= originalSize {
		slog.Debug("CompressImage: compressed not smaller, returning original",
			"original", originalSize, "compressed", len(compressed))
		return skipResult(data, originalMime, width, height)
	}

	slog.Debug("CompressImage: compressed",
		"original", humanSize(int64(originalSize)),
		"compressed", humanSize(int64(len(compressed))),
		"ratio", fmt.Sprintf("%.1fx", float64(originalSize)/float64(len(compressed))),
		"dimensions", fmt.Sprintf("%dx%d", width, height),
	)

	return CompressImageResult{
		Data:      compressed,
		Mime:      mime,
		Width:     width,
		Height:    height,
		Processed: true,
	}
}

// encodeImage encodes img to JPEG (or PNG if alpha) and returns the bytes and
// the output MIME type. Returns nil bytes on encoding error.
func encodeImage(img image.Image, mime string) ([]byte, string) {
	hasAlpha := imageHasAlpha(img)
	var buf bytes.Buffer

	if hasAlpha {
		if err := png.Encode(&buf, img); err != nil {
			slog.Debug("CompressImage: PNG encode failed", "err", err)
			return nil, mime
		}
		return buf.Bytes(), "image/png"
	}

	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
		slog.Debug("CompressImage: JPEG encode failed", "err", err)
		return nil, mime
	}
	return buf.Bytes(), "image/jpeg"
}

// fitDimensions calcula novas largura e altura que cabem dentro de maxDim
// preservando o aspect ratio original.
func fitDimensions(w, h, maxDim int) (int, int) {
	if w <= maxDim && h <= maxDim {
		return w, h
	}
	if w >= h {
		newW := maxDim
		newH := int(float64(h) * float64(maxDim) / float64(w))
		if newH < 1 {
			newH = 1
		}
		return newW, newH
	}
	newH := maxDim
	newW := int(float64(w) * float64(maxDim) / float64(h))
	if newW < 1 {
		newW = 1
	}
	return newW, newH
}

// resizeImage escala img para as dimensões dadas usando interpolação
// ApproxBiLinear. É 6-8x mais rápido que CatmullRom com qualidade visual
// suficiente pra LLMs (visão/OCR).
func resizeImage(img image.Image, width, height int) image.Image {
	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.ApproxBiLinear.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Over, nil)
	return dst
}

// imageHasAlpha verifica se algum pixel da imagem tem transparência
// significativa (alpha < 255). Amostra até 10.000 pixels por performance.
func imageHasAlpha(img image.Image) bool {
	bounds := img.Bounds()
	w, h := bounds.Dx(), bounds.Dy()

	totalPixels := w * h
	if totalPixels <= 10_000 {
		for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
			for x := bounds.Min.X; x < bounds.Max.X; x++ {
				_, _, _, a := img.At(x, y).RGBA()
				if a < 0xFFFF {
					return true
				}
			}
		}
		return false
	}

	stepX := w / 100
	stepY := h / 100
	if stepX < 1 {
		stepX = 1
	}
	if stepY < 1 {
		stepY = 1
	}
	for y := bounds.Min.Y; y < bounds.Max.Y; y += stepY {
		for x := bounds.Min.X; x < bounds.Max.X; x += stepX {
			_, _, _, a := img.At(x, y).RGBA()
			if a < 0xFFFF {
				return true
			}
		}
	}
	return false
}

// ImageConfigDimensions retorna largura e altura decodificando apenas o
// header da imagem (sem decode completo dos pixels). Muito mais rápido.
func ImageConfigDimensions(data []byte) (int, int, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return 0, 0, err
	}
	return cfg.Width, cfg.Height, nil
}

// scaleToFit scales dimensions proportionally so that the larger side fits
// within maxDim. Returns original dimensions if already within bounds.
func scaleToFit(w, h, maxDim float64) (float64, float64) {
	if w <= maxDim && h <= maxDim {
		return w, h
	}
	scale := maxDim / max(w, h)
	return w * scale, h * scale
}

// scaleShortSide scales dimensions so that the shorter side equals target.
// Returns original dimensions if the shorter side is already ≤ target.
func scaleShortSide(w, h, target float64) (float64, float64) {
	shortSide := min(w, h)
	if shortSide <= target {
		return w, h
	}
	scale := target / shortSide
	return w * scale, h * scale
}

// EstimateImageTokens retorna uma contagem aproximada de tokens pra uma
// imagem com base nas dimensões em pixels. Segue o modelo de tiles do OpenAI:
//   - Imagem é escalada pra caber em 2048×2048 (já fazemos isso)
//   - Depois escalada pra que o menor lado seja 768px
//   - Dividida em tiles de 512×512
//   - Cada tile custa 170 tokens + 85 tokens base
func EstimateImageTokens(width, height int) int {
	if width <= 0 || height <= 0 {
		return 765 // fallback: assume ~1 tile
	}

	w, h := scaleToFit(float64(width), float64(height), 2048.0)
	w, h = scaleShortSide(w, h, 768.0)

	tilesX := (int(w) + 511) / 512
	tilesY := (int(h) + 511) / 512

	return tilesX*tilesY*170 + 85
}

// decodeGIFFrameCount retorna o número de frames de uma imagem GIF.
func decodeGIFFrameCount(data []byte) int {
	g, err := gif.DecodeAll(bytes.NewReader(data))
	if err != nil {
		return 0
	}
	return len(g.Image)
}

// isJPEGMime retorna true se o MIME type (já em lowercase) representa JPEG.
func isJPEGMime(mime string) bool {
	return strings.Contains(mime, "jpeg") || strings.Contains(mime, "jpg")
}

// ParseDataURIForCompression extrai media type e dados base64 de um data URI.
// Retorna ("image/png", "<base64data>") ou ("", "") em caso de falha.
func ParseDataURIForCompression(uri string) (mediaType, data string) {
	if !strings.HasPrefix(uri, "data:") {
		return "", ""
	}
	rest := strings.TrimPrefix(uri, "data:")
	parts := strings.SplitN(rest, ",", 2)
	if len(parts) != 2 {
		return "", ""
	}
	meta := parts[0]
	data = parts[1]

	if !strings.Contains(meta, ";base64") {
		return "", ""
	}

	mediaType = strings.TrimSuffix(meta, ";base64")
	if mediaType == "" {
		mediaType = "image/png"
	}
	return mediaType, data
}

// CompressDataURI recebe um data URI completo (data:image/png;base64,...),
// decodifica, comprime a imagem e retorna um novo data URI otimizado.
// Se não conseguir parsear ou decodificar, retorna o original inalterado.
func CompressDataURI(dataURI string) (result string, r CompressImageResult) {
	mimeType, b64data := ParseDataURIForCompression(dataURI)
	if b64data == "" {
		return dataURI, CompressImageResult{}
	}

	raw, err := base64.StdEncoding.DecodeString(b64data)
	if err != nil {
		return dataURI, CompressImageResult{}
	}

	r = CompressImage(raw, mimeType)
	b64 := base64.StdEncoding.EncodeToString(r.Data)
	result = fmt.Sprintf("data:%s;base64,%s", r.Mime, b64)
	return result, r
}

// humanSize formats bytes into a human-readable string (local copy to avoid
// circular dependency with engine package).
func humanSize(bytes int64) string {
	if bytes < 1024 {
		return fmt.Sprintf("%d B", bytes)
	}
	if bytes < 1024*1024 {
		return fmt.Sprintf("%.1f KB", float64(bytes)/1024)
	}
	if bytes < 1024*1024*1024 {
		return fmt.Sprintf("%.1f MB", float64(bytes)/(1024*1024))
	}
	return fmt.Sprintf("%.1f GB", float64(bytes)/(1024*1024*1024))
}
