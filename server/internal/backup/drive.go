package backup

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"strconv"
	"time"
)

const (
	defaultFilesURL  = "https://www.googleapis.com/drive/v3/files"
	defaultUploadURL = "https://www.googleapis.com/upload/drive/v3/files"
	appDataFolder    = "appDataFolder"
	backupMIME       = "application/gzip"
	maxListResults   = 100

	errGetToken       = "drive: get token: %w"
	headerContentType = "Content-Type"
	authBearerPrefix  = "Bearer "
)

// TokenSource provides an OAuth access token for Google API requests.
// Named after oauth2.TokenSource — the Go ecosystem standard for token providers.
type TokenSource interface { //nolint:revive,stylecheck // TokenSource follows oauth2.TokenSource naming convention
	AccessToken() (string, error)
}

// driveFile mirrors relevant fields from the Drive API v3 files resource.
type driveFile struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Size        string            `json:"size,omitempty"`
	CreatedTime string            `json:"createdTime"`
	Properties  map[string]string `json:"properties,omitempty"`
}

type driveFileList struct {
	Files         []driveFile `json:"files"`
	NextPageToken string      `json:"nextPageToken,omitempty"`
}

// DriveStorage implements CloudStorage using Google Drive API v3.
// Files are stored in the appDataFolder (invisible to the user, app-isolated).
type DriveStorage struct {
	http      *http.Client
	token     TokenSource
	filesURL  string // overridable for tests
	uploadURL string // overridable for tests
}

// allowedDriveHosts restricts SSRF surface — only Google API endpoints are allowed.
var allowedDriveHosts = map[string]bool{
	"www.googleapis.com": true,
	"localhost":          true, // test servers
	"127.0.0.1":         true, // test servers
}

// validateDriveURL checks that a URL targets an allowed Google API host.
func validateDriveURL(rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil {
		return fmt.Errorf("drive: invalid URL: %w", err)
	}
	if !allowedDriveHosts[u.Hostname()] {
		return fmt.Errorf("drive: disallowed host %q", u.Hostname())
	}
	return nil
}

// NewDriveStorage creates a new Drive-backed CloudStorage.
func NewDriveStorage(httpClient *http.Client, ts TokenSource) *DriveStorage {
	return &DriveStorage{
		http:      httpClient,
		token:     ts,
		filesURL:  defaultFilesURL,
		uploadURL: defaultUploadURL,
	}
}

// Upload uploads a file to Google Drive's appDataFolder.
// metadata keys are stored as Drive file properties.
// Returns the created file's Drive ID.
func (d *DriveStorage) Upload(ctx context.Context, filename string, data io.Reader, _ int64, metadata map[string]string) (string, error) {
	token, err := d.token.AccessToken()
	if err != nil {
		return "", fmt.Errorf(errGetToken, err)
	}

	meta := map[string]interface{}{
		"name":       filename,
		"parents":    []string{appDataFolder},
		"mimeType":   backupMIME,
		"properties": metadata,
	}
	metaJSON, err := json.Marshal(meta)
	if err != nil {
		return "", fmt.Errorf("drive: marshal metadata: %w", err)
	}

	// Stream the multipart body via io.Pipe to avoid buffering the entire
	// archive in memory. The writer goroutine feeds the pipe while
	// http.Request reads from the other end.
	pr, pw := io.Pipe()
	writer := multipart.NewWriter(pw)

	go func() {
		var writeErr error
		defer func() { pw.CloseWithError(writeErr) }() //nolint:errcheck // pipe cleanup

		// Part 1: metadata.
		metaHeader := make(textproto.MIMEHeader)
		metaHeader.Set(headerContentType, "application/json; charset=UTF-8")
		metaPart, err := writer.CreatePart(metaHeader)
		if err != nil {
			writeErr = fmt.Errorf("drive: create meta part: %w", err)
			return
		}
		if _, err := metaPart.Write(metaJSON); err != nil {
			writeErr = fmt.Errorf("drive: write meta: %w", err)
			return
		}

		// Part 2: file content.
		fileHeader := make(textproto.MIMEHeader)
		fileHeader.Set(headerContentType, backupMIME)
		filePart, err := writer.CreatePart(fileHeader)
		if err != nil {
			writeErr = fmt.Errorf("drive: create file part: %w", err)
			return
		}
		if _, err := io.Copy(filePart, data); err != nil {
			writeErr = fmt.Errorf("drive: copy file data: %w", err)
			return
		}
		writeErr = writer.Close()
	}()

	uploadURL := d.uploadURL + "?uploadType=multipart&fields=id,name,size,createdTime,properties"
	if err := validateDriveURL(uploadURL); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, pr)
	if err != nil {
		return "", fmt.Errorf("drive: create request: %w", err)
	}
	req.Header.Set("Authorization", authBearerPrefix+token)
	req.Header.Set(headerContentType, writer.FormDataContentType())

	resp, err := d.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("drive: upload: %w", err)
	}
	defer resp.Body.Close() //nolint:errcheck // cleanup

	if resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(resp.Body) //nolint:errcheck // best-effort error body
		return "", fmt.Errorf("drive: upload returned %d: %s", resp.StatusCode, string(respBody))
	}

	var created driveFile
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		return "", fmt.Errorf("drive: decode response: %w", err)
	}

	slog.Info("drive: uploaded", "id", created.ID, "name", filename)
	return created.ID, nil
}

// Download downloads a file from Google Drive by ID.
func (d *DriveStorage) Download(ctx context.Context, fileID string) (io.ReadCloser, error) {
	token, err := d.token.AccessToken()
	if err != nil {
		return nil, fmt.Errorf(errGetToken, err)
	}

	dlURL := fmt.Sprintf("%s/%s?alt=media", d.filesURL, url.PathEscape(fileID))
	if err := validateDriveURL(dlURL); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, dlURL, nil)
	if err != nil {
		return nil, fmt.Errorf("drive: create request: %w", err)
	}
	req.Header.Set("Authorization", authBearerPrefix+token)

	resp, err := d.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("drive: download: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		resp.Body.Close() //nolint:errcheck // cleanup
		return nil, fmt.Errorf("drive: download returned %d", resp.StatusCode)
	}
	return resp.Body, nil
}

// List returns all backup files in the appDataFolder, newest first.
func (d *DriveStorage) List(ctx context.Context) ([]BackupEntry, error) {
	token, err := d.token.AccessToken()
	if err != nil {
		return nil, fmt.Errorf(errGetToken, err)
	}

	var entries []BackupEntry
	pageToken := ""

	for {
		body, nextToken, err := d.fetchListPage(ctx, token, pageToken)
		if err != nil {
			return nil, err
		}

		var fl driveFileList
		if err := json.Unmarshal(body, &fl); err != nil {
			return nil, fmt.Errorf("drive: decode list: %w", err)
		}

		for _, f := range fl.Files {
			entries = append(entries, driveFileToEntry(f))
		}

		if nextToken == "" {
			break
		}
		pageToken = nextToken
	}

	return entries, nil
}

// fetchListPage fetches a single page of files from Drive and returns the raw
// body along with the next page token (empty if no more pages).
func (d *DriveStorage) fetchListPage(ctx context.Context, token, pageToken string) ([]byte, string, error) {
	params := url.Values{
		"spaces":   {appDataFolder},
		"fields":   {"files(id,name,size,createdTime,properties),nextPageToken"},
		"orderBy":  {"createdTime desc"},
		"pageSize": {strconv.Itoa(maxListResults)},
	}
	if pageToken != "" {
		params.Set("pageToken", pageToken)
	}

	listURL := d.filesURL + "?" + params.Encode()
		if err := validateDriveURL(listURL); err != nil {
			return nil, "", err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, listURL, nil)
	if err != nil {
		return nil, "", fmt.Errorf("drive: create list request: %w", err)
	}
	req.Header.Set("Authorization", authBearerPrefix+token)

	resp, err := d.http.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("drive: list: %w", err)
	}

	body, readErr := io.ReadAll(resp.Body)
	resp.Body.Close() //nolint:errcheck // cleanup

	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("drive: list returned %d: %s", resp.StatusCode, string(body))
	}
	if readErr != nil {
		return nil, "", fmt.Errorf("drive: read list body: %w", readErr)
	}

	var fl driveFileList
	if err := json.Unmarshal(body, &fl); err != nil {
		return nil, "", fmt.Errorf("drive: decode list page: %w", err)
	}

	return body, fl.NextPageToken, nil
}

// Delete removes a file from Google Drive. Idempotent (404 is not an error).
func (d *DriveStorage) Delete(ctx context.Context, fileID string) error {
	token, err := d.token.AccessToken()
	if err != nil {
		return fmt.Errorf(errGetToken, err)
	}

	delURL := fmt.Sprintf("%s/%s", d.filesURL, url.PathEscape(fileID))
	if err := validateDriveURL(delURL); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, delURL, nil)
	if err != nil {
		return fmt.Errorf("drive: create delete request: %w", err)
	}
	req.Header.Set("Authorization", authBearerPrefix+token)

	resp, err := d.http.Do(req)
	if err != nil {
		return fmt.Errorf("drive: delete: %w", err)
	}
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusNoContent && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("drive: delete returned %d", resp.StatusCode)
	}
	return nil
}

// HasScope verifies the current OAuth token has the drive.appdata scope
// by performing a lightweight Files.list with pageSize=1. Returns false
// when Drive responds with 401/403 (missing scope or revoked access).
func (d *DriveStorage) HasScope(ctx context.Context) bool {
	token, err := d.token.AccessToken()
	if err != nil {
		return false
	}

	params := url.Values{
		"spaces":   {appDataFolder},
		"pageSize": {"1"},
		"fields":   {"files(id)"},
	}

	scopeURL := d.filesURL + "?" + params.Encode()
	if err := validateDriveURL(scopeURL); err != nil {
		return false
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, scopeURL, nil)
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", authBearerPrefix+token)

	resp, err := d.http.Do(req)
	if err != nil {
		return false
	}
	_ = resp.Body.Close()

	return resp.StatusCode == http.StatusOK
}

// driveFileToEntry converts a Drive API file resource to a BackupEntry.
func driveFileToEntry(f driveFile) BackupEntry {
	created, _ := time.Parse(time.RFC3339, f.CreatedTime)
	size, _ := strconv.ParseInt(f.Size, 10, 64)

	entry := BackupEntry{
		ID:        f.ID,
		Name:      f.Name,
		Size:      size,
		CreatedAt: created,
		Day:       f.Properties["day"],
	}

	if f.Properties["sessions"] != "" {
		sessions, _ := strconv.Atoi(f.Properties["sessions"])
		messages, _ := strconv.Atoi(f.Properties["messages"])
		agents, _ := strconv.Atoi(f.Properties["agents"])
		memories, _ := strconv.Atoi(f.Properties["memories"])
		entry.Stats = &ManifestStats{
			Sessions: sessions,
			Messages: messages,
			Agents:   agents,
			Memories: memories,
		}
	}

	return entry
}
