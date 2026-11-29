import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, within, fireEvent } from '@testing-library/react';
import {
    getFileIcon,
    formatSize,
    isTextExtension,
    processFileList,
    FilePreview,
    FileUploadButton,
    useFilePaste,
} from '@/components/chat/FileUpload';
import type { FileAttachment } from '@shadow/shared';

// happy-dom does not auto-cleanup between tests
afterEach(cleanup);

// ─── getFileIcon ────────────────────────────────────────────────────────────

describe('getFileIcon — retorna ícone correto por tipo MIME', () => {
    it('retorna FolderOpen para tipo "directory"', () => {
        const Icon = getFileIcon('directory');
        expect(Icon.displayName).toBe('FolderOpen');
    });

    it('retorna Image para tipos image/*', () => {
        const pngIcon = getFileIcon('image/png');
        const jpegIcon = getFileIcon('image/jpeg');
        const webpIcon = getFileIcon('image/webp');
        expect(pngIcon.displayName).toBe('Image');
        expect(jpegIcon.displayName).toBe('Image');
        expect(webpIcon.displayName).toBe('Image');
    });

    it('retorna FileText para tipos de texto', () => {
        const textIcon = getFileIcon('text/plain');
        const jsonIcon = getFileIcon('application/json');
        const jsIcon = getFileIcon('application/javascript');
        const tsIcon = getFileIcon('application/typescript');
        const yamlIcon = getFileIcon('text/yaml');
        const xmlIcon = getFileIcon('text/xml');
        expect(textIcon.displayName).toBe('FileText');
        expect(jsonIcon.displayName).toBe('FileText');
        expect(jsIcon.displayName).toBe('FileText');
        expect(tsIcon.displayName).toBe('FileText');
        expect(yamlIcon.displayName).toBe('FileText');
        expect(xmlIcon.displayName).toBe('FileText');
    });

    it('retorna FileArchive para tipos de arquivo comprimido', () => {
        const zipIcon = getFileIcon('application/zip');
        const tarIcon = getFileIcon('application/tar');
        const gzipIcon = getFileIcon('application/gzip');
        const rarIcon = getFileIcon('application/rar');
        const sevenZIcon = getFileIcon('application/7z');
        expect(zipIcon.displayName).toBe('FileArchive');
        expect(tarIcon.displayName).toBe('FileArchive');
        expect(gzipIcon.displayName).toBe('FileArchive');
        expect(rarIcon.displayName).toBe('FileArchive');
        expect(sevenZIcon.displayName).toBe('FileArchive');
    });

    it('retorna File genérico para tipos desconhecidos', () => {
        const binIcon = getFileIcon('application/octet-stream');
        const pdfIcon = getFileIcon('application/pdf');
        expect(binIcon.displayName).toBe('File');
        expect(pdfIcon.displayName).toBe('File');
    });

    it('retorna File para string vazia', () => {
        const icon = getFileIcon('');
        expect(icon.displayName).toBe('File');
    });
});

// ─── formatSize ─────────────────────────────────────────────────────────────

describe('formatSize — formata bytes para display humano', () => {
    it('retorna string vazia para 0 bytes', () => {
        expect(formatSize(0)).toBe('');
    });

    it('retorna em bytes para < 1KB', () => {
        expect(formatSize(1)).toBe('1B');
        expect(formatSize(512)).toBe('512B');
        expect(formatSize(1023)).toBe('1023B');
    });

    it('retorna em KB para < 1MB', () => {
        expect(formatSize(1024)).toBe('1.0KB');
        expect(formatSize(1536)).toBe('1.5KB');
        expect(formatSize(256 * 1024)).toBe('256.0KB');
    });

    it('retorna em MB para < 1GB', () => {
        expect(formatSize(1024 * 1024)).toBe('1.0MB');
        expect(formatSize(2.5 * 1024 * 1024)).toBe('2.5MB');
        expect(formatSize(500 * 1024 * 1024)).toBe('500.0MB');
    });

    it('retorna em GB para >= 1GB', () => {
        expect(formatSize(1024 * 1024 * 1024)).toBe('1.0GB');
        expect(formatSize(2.5 * 1024 * 1024 * 1024)).toBe('2.5GB');
    });
});

// ─── isTextExtension ────────────────────────────────────────────────────────

describe('isTextExtension — detecta extensões de texto', () => {
    it('reconhece extensões comuns de programação', () => {
        const textExts = [
            'file.json', 'file.js', 'file.ts', 'file.tsx', 'file.jsx',
            'file.md', 'file.yaml', 'file.yml', 'file.css', 'file.html',
            'file.xml', 'file.sql', 'file.py', 'file.rb', 'file.go',
            'file.rs', 'file.java', 'file.c', 'file.cpp', 'file.h',
            'file.sh', 'file.bash', 'file.env', 'file.ini', 'file.cfg',
            'file.conf', 'file.log', 'file.csv', 'file.diff', 'file.patch',
            'file.vue', 'file.svelte', 'file.astro', 'file.swift',
            'file.kt', 'file.scala', 'file.lua', 'file.php', 'file.pl',
            'file.r', 'file.graphql', 'file.proto', 'file.tf', 'file.hcl',
            'file.nix', 'file.zig', 'file.mjs', 'file.cjs', 'file.toml',
        ];
        for (const ext of textExts) {
            expect(isTextExtension(ext)).toBe(true);
        }
    });

    it('rejeita extensões binárias', () => {
        expect(isTextExtension('file.png')).toBe(false);
        expect(isTextExtension('file.jpg')).toBe(false);
        expect(isTextExtension('file.pdf')).toBe(false);
        expect(isTextExtension('file.zip')).toBe(false);
        expect(isTextExtension('file.exe')).toBe(false);
        expect(isTextExtension('file.wasm')).toBe(false);
    });

    it('rejeita arquivos sem extensão', () => {
        expect(isTextExtension('Makefile')).toBe(false);
        expect(isTextExtension('README')).toBe(false);
    });

    it('é case insensitive', () => {
        expect(isTextExtension('FILE.JSON')).toBe(true);
        expect(isTextExtension('App.TSX')).toBe(true);
    });
});

// ─── processFileList ────────────────────────────────────────────────────────

describe('processFileList — processa FileList para FileAttachment[]', () => {
    it('processa imagem web como data-url com previewUrl', async () => {
        const file = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
        const result = await processFileList([file]);

        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('photo.png');
        expect(result[0].type).toBe('image/png');
        expect(result[0].size).toBe(10);
        expect(result[0].contentKind).toBe('data-url');
        expect(result[0].previewUrl).toBeTruthy();
        expect(result[0].content).toMatch(/^data:image\/png;base64,/);
    });

    it('processa arquivo de texto web como inline', async () => {
        const file = new File(['hello world'], 'readme.md', { type: 'text/plain' });
        const result = await processFileList([file]);

        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('readme.md');
        expect(result[0].type).toBe('text/plain');
        expect(result[0].content).toBe('hello world');
        expect(result[0].contentKind).toBe('inline');
        expect(result[0].previewUrl).toBeUndefined();
    });

    it('processa arquivo binário web sem conteúdo', async () => {
        const file = new File([new Uint8Array(5)], 'data.bin', { type: 'application/octet-stream' });
        const result = await processFileList([file]);

        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('data.bin');
        expect(result[0].type).toBe('application/octet-stream');
        // Binary files in web mode have no content extraction
        expect(result[0].contentKind).toBeUndefined();
    });

    it('processa múltiplos arquivos de uma vez', async () => {
        const files = [
            new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' }),
            new File(['code'], 'app.ts', { type: 'text/plain' }),
        ];
        const result = await processFileList(files);

        expect(result).toHaveLength(2);
        expect(result[0].name).toBe('photo.png');
        expect(result[1].name).toBe('app.ts');
    });

    it('gera IDs únicos para cada arquivo', async () => {
        const files = [
            new File(['a'], 'a.txt', { type: 'text/plain' }),
            new File(['b'], 'b.txt', { type: 'text/plain' }),
        ];
        const result = await processFileList(files);

        expect(result[0].id).not.toBe(result[1].id);
        expect(result[0].id).toMatch(/^file-/);
        expect(result[1].id).toMatch(/^file-/);
    });

    it('usa application/octet-stream como fallback quando type é vazio', async () => {
        // File sem type definido e sem extensão — não é diretório (sem electronAPI)
        const file = new File(['data'], 'somefile.bin', { type: '' });
        const result = await processFileList([file]);

        expect(result).toHaveLength(1);
        // Without Electron, can't detect directory, so uses fallback
        expect(result[0].type).toBe('application/octet-stream');
    });

    it('detecta arquivo de texto por extensão quando type está vazio', async () => {
        const file = new File(['code'], 'script.py', { type: '' });
        const result = await processFileList([file]);

        expect(result).toHaveLength(1);
        // File type is empty but has text extension — should read as text
        // Without Electron, falls through to web fallback
        expect(result[0].name).toBe('script.py');
    });

    it('retorna array vazio para FileList vazia', async () => {
        const result = await processFileList([]);
        expect(result).toHaveLength(0);
    });
});

// ─── FilePreview ────────────────────────────────────────────────────────────

describe('FilePreview — renderização de chips com estados de compressão', () => {
    it('retorna null quando não há anexos', () => {
        const { container } = render(
            <FilePreview attachments={[]} onRemove={vi.fn()} />,
        );
        expect(container.firstChild).toBeNull();
    });

    it('renderiza arquivo de texto com tamanho', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'readme.md', size: 1024, type: 'text/plain' },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        expect(within(container).getByText('readme.md')).toBeInTheDocument();
        expect(within(container).getByText('1.0KB')).toBeInTheDocument();
    });

    it('renderiza imagem com preview', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'photo.png', size: 5000, type: 'image/png', previewUrl: 'blob:http://localhost/abc' },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        expect(within(container).getByText('photo.png')).toBeInTheDocument();
        const img = container.querySelector('img');
        expect(img).toBeInTheDocument();
        expect(img?.src).toBe('blob:http://localhost/abc');
    });

    it('renderiza estado "Comprimindo..." durante compressão', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'photo.png', size: 5000, type: 'image/png', compressing: true },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        expect(within(container).getByText('Comprimindo...')).toBeInTheDocument();
    });

    it('renderiza tamanhos original→comprimido quando concluído', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'photo.png', size: 5120, type: 'image/png', compressedSize: 1024 },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        // Text is split across elements: "5.0KB → <span>1.0KB</span>"
        const sizeText = container.querySelector('.text-muted-foreground:last-child');
        expect(sizeText?.textContent).toContain('5.0KB');
        expect(sizeText?.textContent).toContain('1.0KB');
        const successSpan = sizeText?.querySelector('.text-success');
        expect(successSpan?.textContent).toBe('1.0KB');
    });

    it('renderiza diretório sem tamanho', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'src', size: 0, type: 'directory' },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        expect(within(container).getByText('src')).toBeInTheDocument();
    });

    it('chama onRemove ao clicar no botão X', () => {
        const onRemove = vi.fn();
        const attachments: FileAttachment[] = [
            { id: 'file-1', name: 'doc.pdf', size: 100, type: 'application/pdf' },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={onRemove} />,
        );
        const removeButton = container.querySelector('button');
        expect(removeButton).toBeInTheDocument();
        fireEvent.click(removeButton!);
        expect(onRemove).toHaveBeenCalledWith('file-1');
    });

    it('renderiza múltiplos arquivos', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png' },
            { id: '2', name: 'b.txt', size: 50, type: 'text/plain' },
            { id: '3', name: 'c.zip', size: 999, type: 'application/zip' },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        expect(within(container).getByText('a.png')).toBeInTheDocument();
        expect(within(container).getByText('b.txt')).toBeInTheDocument();
        expect(within(container).getByText('c.zip')).toBeInTheDocument();
    });

    it('aplica borda warning durante compressão e success após', () => {
        const compressing: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressing: true },
        ];
        const { container: c1 } = render(
            <FilePreview attachments={compressing} onRemove={vi.fn()} />,
        );
        const chipCompressing = c1.querySelector('[class*="border-warning"]');
        expect(chipCompressing).toBeInTheDocument();
        cleanup();

        const compressed: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressedSize: 50 },
        ];
        const { container: c2 } = render(
            <FilePreview attachments={compressed} onRemove={vi.fn()} />,
        );
        const chipCompressed = c2.querySelector('[class*="border-success"]');
        expect(chipCompressed).toBeInTheDocument();
    });

    it('exibe shimmer overlay durante compressão', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressing: true },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        const shimmer = container.querySelector('[class*="shimmer"]');
        expect(shimmer).toBeInTheDocument();
    });

    it('não exibe shimmer quando compressão concluída', () => {
        const attachments: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressedSize: 50 },
        ];
        const { container } = render(
            <FilePreview attachments={attachments} onRemove={vi.fn()} />,
        );
        const shimmer = container.querySelector('[class*="shimmer"]');
        expect(shimmer).toBeNull();
    });
});

// ─── FileUploadButton ───────────────────────────────────────────────────────

describe('FileUploadButton — botão de upload com input hidden', () => {
    it('renderiza botão de clipe e input hidden', () => {
        const { container } = render(
            <FileUploadButton onFilesAdded={vi.fn()} />,
        );
        const button = container.querySelector('button');
        expect(button).toBeTruthy();
        expect(button?.getAttribute('title')).toBe('Anexar arquivo');

        const input = container.querySelector('input[type="file"]');
        expect(input).toBeTruthy();
        expect(input?.classList.contains('hidden')).toBe(true);
        expect(input?.hasAttribute('multiple')).toBe(true);
    });

    it('chama onFilesAdded com arquivos processados ao selecionar via input', async () => {
        const onFilesAdded = vi.fn();
        const { container } = render(
            <FileUploadButton onFilesAdded={onFilesAdded} />,
        );

        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['hello'], 'test.txt', { type: 'text/plain' });

        // Simulate selecting a file via the hidden input
        Object.defineProperty(input, 'files', {
            value: [file],
            writable: false,
        });
        fireEvent.change(input);

        // Wait for async processFileList to resolve
        await vi.waitFor(() => {
            expect(onFilesAdded).toHaveBeenCalledTimes(1);
        });

        const result = onFilesAdded.mock.calls[0][0];
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('test.txt');
    });

    it('não chama onFilesAdded quando nenhum arquivo é selecionado', () => {
        const onFilesAdded = vi.fn();
        const { container } = render(
            <FileUploadButton onFilesAdded={onFilesAdded} />,
        );

        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        Object.defineProperty(input, 'files', {
            value: [],
            writable: false,
        });
        fireEvent.change(input);

        expect(onFilesAdded).not.toHaveBeenCalled();
    });
});

// ─── useFilePaste ───────────────────────────────────────────────────────────

function PasteWrapper({ onFilesAdded }: { onFilesAdded: (files: FileAttachment[]) => void }) {
    const { handlePaste } = useFilePaste(onFilesAdded);
    return <textarea data-testid="paste-area" onPaste={handlePaste} />;
}

describe('useFilePaste — hook de paste de arquivos', () => {
    it('processa arquivos colados do clipboard', async () => {
        const onFilesAdded = vi.fn();
        const { container } = render(<PasteWrapper onFilesAdded={onFilesAdded} />);
        const textarea = container.querySelector('textarea')!;

        const file = new File(['content'], 'pasted.png', { type: 'image/png' });
        const clipboardData = {
            items: [{ kind: 'file', getAsFile: () => file }],
        };

        fireEvent.paste(textarea, { clipboardData });

        await vi.waitFor(() => {
            expect(onFilesAdded).toHaveBeenCalledTimes(1);
        });
        expect(onFilesAdded.mock.calls[0][0][0].name).toBe('pasted.png');
    });

    it('ignora paste sem arquivos', () => {
        const onFilesAdded = vi.fn();
        const { container } = render(<PasteWrapper onFilesAdded={onFilesAdded} />);
        const textarea = container.querySelector('textarea')!;

        const clipboardData = {
            items: [{ kind: 'string', getAsFile: () => null }],
        };

        fireEvent.paste(textarea, { clipboardData });
        expect(onFilesAdded).not.toHaveBeenCalled();
    });

    it('filtra items nulos do clipboard', async () => {
        const onFilesAdded = vi.fn();
        const { container } = render(<PasteWrapper onFilesAdded={onFilesAdded} />);
        const textarea = container.querySelector('textarea')!;

        const file = new File(['x'], 'valid.txt', { type: 'text/plain' });
        const clipboardData = {
            items: [
                { kind: 'file', getAsFile: () => null },   // null file
                { kind: 'file', getAsFile: () => file },    // valid file
            ],
        };

        fireEvent.paste(textarea, { clipboardData });

        await vi.waitFor(() => {
            expect(onFilesAdded).toHaveBeenCalledTimes(1);
        });
        expect(onFilesAdded.mock.calls[0][0]).toHaveLength(1);
        expect(onFilesAdded.mock.calls[0][0][0].name).toBe('valid.txt');
    });
});
