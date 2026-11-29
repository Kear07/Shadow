package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/kear07/ghost-server/internal/httputil"
)

// WebFetchTool fetches a URL and returns its content in the requested format.
type WebFetchTool struct{}

type webFetchParams struct {
	URL     string            `json:"url"`
	Method  string            `json:"method"`  // GET (default), POST, PUT, PATCH, DELETE, HEAD
	Headers map[string]string `json:"headers"` // custom request headers
	Body    string            `json:"body"`    // request body (for POST/PUT/PATCH)
	Format  string            `json:"format"`  // "markdown" (default), "text", "html"
	Timeout int               `json:"timeout"` // optional, seconds (max 120)
}

func (t *WebFetchTool) Name() string { return "webfetch" }

func (t *WebFetchTool) Description() string {
	return `Fetches content from a specified URL and returns it in the requested format.

Usage notes:
- The URL must be a fully-formed valid URL (e.g., "https://example.com")
- HTTP URLs will be automatically upgraded to HTTPS
- Supports all HTTP methods: GET (default), POST, PUT, PATCH, DELETE, HEAD
- Custom headers can be passed as key-value pairs
- Request body can be sent with POST, PUT, and PATCH methods
- Format options: "markdown" (default), "text", or "html"
- Results may be truncated if the content is very large (>100KB)
- Maximum timeout is 120 seconds (default 30s)
- Follows up to 10 redirects automatically`
}

func (t *WebFetchTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"url": {
				"type": "string",
				"description": "The URL to fetch content from"
			},
			"method": {
				"type": "string",
				"enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"],
				"default": "GET",
				"description": "HTTP method to use. Defaults to GET."
			},
			"headers": {
				"type": "object",
				"additionalProperties": { "type": "string" },
				"description": "Custom request headers as key-value pairs (e.g. {\"Authorization\": \"Bearer token\", \"Content-Type\": \"application/json\"})"
			},
			"body": {
				"type": "string",
				"description": "Request body for POST, PUT, and PATCH requests. For JSON, pass a JSON string."
			},
			"format": {
				"type": "string",
				"enum": ["markdown", "text", "html"],
				"default": "markdown",
				"description": "The format to return the content in. Defaults to markdown."
			},
			"timeout": {
				"type": "integer",
				"description": "Optional timeout in seconds (max 120, default 30)"
			}
		},
		"required": ["url"]
	}`)
}

const (
	maxResponseBytes = 100 * 1024 // 100KB
	maxTimeout       = 120
	defaultTimeout   = 30
	maxRedirects     = 10
)

// allowedMethods is the set of HTTP methods the tool accepts.
var allowedMethods = map[string]bool{
	"GET": true, "POST": true, "PUT": true, "PATCH": true, "DELETE": true, "HEAD": true,
}

func (t *WebFetchTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p webFetchParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.URL == "" {
		return &Result{Error: "url is required"}, nil
	}

	// Upgrade HTTP to HTTPS
	if strings.HasPrefix(p.URL, "http://") {
		p.URL = "https://" + strings.TrimPrefix(p.URL, "http://")
	}

	// Default method
	if p.Method == "" {
		p.Method = "GET"
	}
	p.Method = strings.ToUpper(p.Method)
	if !allowedMethods[p.Method] {
		return &Result{Error: fmt.Sprintf("unsupported method %q — use GET, POST, PUT, PATCH, DELETE, or HEAD", p.Method)}, nil
	}

	// Default format
	if p.Format == "" {
		p.Format = formatMarkdown
	}

	// Timeout
	timeout := defaultTimeout
	if p.Timeout > 0 {
		timeout = p.Timeout
	}
	if timeout > maxTimeout {
		timeout = maxTimeout
	}

	fetchCtx, cancel := context.WithTimeout(ctx, time.Duration(timeout)*time.Second)
	defer cancel()

	// Create HTTP client with redirect limit
	client := httputil.WrapClient(&http.Client{
		Timeout: time.Duration(timeout) * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxRedirects {
				return fmt.Errorf("too many redirects (max %d)", maxRedirects)
			}
			return nil
		},
	})

	// Build request body
	var bodyReader io.Reader
	if p.Body != "" && (p.Method == "POST" || p.Method == "PUT" || p.Method == "PATCH") {
		bodyReader = strings.NewReader(p.Body)
	}

	req, err := http.NewRequestWithContext(fetchCtx, p.Method, p.URL, bodyReader)
	if err != nil {
		return &Result{Error: "invalid URL: " + err.Error()}, nil
	}

	req.Header.Set("User-Agent", httputil.DefaultUserAgent+" (WebFetch)")
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")

	// Apply custom headers (after defaults so user can override)
	for k, v := range p.Headers {
		req.Header.Set(k, v)
	}

	resp, err := client.Do(req)
	if err != nil {
		return &Result{Error: "fetch failed: " + err.Error()}, nil
	}
	defer resp.Body.Close()

	// HEAD requests return no body — return status + headers
	if p.Method == "HEAD" {
		var sb strings.Builder
		fmt.Fprintf(&sb, "HTTP %d %s\n", resp.StatusCode, resp.Status)
		for k, vals := range resp.Header {
			for _, v := range vals {
				fmt.Fprintf(&sb, "%s: %s\n", k, v)
			}
		}
		return &Result{Output: sb.String()}, nil
	}

	if resp.StatusCode >= 400 {
		// Read error body for context (limited to 4KB)
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		errText := strings.TrimSpace(string(errBody))
		msg := fmt.Sprintf("HTTP %d %s", resp.StatusCode, resp.Status)
		if errText != "" {
			msg += "\n" + errText
		}
		return &Result{Error: msg}, nil
	}

	// Read body with size limit
	limitReader := io.LimitReader(resp.Body, maxResponseBytes+1)
	body, err := io.ReadAll(limitReader)
	if err != nil {
		return &Result{Error: "read body failed: " + err.Error()}, nil
	}

	truncated := false
	if len(body) > maxResponseBytes {
		body = body[:maxResponseBytes]
		truncated = true
	}

	// Ensure valid UTF-8
	content := string(body)
	if !utf8.ValidString(content) {
		// Replace invalid sequences
		content = strings.ToValidUTF8(content, "\uFFFD")
	}

	switch p.Format {
	case "html":
		// Return raw HTML
	case "text":
		content = htmlToText(content)
	case formatMarkdown:
		content = htmlToSimpleMarkdown(content)
	}

	if truncated {
		content += "\n\n[Content truncated - exceeded 100KB limit]"
	}

	return &Result{Output: content}, nil
}

// htmlToText strips all HTML tags and returns plain text.
func htmlToText(html string) string {
	var b strings.Builder
	inTag := false
	inScript := false
	inStyle := false

	lower := strings.ToLower(html)

	for i := 0; i < len(html); i++ {
		switch {
		case html[i] == '<':
			inTag = true
			// Check for script/style start
			rest := lower[i:]
			switch {
			case strings.HasPrefix(rest, "<script"):
				inScript = true
			case strings.HasPrefix(rest, "<style"):
				inStyle = true
			case strings.HasPrefix(rest, "</script"):
				inScript = false
			case strings.HasPrefix(rest, "</style"):
				inStyle = false
			}
		case html[i] == '>':
			inTag = false
		case !inTag && !inScript && !inStyle:
			b.WriteByte(html[i])
		}
	}

	// Decode common HTML entities
	text := b.String()
	text = strings.ReplaceAll(text, "&amp;", "&")
	text = strings.ReplaceAll(text, "&lt;", "<")
	text = strings.ReplaceAll(text, "&gt;", ">")
	text = strings.ReplaceAll(text, "&quot;", "\"")
	text = strings.ReplaceAll(text, "&#39;", "'")
	text = strings.ReplaceAll(text, "&nbsp;", " ")

	// Collapse multiple blank lines
	for strings.Contains(text, "\n\n\n") {
		text = strings.ReplaceAll(text, "\n\n\n", "\n\n")
	}

	return strings.TrimSpace(text)
}

// htmlToSimpleMarkdown does a basic HTML-to-Markdown conversion.
// For a production system we'd use a proper library, but this covers common cases.
func htmlToSimpleMarkdown(html string) string {
	// Remove script and style blocks first
	content := removeHTMLBlocks(html, "script")
	content = removeHTMLBlocks(content, "style")
	content = removeHTMLBlocks(content, "nav")
	content = removeHTMLBlocks(content, "footer")
	content = removeHTMLBlocks(content, "header")

	// Convert common block elements to markdown equivalents
	replacements := []struct {
		open, close, mdOpen, mdClose string
	}{
		{"<h1", "</h1>", "\n# ", "\n"},
		{"<h2", "</h2>", "\n## ", "\n"},
		{"<h3", "</h3>", "\n### ", "\n"},
		{"<h4", "</h4>", "\n#### ", "\n"},
		{"<h5", "</h5>", "\n##### ", "\n"},
		{"<h6", "</h6>", "\n###### ", "\n"},
		{"<strong", "</strong>", "**", "**"},
		{"<b>", "</b>", "**", "**"},
		{"<em", "</em>", "*", "*"},
		{"<i>", "</i>", "*", "*"},
		{"<code>", "</code>", "`", "`"},
		{"<p", "</p>", "\n", "\n"},
		{"<br", "", "\n", ""},
		{"<li", "</li>", "\n- ", ""},
		{"<blockquote", "</blockquote>", "\n> ", "\n"},
	}

	for _, r := range replacements {
		for {
			idx := strings.Index(strings.ToLower(content), r.open)
			if idx == -1 {
				break
			}

			// Find the closing > of the opening tag
			closeTag := strings.Index(content[idx:], ">")
			if closeTag == -1 {
				break
			}

			if r.close == "" {
				// Self-closing (like <br>)
				content = content[:idx] + r.mdOpen + content[idx+closeTag+1:]
			} else {
				// Find closing tag
				endIdx := strings.Index(strings.ToLower(content[idx+closeTag+1:]), r.close)
				if endIdx == -1 {
					break
				}
				endIdx += idx + closeTag + 1

				inner := content[idx+closeTag+1 : endIdx]
				content = content[:idx] + r.mdOpen + inner + r.mdClose + content[endIdx+len(r.close):]
			}

		}
	}

	// Convert <a href="...">text</a> to [text](url)
	content = convertLinks(content)

	// Convert <pre><code>...</code></pre> to code blocks
	content = convertCodeBlocks(content)

	// Strip remaining tags
	content = htmlToText(content)

	// Collapse whitespace
	for strings.Contains(content, "\n\n\n") {
		content = strings.ReplaceAll(content, "\n\n\n", "\n\n")
	}

	return strings.TrimSpace(content)
}

// removeHTMLBlocks removes all instances of <tag>...</tag> blocks.
func removeHTMLBlocks(html, tag string) string {
	result := html

	for {
		idx := strings.Index(strings.ToLower(result), "<"+tag)
		if idx == -1 {
			break
		}
		endTag := "</" + tag + ">"
		endIdx := strings.Index(strings.ToLower(result[idx:]), endTag)
		if endIdx == -1 {
			break
		}
		result = result[:idx] + result[idx+endIdx+len(endTag):]
	}
	return result
}

// convertLinks converts <a href="url">text</a> to [text](url)
func convertLinks(html string) string {
	result := html
	for {
		idx := strings.Index(strings.ToLower(result), "<a ")
		if idx == -1 {
			break
		}

		// Find href
		tagEnd := strings.Index(result[idx:], ">")
		if tagEnd == -1 {
			break
		}

		tag := result[idx : idx+tagEnd+1]
		hrefIdx := strings.Index(strings.ToLower(tag), "href=")
		if hrefIdx == -1 {
			// Remove the tag but keep content
			endA := strings.Index(strings.ToLower(result[idx:]), "</a>")
			if endA == -1 {
				break
			}
			inner := result[idx+tagEnd+1 : idx+endA]
			result = result[:idx] + inner + result[idx+endA+4:]
			continue
		}

		// Extract href value
		hrefStart := hrefIdx + 5
		var href string
		if hrefStart < len(tag) && (tag[hrefStart] == '"' || tag[hrefStart] == '\'') {
			quote := tag[hrefStart]
			hrefEnd := strings.IndexByte(tag[hrefStart+1:], quote)
			if hrefEnd != -1 {
				href = tag[hrefStart+1 : hrefStart+1+hrefEnd]
			}
		}

		// Find </a>
		endA := strings.Index(strings.ToLower(result[idx:]), "</a>")
		if endA == -1 {
			break
		}

		inner := result[idx+tagEnd+1 : idx+endA]
		if href != "" {
			result = result[:idx] + "[" + inner + "](" + href + ")" + result[idx+endA+4:]
		} else {
			result = result[:idx] + inner + result[idx+endA+4:]
		}
	}
	return result
}

// convertCodeBlocks converts <pre><code>...</code></pre> to markdown code blocks.
func convertCodeBlocks(html string) string {
	result := html
	for {
		idx := strings.Index(strings.ToLower(result), "<pre")
		if idx == -1 {
			break
		}
		endPre := strings.Index(strings.ToLower(result[idx:]), "</pre>")
		if endPre == -1 {
			break
		}

		// Find the actual content start (after <pre> and optional <code>)
		tagEnd := strings.Index(result[idx:], ">")
		if tagEnd == -1 {
			break
		}
		inner := result[idx+tagEnd+1 : idx+endPre]

		// Strip <code> wrapper if present
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(inner)), "<code") {
			codeEnd := strings.Index(inner, ">")
			if codeEnd != -1 {
				inner = inner[codeEnd+1:]
			}
			if strings.HasSuffix(strings.ToLower(strings.TrimSpace(inner)), "</code>") {
				codeCloseIdx := strings.LastIndex(strings.ToLower(inner), "</code>")
				inner = inner[:codeCloseIdx]
			}
		}

		result = result[:idx] + "\n```\n" + inner + "\n```\n" + result[idx+endPre+6:]
	}
	return result
}
