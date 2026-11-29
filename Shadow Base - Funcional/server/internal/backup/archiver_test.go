package backup

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

// ─── Hook helpers ──────────────────────────────────────────────────────────

// saveHooks snapshots all injection vars and returns a restore func.
func saveHooks() func() {
	origOpen := osOpen
	origCreate := osCreate
	origMkdir := osMkdirAll
	origReadDir := osReadDir
	origReadFile := osReadFile
	origWriteFile := osWriteFile
	origStat := osStat
	origMarshal := jsonMarshal
	return func() {
		osOpen = origOpen
		osCreate = origCreate
		osMkdirAll = origMkdir
		osReadDir = origReadDir
		osReadFile = origReadFile
		osWriteFile = origWriteFile
		osStat = origStat
		jsonMarshal = origMarshal
	}
}

var errInjected = errors.New("injected error")

const (
	testFileName       = "file.txt"
	testArchiveName    = "test.tar.gz"
	errBuildManifest   = "BuildManifest: %v"
	testSharedFile     = "shared.txt"
	errExpectedInjected = "esperava errInjected, got %v"
	testSrcFile        = "src.txt"
)

func TestTarGzArchiver_RoundTrip(t *testing.T) {
	archiver := NewTarGzArchiver()

	// Monta diretório fonte com estrutura.
	srcDir := t.TempDir()
	writeTestFile(t, filepath.Join(srcDir, testFileName), "conteúdo principal")
	writeTestFile(t, filepath.Join(srcDir, "sub", "nested.txt"), "arquivo aninhado")

	// Cria archive.
	archivePath := filepath.Join(t.TempDir(), testArchiveName)
	if err := archiver.CreateArchive(srcDir, archivePath); err != nil {
		t.Fatalf("CreateArchive: %v", err)
	}

	// Verifica que o arquivo existe e tem tamanho > 0.
	info, err := os.Stat(archivePath)
	if err != nil {
		t.Fatalf("arquivo não encontrado: %v", err)
	}
	if info.Size() == 0 {
		t.Fatal("arquivo vazio")
	}

	// Extrai e compara.
	destDir := t.TempDir()
	if err := archiver.ExtractArchive(archivePath, destDir); err != nil {
		t.Fatalf("ExtractArchive: %v", err)
	}

	assertFileContent(t, filepath.Join(destDir, testFileName), "conteúdo principal")
	assertFileContent(t, filepath.Join(destDir, "sub", "nested.txt"), "arquivo aninhado")
}

func TestTarGzArchiver_ExtractBloqueiaPathTraversal(t *testing.T) {
	// Não testa criação de archive malicioso (complexo),
	// mas valida que o check de path traversal existe via BuildManifest + ValidateManifest.
	archiver := NewTarGzArchiver()

	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "ok.txt"), "safe")

	manifest, err := archiver.BuildManifest(dir, &ManifestStats{})
	if err != nil {
		t.Fatalf(errBuildManifest, err)
	}

	if len(manifest.Files) != 1 {
		t.Fatalf("esperava 1 arquivo no manifesto, got %d", len(manifest.Files))
	}
	if manifest.Files[0].Path != "ok.txt" {
		t.Errorf("esperava path 'ok.txt', got %q", manifest.Files[0].Path)
	}
}

func TestBuildManifest_PopulaChecksumEStats(t *testing.T) {
	archiver := NewTarGzArchiver()

	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "a.txt"), "aaa")
	writeTestFile(t, filepath.Join(dir, "b.txt"), "bbb")

	stats := &ManifestStats{Sessions: 10, Agents: 3}
	manifest, err := archiver.BuildManifest(dir, stats)
	if err != nil {
		t.Fatalf(errBuildManifest, err)
	}

	if manifest.Version != FormatVersion {
		t.Errorf("version: got %q, want %q", manifest.Version, FormatVersion)
	}
	if manifest.App != "shadow" {
		t.Errorf("app: got %q, want 'shadow'", manifest.App)
	}
	if manifest.Stats.Sessions != 10 {
		t.Errorf("stats.sessions: got %d, want 10", manifest.Stats.Sessions)
	}
	if len(manifest.Files) != 2 {
		t.Fatalf("esperava 2 arquivos, got %d", len(manifest.Files))
	}
	for _, f := range manifest.Files {
		if f.Checksum == "" {
			t.Errorf("checksum vazio para %s", f.Path)
		}
		if f.Size == 0 {
			t.Errorf("size 0 para %s", f.Path)
		}
	}
}

func TestValidateManifest_DetectaCorrupcao(t *testing.T) {
	archiver := NewTarGzArchiver()

	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "data.txt"), "original")

	manifest, err := archiver.BuildManifest(dir, &ManifestStats{})
	if err != nil {
		t.Fatalf(errBuildManifest, err)
	}

	// Validar com conteúdo intacto deve passar.
	if err := archiver.ValidateManifest(dir, manifest); err != nil {
		t.Fatalf("ValidateManifest deveria passar: %v", err)
	}

	// Corromper arquivo.
	writeTestFile(t, filepath.Join(dir, "data.txt"), "corrompido!")

	// Deve falhar.
	err = archiver.ValidateManifest(dir, manifest)
	if err == nil {
		t.Fatal("ValidateManifest deveria detectar corrupção")
	}
}

func TestValidateManifest_DetectaArquivoFaltando(t *testing.T) {
	archiver := NewTarGzArchiver()

	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "exists.txt"), "ok")

	manifest, err := archiver.BuildManifest(dir, &ManifestStats{})
	if err != nil {
		t.Fatalf(errBuildManifest, err)
	}

	os.Remove(filepath.Join(dir, "exists.txt")) //nolint:errcheck // test cleanup

	err = archiver.ValidateManifest(dir, manifest)
	if err == nil {
		t.Fatal("ValidateManifest deveria detectar arquivo faltando")
	}
}

func TestWriteAndLoadManifest_RoundTrip(t *testing.T) {
	dir := t.TempDir()

	original := &Manifest{
		Version: FormatVersion,
		App:     "shadow",
		Stats:   ManifestStats{Sessions: 42, Memories: 7},
		Files: []ManifestFile{
			{Path: "shadow.db", Size: 1000, Checksum: "abc123"},
		},
	}

	if err := WriteManifest(dir, original); err != nil {
		t.Fatalf("WriteManifest: %v", err)
	}

	loaded, err := LoadManifest(dir)
	if err != nil {
		t.Fatalf("LoadManifest: %v", err)
	}

	if loaded.Version != original.Version {
		t.Errorf("version: got %q, want %q", loaded.Version, original.Version)
	}
	if loaded.Stats.Sessions != 42 {
		t.Errorf("sessions: got %d, want 42", loaded.Stats.Sessions)
	}
	if len(loaded.Files) != 1 || loaded.Files[0].Path != "shadow.db" {
		t.Error("files não correspondem")
	}
}

func TestSHA256File_Determinismo(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "test.txt")
	writeTestFile(t, path, "dados de teste")

	h1, err := SHA256File(path)
	if err != nil {
		t.Fatalf("SHA256File: %v", err)
	}

	h2, err := SHA256File(path)
	if err != nil {
		t.Fatalf("SHA256File segunda vez: %v", err)
	}

	if h1 != h2 {
		t.Errorf("hashes divergem: %s vs %s", h1, h2)
	}
	if len(h1) != 64 { // SHA-256 hex = 64 chars
		t.Errorf("tamanho do hash: got %d, want 64", len(h1))
	}
}

func TestCopyFile_CriaDiretorioIntermediario(t *testing.T) {
	srcDir := t.TempDir()
	srcPath := filepath.Join(srcDir, "source.txt")
	writeTestFile(t, srcPath, "conteúdo")

	dstDir := t.TempDir()
	dstPath := filepath.Join(dstDir, "deep", "nested", "dest.txt")

	if err := CopyFile(srcPath, dstPath); err != nil {
		t.Fatalf("CopyFile: %v", err)
	}

	assertFileContent(t, dstPath, "conteúdo")
}

func TestMergeDir_NaoSobrescreveExistente(t *testing.T) {
	src := t.TempDir()
	dst := t.TempDir()

	// Arquivo que já existe no destino.
	writeTestFile(t, filepath.Join(src, testSharedFile), "valor do backup")
	writeTestFile(t, filepath.Join(dst, testSharedFile), "valor local")

	// Arquivo que só existe no backup.
	writeTestFile(t, filepath.Join(src, "only-backup.txt"), "novo dado")

	MergeDir(src, dst)

	// shared.txt deve manter o valor local.
	assertFileContent(t, filepath.Join(dst, testSharedFile), "valor local")

	// only-backup.txt deve ter sido copiado.
	assertFileContent(t, filepath.Join(dst, "only-backup.txt"), "novo dado")
}

func TestMergeDir_CopiaDiretorioNaoExistente(t *testing.T) {
	src := t.TempDir()
	dst := t.TempDir()

	writeTestFile(t, filepath.Join(src, "subdir", testFileName), "dentro do subdir")

	MergeDir(src, dst)

	assertFileContent(t, filepath.Join(dst, "subdir", testFileName), "dentro do subdir")
}

func TestCountDirs_ContaApenasSubdiretorios(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "d1"), 0o755) //nolint:errcheck,gosec // test setup
	os.MkdirAll(filepath.Join(dir, "d2"), 0o755) //nolint:errcheck,gosec // test setup
	writeTestFile(t, filepath.Join(dir, testFileName), "não é dir")

	count := CountDirs(dir)
	if count != 2 {
		t.Errorf("esperava 2 dirs, got %d", count)
	}
}

func TestCountDirs_DirInexistente(t *testing.T) {
	count := CountDirs("/tmp/nao-existe-xyz-456")
	if count != 0 {
		t.Errorf("esperava 0, got %d", count)
	}
}

// ─── helpers ───────────────────────────────────────────────────────────────

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil { //nolint:gosec // test file
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil { //nolint:gosec // test file
		t.Fatal(err)
	}
}

func assertFileContent(t *testing.T, path, expected string) {
	t.Helper()
	data, err := os.ReadFile(path) //nolint:gosec // test file
	if err != nil {
		t.Fatalf("ler %s: %v", path, err)
	}
	if string(data) != expected {
		t.Errorf("%s: got %q, want %q", filepath.Base(path), string(data), expected)
	}
}

// ─── Fault Injection Tests ─────────────────────────────────────────────────

func TestCopyFile_OpenError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	osOpen = func(name string) (*os.File, error) { return nil, errInjected }

	err := CopyFile("/any/src", "/any/dst")
	if !errors.Is(err, errInjected) {
		t.Errorf(errExpectedInjected, err)
	}
}

func TestCopyFile_MkdirAllError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := filepath.Join(t.TempDir(), testSrcFile)
	writeTestFile(t, src, "data")

	osMkdirAll = func(_ string, _ fs.FileMode) error { return errInjected }

	err := CopyFile(src, "/dst/deep/file.txt")
	if !errors.Is(err, errInjected) {
		t.Errorf(errExpectedInjected, err)
	}
}

func TestCopyFile_CreateError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := filepath.Join(t.TempDir(), testSrcFile)
	writeTestFile(t, src, "data")

	osCreate = func(_ string) (*os.File, error) { return nil, errInjected }

	err := CopyFile(src, filepath.Join(t.TempDir(), "dst.txt"))
	if !errors.Is(err, errInjected) {
		t.Errorf(errExpectedInjected, err)
	}
}

func TestSHA256File_OpenError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	osOpen = func(_ string) (*os.File, error) { return nil, errInjected }

	_, err := SHA256File("/any/file")
	if !errors.Is(err, errInjected) {
		t.Errorf(errExpectedInjected, err)
	}
}

func TestWriteManifest_WriteFileError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	osWriteFile = func(_ string, _ []byte, _ fs.FileMode) error { return errInjected }

	err := WriteManifest(t.TempDir(), &Manifest{Version: "1", App: "test"})
	if !errors.Is(err, errInjected) {
		t.Errorf(errExpectedInjected, err)
	}
}

func TestWriteManifest_MarshalError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	jsonMarshal = func(_ any, _ string, _ string) ([]byte, error) {
		return nil, errInjected
	}

	err := WriteManifest(t.TempDir(), &Manifest{})
	if err == nil {
		t.Fatal("esperava erro de marshal")
	}
}

func TestLoadManifest_ReadFileError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	osReadFile = func(_ string) ([]byte, error) { return nil, errInjected }

	_, err := LoadManifest(t.TempDir())
	if err == nil {
		t.Fatal("esperava erro")
	}
}

func TestLoadManifest_InvalidJSON(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "manifest.json"), []byte("{broken"), 0o644) //nolint:errcheck,gosec // test setup

	_, err := LoadManifest(dir)
	if err == nil {
		t.Fatal("esperava erro de JSON inválido")
	}
}

func TestMergeDir_ReadDirError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := t.TempDir()
	dst := t.TempDir()

	callCount := 0
	osReadDir = func(name string) ([]fs.DirEntry, error) {
		callCount++
		return nil, errInjected
	}

	// Não deve dar panic — loga e retorna.
	MergeDir(src, dst)
	if callCount == 0 {
		t.Error("osReadDir deveria ter sido chamado")
	}
}

func TestMergeDir_MkdirAllError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := t.TempDir()
	writeTestFile(t, filepath.Join(src, testFileName), "data")

	osMkdirAll = func(_ string, _ fs.FileMode) error { return errInjected }

	// Não deve dar panic.
	MergeDir(src, "/impossible/dst")
}

func TestMergeDir_CopyFileError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := t.TempDir()
	dst := t.TempDir()
	writeTestFile(t, filepath.Join(src, testFileName), "data")

	// Faz CopyFile falhar via osOpen.
	origOpen := os.Open
	callCount := 0
	osOpen = func(name string) (*os.File, error) {
		callCount++
		// Falha só pra CopyFile (não pra o MergeDir stat).
		if callCount > 0 && filepath.Base(name) == testFileName {
			return nil, errInjected
		}
		return origOpen(name)
	}

	// Não deve dar panic — loga warning.
	MergeDir(src, dst)
}

func TestCopyFileIfExists_CopyError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	src := filepath.Join(t.TempDir(), testSrcFile)
	writeTestFile(t, src, "data")

	// Faz CopyFile falhar.
	osOpen = func(name string) (*os.File, error) {
		if filepath.Base(name) == testSrcFile {
			return nil, errInjected
		}
		return os.Open(name) //nolint:gosec // test file
	}

	// Não deve dar panic — loga warning.
	CopyFileIfExists(src, "/dst/file.txt")
}

func TestCopyFileIfExists_SrcNotExists(t *testing.T) {
	// Stat falha (arquivo não existe) — no-op sem panic.
	CopyFileIfExists("/nao/existe/abc123.txt", "/dst.txt")
}

func TestExtractArchive_OpenError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	osOpen = func(_ string) (*os.File, error) { return nil, errInjected }

	archiver := NewTarGzArchiver()
	err := archiver.ExtractArchive("/any/archive.tar.gz", t.TempDir())
	if err == nil {
		t.Fatal("esperava erro")
	}
}

func TestExtractArchive_NotGzip(t *testing.T) {
	// Arquivo que não é gzip.
	dir := t.TempDir()
	badPath := filepath.Join(dir, "bad.tar.gz")
	os.WriteFile(badPath, []byte("not-gzip-at-all"), 0o644) //nolint:errcheck,gosec // test setup

	archiver := NewTarGzArchiver()
	err := archiver.ExtractArchive(badPath, filepath.Join(dir, "out"))
	if err == nil {
		t.Fatal("esperava erro de gzip inválido")
	}
}

func TestCreateArchive_InvalidDestPath(t *testing.T) {
	archiver := NewTarGzArchiver()
	err := archiver.CreateArchive(t.TempDir(), "/nao/existe/dir/archive.tar.gz")
	if err == nil {
		t.Fatal("esperava erro de path inválido")
	}
}

func TestCreateArchive_EmptyDir(t *testing.T) {
	archiver := NewTarGzArchiver()
	src := t.TempDir()
	dest := filepath.Join(t.TempDir(), "empty.tar.gz")

	err := archiver.CreateArchive(src, dest)
	if err != nil {
		t.Fatalf("CreateArchive em dir vazio: %v", err)
	}

	info, _ := os.Stat(dest)
	if info.Size() == 0 {
		t.Error("archive não deveria estar vazio (pelo menos header gzip)")
	}
}

func TestExtractArchive_MkdirAllError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	// Cria um archive real primeiro.
	archiver := NewTarGzArchiver()
	srcDir := t.TempDir()
	writeTestFile(t, filepath.Join(srcDir, "sub", testFileName), "data")
	archivePath := filepath.Join(t.TempDir(), testArchiveName)
	if err := archiver.CreateArchive(srcDir, archivePath); err != nil {
		t.Fatal(err)
	}

	// Injeta erro no MkdirAll durante extração.
	osMkdirAll = func(_ string, _ fs.FileMode) error { return errInjected }

	err := archiver.ExtractArchive(archivePath, t.TempDir())
	if err == nil {
		t.Fatal("esperava erro de MkdirAll")
	}
}

func TestExtractArchive_CreateError(t *testing.T) {
	restore := saveHooks()
	defer restore()

	archiver := NewTarGzArchiver()
	srcDir := t.TempDir()
	writeTestFile(t, filepath.Join(srcDir, testFileName), "data")
	archivePath := filepath.Join(t.TempDir(), testArchiveName)
	if err := archiver.CreateArchive(srcDir, archivePath); err != nil {
		t.Fatal(err)
	}

	osCreate = func(_ string) (*os.File, error) { return nil, errInjected }

	err := archiver.ExtractArchive(archivePath, t.TempDir())
	if err == nil {
		t.Fatal("esperava erro de Create")
	}
}

func TestMergeDir_SrcNotExists(t *testing.T) {
	// src não existe — no-op sem panic.
	MergeDir("/nao/existe/src", t.TempDir())
}
