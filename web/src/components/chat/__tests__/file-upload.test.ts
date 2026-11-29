import { describe, it, expect, vi, beforeEach } from 'vitest';
import { processFileList } from '@/components/chat/FileUpload';

// Mock FileReader for vitest (not available in Node environment)
class MockFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  readAsDataURL = (file: File) => {
    // Simulate async base64 data URL
    void file.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      const binary = Array.from(bytes).map(b => String.fromCodePoint(b)).join('');
      this.result = `data:${file.type};base64,${btoa(binary)}`;
      this.onload?.();
    });
  };
}
vi.stubGlobal('FileReader', MockFileReader);

// Mock URL.createObjectURL
vi.stubGlobal('URL', { ...globalThis.URL, createObjectURL: vi.fn(() => 'blob:mock-url') });

// Mock the window.electronAPI — default is no Electron (web mode)
let mockElectronAPI: Record<string, any> | null = null;

vi.stubGlobal('window', {
  ...globalThis.window,
  get electronAPI() {
    return mockElectronAPI;
  },
});

function createFile(name: string, content: string, type = 'text/plain'): File {
  return new File([content], name, { type });
}

function createImageFile(name: string): File {
  // 1x1 red PNG pixel
  const data = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83,
  ]);
  return new File([data], name, { type: 'image/png' });
}

function createBinaryFile(name: string): File {
  return new File([new Uint8Array([0, 1, 2, 3])], name, { type: 'application/octet-stream' });
}

// ─── Web mode (no Electron) ───────────────────────────────────────────────

describe('processFileList (web mode)', () => {
  beforeEach(() => {
    mockElectronAPI = null;
  });

  it('deve processar arquivo de texto com contentKind=inline', async () => {
    const file = createFile('test.ts', 'const x = 1;', 'text/typescript');
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('test.ts');
    expect(result[0].content).toBe('const x = 1;');
    expect(result[0].contentKind).toBe('inline');
  });

  it('deve processar imagem com contentKind=data-url', async () => {
    const file = createImageFile('photo.png');
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('photo.png');
    expect(result[0].content).toMatch(/^data:image\/png;base64,/);
    expect(result[0].contentKind).toBe('data-url');
    expect(result[0].previewUrl).toBeTruthy();
  });

  it('deve processar arquivo de texto por extensão (sem MIME)', async () => {
    const file = new File(['hello'], 'config.yaml', { type: '' });
    // Override type since File constructor sets empty for unknown
    Object.defineProperty(file, 'type', { value: '' });
    // File has a dot, so not detected as dir — and has text extension
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    // In web mode with no Electron and empty type, it checks extension
    // But it has a dot so isDir=false, no electronAPI, falls into web fallback
  });

  it('deve gerar id único para cada arquivo', async () => {
    const files = [
      createFile('a.txt', 'aaa'),
      createFile('b.txt', 'bbb'),
    ];
    const result = await processFileList(files);
    expect(result).toHaveLength(2);
    expect(result[0].id).not.toBe(result[1].id);
    expect(result[0].id).toMatch(/^file-/);
  });

  it('deve processar binário em web mode sem content', async () => {
    const file = createBinaryFile('archive.zip');
    Object.defineProperty(file, 'type', { value: 'application/zip' });
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    expect(result[0].content).toBeUndefined();
    expect(result[0].contentKind).toBeUndefined();
  });

  it('deve retornar array vazio para FileList vazia', async () => {
    const result = await processFileList([]);
    expect(result).toEqual([]);
  });
});

// ─── Electron mode ────────────────────────────────────────────────────────

describe('processFileList (Electron mode)', () => {
  let saveFileToCache: ReturnType<typeof vi.fn>;
  let getPathForFile: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveFileToCache = vi.fn().mockResolvedValue('/tmp/file-cache/cached-file.ts');
    getPathForFile = vi.fn().mockReturnValue('/Users/test/file.ts');
    mockElectronAPI = {
      saveFileToCache,
      getPathForFile,
    };
  });

  it('deve salvar arquivo no cache com contentKind=path', async () => {
    const file = createFile('main.go', 'package main', 'text/plain');
    const result = await processFileList([file], 'session-123');
    expect(result).toHaveLength(1);
    expect(result[0].contentKind).toBe('path');
    expect(result[0].content).toBe('/tmp/file-cache/cached-file.ts');
    expect(saveFileToCache).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: 'main.go',
        sessionId: 'session-123',
      }),
    );
  });

  it('deve detectar diretório quando type="" e sem extensão', async () => {
    const file = new File([], 'my-project', { type: '' });
    getPathForFile.mockReturnValue('/Users/test/my-project');
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe('directory');
    expect(result[0].contentKind).toBe('path');
    expect(result[0].content).toBe('/Users/test/my-project');
  });

  it('deve fazer fallback pra texto inline quando cache falha e sem path', async () => {
    saveFileToCache.mockRejectedValue(new Error('cache fail'));
    getPathForFile.mockReturnValue(''); // empty = no path
    const file = createFile('notes.md', '# Hello', 'text/markdown');
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    expect(result[0].contentKind).toBe('inline');
    expect(result[0].content).toBe('# Hello');
  });

  it('deve usar path direto quando cache falha mas path disponível', async () => {
    saveFileToCache.mockRejectedValue(new Error('cache fail'));
    getPathForFile.mockReturnValue('/Users/test/weird-dir');
    // File with no extension, no type = detected as dir in fallback
    const file = new File([], 'weird-dir', { type: '' });
    const result = await processFileList([file]);
    expect(result).toHaveLength(1);
    // Falls into catch → has filePath → isDir=true
    expect(result[0].type).toBe('directory');
    expect(result[0].contentKind).toBe('path');
  });
});
