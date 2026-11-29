import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { compressImageViaServer, startImageCompression, resolveCompressionInput } from '@/components/chat/FileUpload';
import type { FileAttachment } from '@shadow/shared';

// Mock telemetry to spy on calls without side effects
vi.mock('@/lib/telemetry', () => ({
    trackMetric: vi.fn(),
    trackLog: vi.fn(),
    trackError: vi.fn(),
}));

// ─── compressImageViaServer ────────────────────────────────────────────────

describe('compressImageViaServer', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('deve enviar data URL como JSON e retornar resultado', async () => {
        const mockResponse: Record<string, unknown> = {
            dataUri: 'data:image/jpeg;base64,abc',
            originalSize: 1000,
            compressedSize: 200,
            width: 800,
            height: 600,
            processed: true,
        };

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockResponse),
        });

        const result = await compressImageViaServer('data:image/png;base64,xyz');

        expect(result).toEqual(mockResponse);
        expect(globalThis.fetch).toHaveBeenCalledWith(
            expect.stringContaining('/image/compress'),
            expect.objectContaining({
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dataUri: 'data:image/png;base64,xyz' }),
            }),
        );
    });

    it('deve enviar File como multipart/form-data', async () => {
        const mockResponse: Record<string, unknown> = {
            dataUri: 'data:image/jpeg;base64,abc',
            originalSize: 500,
            compressedSize: 100,
            width: 400,
            height: 300,
            processed: true,
        };

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockResponse),
        });

        const file = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
        const result = await compressImageViaServer(file);

        expect(result).toEqual(mockResponse);
        const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
        expect(call[1].method).toBe('POST');
        expect(call[1].body).toBeInstanceOf(FormData);
    });

    it('deve retornar null quando o servidor retorna erro', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

        const result = await compressImageViaServer('data:image/png;base64,xyz');

        expect(result).toBeNull();
    });

    it('deve retornar null quando a rede falha', async () => {
        globalThis.fetch = vi.fn().mockRejectedValue(new Error('network error'));

        const result = await compressImageViaServer('data:image/png;base64,xyz');

        expect(result).toBeNull();
    });

    it('deve respeitar AbortSignal', async () => {
        const controller = new AbortController();
        controller.abort();

        globalThis.fetch = vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'));

        const result = await compressImageViaServer('data:image/png;base64,xyz', controller.signal);

        expect(result).toBeNull();
    });
});

// ─── startImageCompression ────────────────────────────────────────────────

describe('startImageCompression', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('deve chamar onUpdate com resultado comprimido quando sucesso', async () => {
        const mockResponse = {
            dataUri: 'data:image/jpeg;base64,compressed',
            originalSize: 5000,
            compressedSize: 500,
            width: 800,
            height: 600,
            processed: true,
        };

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockResponse),
        });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'test-1',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,original',
        };

        const controller = startImageCompression(attachment, attachment.content!, onUpdate);

        // Wait for the async compression to complete
        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(onUpdate).toHaveBeenCalledWith('test-1', {
            content: 'data:image/jpeg;base64,compressed',
            contentKind: 'data-url',
            compressing: false,
            compressedSize: 500,
            size: 5000,
        });

        expect(controller).toBeInstanceOf(AbortController);
    });

    it('deve chamar onUpdate com compressing=false quando falha', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'test-2',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,original',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(onUpdate).toHaveBeenCalledWith('test-2', { compressing: false });
    });

    it('não deve chamar onUpdate quando abortado', async () => {
        vi.useFakeTimers();

        // Slow fetch that gives us time to abort
        globalThis.fetch = vi.fn().mockImplementation(() =>
            new Promise((resolve) => setTimeout(() => resolve({ ok: true, json: () => Promise.resolve({}) }), 5000)),
        );

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'test-3',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,original',
        };

        const controller = startImageCompression(attachment, attachment.content!, onUpdate);
        controller.abort();

        // Flush all pending timers and microtasks deterministically
        await vi.runAllTimersAsync();

        expect(onUpdate).not.toHaveBeenCalled();

        vi.useRealTimers();
    });

    it('deve marcar como done quando processed=false (imagem não precisou comprimir)', async () => {
        const mockResponse = {
            dataUri: 'data:image/png;base64,original',
            originalSize: 200,
            compressedSize: 200,
            width: 50,
            height: 50,
            processed: false,
        };

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockResponse),
        });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'test-4',
            name: 'small.png',
            size: 200,
            type: 'image/png',
            content: 'data:image/png;base64,tiny',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        // Should just mark as done without replacing content
        expect(onUpdate).toHaveBeenCalledWith('test-4', { compressing: false });
    });

    it('deve funcionar com File como input (multipart path)', async () => {
        const mockResponse = {
            dataUri: 'data:image/jpeg;base64,compressed',
            originalSize: 3000,
            compressedSize: 500,
            width: 640,
            height: 480,
            processed: true,
        };
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockResponse),
        });

        const onUpdate = vi.fn();
        const file = new File([new Uint8Array(3000)], 'photo.png', { type: 'image/png' });
        const attachment: FileAttachment = {
            id: 'test-file',
            name: 'photo.png',
            size: 3000,
            type: 'image/png',
        };

        startImageCompression(attachment, file, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(onUpdate).toHaveBeenCalledWith('test-file', {
            content: 'data:image/jpeg;base64,compressed',
            contentKind: 'data-url',
            compressing: false,
            compressedSize: 500,
            size: 3000,
        });

        // Verify multipart was used (FormData body, no Content-Type header)
        const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
        expect(call[1].body).toBeInstanceOf(FormData);
    });
});

// ─── resolveCompressionInput ───────────────────────────────────────────────

describe('resolveCompressionInput — resolução de input Electron vs Web', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('deve retornar data URI string inalterada quando contentKind é data-url', async () => {
        const attachment: FileAttachment = {
            id: 'web-1',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,abc123',
            contentKind: 'data-url',
        };

        const result = await resolveCompressionInput(attachment.content!, attachment);

        expect(typeof result).toBe('string');
        expect(result).toBe('data:image/png;base64,abc123');
    });

    it('deve retornar File inalterado quando input já é File', async () => {
        const file = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
        const attachment: FileAttachment = {
            id: 'file-1',
            name: 'photo.png',
            size: 10,
            type: 'image/png',
        };

        const result = await resolveCompressionInput(file, attachment);

        expect(result).toBe(file);
    });

    it('deve converter path para Blob via previewUrl no Electron', async () => {
        const blobContent = new Uint8Array([137, 80, 78, 71]); // PNG magic bytes
        const blob = new Blob([blobContent], { type: 'image/png' });

        globalThis.fetch = vi.fn().mockResolvedValue({
            blob: () => Promise.resolve(blob),
        });

        const attachment: FileAttachment = {
            id: 'electron-1',
            name: 'screenshot.png',
            size: 4,
            type: 'image/png',
            content: '/Users/test/.wolf/file-cache/abc123.png', // filesystem path
            contentKind: 'path',
            previewUrl: 'blob:http://localhost:3200/fake-blob-url',
        };

        const result = await resolveCompressionInput(attachment.content!, attachment);

        expect(result).toBeInstanceOf(Blob);
        expect((result as Blob).size).toBe(4);
        expect((result as Blob).type).toBe('image/png');
        expect(globalThis.fetch).toHaveBeenCalledWith('blob:http://localhost:3200/fake-blob-url');
    });

    it('deve retornar path string quando contentKind=path mas sem previewUrl', async () => {
        const attachment: FileAttachment = {
            id: 'dir-1',
            name: 'mydir',
            size: 0,
            type: 'directory',
            content: '/Users/test/mydir',
            contentKind: 'path',
            // previewUrl: undefined — directories don't have preview URLs
        };

        const result = await resolveCompressionInput(attachment.content!, attachment);

        expect(typeof result).toBe('string');
        expect(result).toBe('/Users/test/mydir');
    });
});

// ─── startImageCompression com Electron path ──────────────────────────────

describe('startImageCompression — caminho Electron (contentKind=path)', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('deve comprimir via multipart quando Electron fornece path + previewUrl', async () => {
        const blobContent = new Uint8Array([137, 80, 78, 71, 0, 0, 0, 0]);
        const blob = new Blob([blobContent], { type: 'image/png' });

        const compressResponse = {
            dataUri: 'data:image/jpeg;base64,compressed',
            originalSize: 8,
            compressedSize: 3,
            width: 100,
            height: 100,
            processed: true,
        };

        // First call: resolve previewUrl blob. Second call: POST /image/compress
        globalThis.fetch = vi.fn()
            .mockResolvedValueOnce({ blob: () => Promise.resolve(blob) })
            .mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(compressResponse),
            });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'electron-compress',
            name: 'screenshot.png',
            size: 8,
            type: 'image/png',
            content: '/Users/test/.wolf/file-cache/abc.png',
            contentKind: 'path',
            previewUrl: 'blob:http://localhost:3200/fake-blob',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(onUpdate).toHaveBeenCalledWith('electron-compress', {
            content: 'data:image/jpeg;base64,compressed',
            contentKind: 'data-url',
            compressing: false,
            compressedSize: 3,
            size: 8,
        });

        // Verify previewUrl was fetched first, then compression endpoint
        expect(globalThis.fetch).toHaveBeenCalledTimes(2);
        expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe('blob:http://localhost:3200/fake-blob');

        // Second call should be multipart (Blob body via FormData, not JSON data URI)
        const compressCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[1];
        expect(compressCall[0]).toContain('/image/compress');
        expect(compressCall[1].body).toBeInstanceOf(FormData);
    });
});

// ─── handleFilesAdded logic (pure) ─────────────────────────────────────────

describe('lógica de filtragem de compressão no handleFilesAdded', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
        // Mock fetch to resolve immediately so startImageCompression works
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ processed: false }),
        });
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('inicia compressão apenas para imagens com conteúdo', () => {
        const onUpdate = vi.fn();
        const imageWithContent: FileAttachment = {
            id: 'img-1',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };
        const textFile: FileAttachment = {
            id: 'txt-1',
            name: 'readme.txt',
            size: 100,
            type: 'text/plain',
            content: 'hello',
        };
        const imageNoContent: FileAttachment = {
            id: 'img-2',
            name: 'nodata.png',
            size: 0,
            type: 'image/png',
        };

        const files = [imageWithContent, textFile, imageNoContent];
        const compressionEnabled = true;

        // Simulate handleFilesAdded logic (controller goes into external Map)
        const controllers = new Map<string, AbortController>();
        const processed = files.map((f) => {
            if (compressionEnabled && f.type.startsWith('image/') && f.content) {
                const controller = startImageCompression(f, f.content, onUpdate);
                controllers.set(f.id, controller);
                return { ...f, compressing: true };
            }
            return f;
        });

        // Only imageWithContent should be marked as compressing
        expect(processed[0].compressing).toBe(true);
        expect(controllers.get(processed[0].id)).toBeInstanceOf(AbortController);
        expect(processed[1].compressing).toBeUndefined();
        expect(processed[2].compressing).toBeUndefined();
    });

    it('não inicia compressão quando flag desabilitada', () => {
        const onUpdate = vi.fn();
        const imageFile: FileAttachment = {
            id: 'img-1',
            name: 'photo.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };

        const compressionEnabled = false;

        const processed = [imageFile].map((f) => {
            if (compressionEnabled && f.type.startsWith('image/') && f.content) {
                const controller = startImageCompression(f, f.content, onUpdate);
                return { ...f, compressing: true, abortController: controller } as FileAttachment;
            }
            return f;
        });

        expect(processed[0].compressing).toBeUndefined();
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });
});

// ─── handleSendWithoutPending logic (pure) ─────────────────────────────────

describe('lógica de handleSendWithoutPending', () => {
    it('aborta compressões pendentes e remove do array', () => {
        const abort1 = vi.fn();
        const abort2 = vi.fn();

        // Controllers stored in an external Map (mirrors ChatInput ref)
        const controllers = new Map<string, { abort: () => void }>();
        controllers.set('1', { abort: abort1 });
        controllers.set('3', { abort: abort2 });

        const attachments: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressing: true },
            { id: '2', name: 'b.txt', size: 50, type: 'text/plain' },
            { id: '3', name: 'c.jpg', size: 200, type: 'image/jpeg', compressing: true },
            { id: '4', name: 'd.png', size: 300, type: 'image/png', compressing: false },
        ];

        // Simulate handleSendWithoutPending logic (uses Map lookup)
        for (const f of attachments) {
            if (f.compressing) {
                controllers.get(f.id)?.abort();
                controllers.delete(f.id);
            }
        }
        const result = attachments.filter((f) => !f.compressing);

        expect(abort1).toHaveBeenCalled();
        expect(abort2).toHaveBeenCalled();
        expect(result).toHaveLength(2);
        expect(result.map((f) => f.id)).toEqual(['2', '4']);
    });

    it('revoga blob URLs das imagens removidas para evitar memory leak', () => {
        const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => { });

        const abort1 = vi.fn();
        const abort3 = vi.fn();

        // Controllers stored in an external Map (mirrors ChatInput ref)
        const controllers = new Map<string, { abort: () => void }>();
        controllers.set('1', { abort: abort1 });
        controllers.set('3', { abort: abort3 });

        const attachments: FileAttachment[] = [
            { id: '1', name: 'a.png', size: 100, type: 'image/png', compressing: true, previewUrl: 'blob:http://localhost:3200/aaa' },
            { id: '2', name: 'b.txt', size: 50, type: 'text/plain' },
            { id: '3', name: 'c.jpg', size: 200, type: 'image/jpeg', compressing: true, previewUrl: 'blob:http://localhost:3200/bbb' },
        ];

        // Simulate updated handleSendWithoutPending logic (abort + revoke via Map)
        for (const f of attachments) {
            if (f.compressing) {
                controllers.get(f.id)?.abort();
                controllers.delete(f.id);
                if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
            }
        }
        const result = attachments.filter((f) => !f.compressing);

        expect(abort1).toHaveBeenCalled();
        expect(abort3).toHaveBeenCalled();
        expect(revokeObjectURL).toHaveBeenCalledTimes(2);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost:3200/aaa');
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost:3200/bbb');
        expect(result).toHaveLength(1);
        expect(result[0].id).toBe('2');

        revokeObjectURL.mockRestore();
    });
});

// ─── Telemetria de compressão ──────────────────────────────────────────────

describe('telemetria de compressão de imagem', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
        vi.clearAllMocks();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('emite image.compression_completed quando compressão é aplicada', async () => {
        const { trackMetric } = await import('@/lib/telemetry');
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                dataUri: 'data:image/jpeg;base64,small',
                originalSize: 10000,
                compressedSize: 3000,
                width: 100,
                height: 100,
                processed: true,
            }),
        });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'tel-1',
            name: 'photo.png',
            size: 10000,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(trackMetric).toHaveBeenCalledWith(
            'image.compression_completed', 'count', 1,
            expect.objectContaining({
                original_size: '10000',
                compressed_size: '3000',
                reduction_percent: '70',
                mime_type: 'image/png',
            }),
        );
        expect(trackMetric).toHaveBeenCalledWith(
            'image.compression_saved_bytes', 'histogram', 7000,
        );
    });

    it('emite image.compression_skipped quando não processado', async () => {
        const { trackMetric } = await import('@/lib/telemetry');
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ processed: false }),
        });

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'tel-2',
            name: 'tiny.png',
            size: 500,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        expect(trackMetric).toHaveBeenCalledWith(
            'image.compression_skipped', 'count', 1,
            expect.objectContaining({ mime_type: 'image/png' }),
        );
    });

    it('emite image.compression_skipped quando server retorna null (erro de rede)', async () => {
        const { trackMetric } = await import('@/lib/telemetry');
        // compressImageViaServer catches network errors and returns null
        // so startImageCompression sees null → treats as "not processed" → skipped
        globalThis.fetch = vi.fn().mockRejectedValue(new Error('network'));

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'tel-3',
            name: 'broken.png',
            size: 2000,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };

        startImageCompression(attachment, attachment.content!, onUpdate);

        await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());

        // Falls through as "skipped" since compressImageViaServer returns null
        expect(trackMetric).toHaveBeenCalledWith(
            'image.compression_skipped', 'count', 1,
            expect.objectContaining({ mime_type: 'image/png' }),
        );
    });

    it('não emite telemetria quando compressão é abortada', async () => {
        const { trackMetric, trackLog } = await import('@/lib/telemetry');

        // Slow fetch that we'll abort before it resolves
        globalThis.fetch = vi.fn().mockImplementation(
            () => new Promise((resolve) => setTimeout(resolve, 5000)),
        );

        const onUpdate = vi.fn();
        const attachment: FileAttachment = {
            id: 'tel-4',
            name: 'aborted.png',
            size: 5000,
            type: 'image/png',
            content: 'data:image/png;base64,abc',
        };

        const controller = startImageCompression(attachment, attachment.content!, onUpdate);
        controller.abort();

        // Wait a tick to let the catch path run
        await new Promise((r) => { setTimeout(r, 10); });

        // Should NOT have emitted any telemetry (aborted)
        expect(trackMetric).not.toHaveBeenCalledWith(
            'image.compression_completed', expect.anything(), expect.anything(), expect.anything(),
        );
        expect(trackLog).not.toHaveBeenCalledWith(
            'image.compression_failed', expect.anything(), expect.anything(),
        );
    });
});
