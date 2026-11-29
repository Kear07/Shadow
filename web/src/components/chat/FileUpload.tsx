"use client";

import { useRef, useCallback } from "react";
import type { FileAttachment } from "@shadow/shared";
import { type ElectronWindow } from "@/store/settingsStore";

type ContentKind = "path" | "data-url" | "inline";
import { Paperclip, X, File, Image, FileText, FolderOpen, FileArchive } from "lucide-react";
import { IconButton, Spinner } from "@/design-system";
import { GHOST_URL } from "@/lib/ghost-url";
import { cn } from "@/lib/utils";
import { trackMetric, trackLog } from "@/lib/telemetry";

interface FileUploadButtonProps {
  onFilesAdded: (files: FileAttachment[]) => void;
  sessionId?: string;
}

interface FilePreviewProps {
  attachments: FileAttachment[];
  onRemove: (id: string) => void;
}

/** Input type for compression: File/Blob (multipart) or data URL string (JSON) */
type CompressionInput = File | Blob | string;

/** Returns the appropriate Lucide icon component for a file MIME type */
export function getFileIcon(type: string) {
  if (type === "directory") return FolderOpen;
  if (type.startsWith("image/")) return Image;
  if (type.startsWith("text/") || type.includes("json") || type.includes("javascript") || type.includes("typescript") || type.includes("yaml") || type.includes("xml")) return FileText;
  if (type.includes("zip") || type.includes("tar") || type.includes("gzip") || type.includes("rar") || type.includes("7z")) return FileArchive;
  return File;
}

/** Formats byte count into human-readable string (e.g. "1.5MB") */
export function formatSize(bytes: number): string {
  if (bytes === 0) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}GB`;
}

/** Process a single file via Electron cache API */
async function processFileViaElectron(
  file: File,
  filePath: string | undefined,
  api: any,
  sessionId?: string,
): Promise<{ content?: string; contentKind?: ContentKind; isDir: boolean }> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const buffer = new Uint8Array(arrayBuffer);
    const content = await api.saveFileToCache({
      buffer, filename: file.name,
      mime: file.type || "application/octet-stream", sessionId,
    });
    return { content, contentKind: "path", isDir: false };
  } catch {
    // arrayBuffer() failed — likely a directory or unreadable file
    if (filePath) return { content: filePath, contentKind: "path", isDir: true };
    return processFileFallback(file);
  }
}

/** Fallback file processing (no Electron path) */
async function processFileFallback(file: File): Promise<{ content?: string; contentKind?: ContentKind; isDir: boolean }> {
  const isImage = file.type.startsWith("image/");
  const isTextFile = file.type.startsWith("text/") || isTextExtension(file.name);

  if (isTextFile) {
    try {
      return { content: await file.text(), contentKind: "inline", isDir: false };
    } catch { /* ignore */ }
  } else if (isImage) {
    return { content: await readFileAsDataUrl(file), contentKind: "data-url", isDir: false };
  }
  return { isDir: false };
}

/** Process a file in web mode (no Electron) */
async function processFileWeb(file: File): Promise<{ content?: string; contentKind?: ContentKind; previewUrl?: string }> {
  const isImage = file.type.startsWith("image/");
  if (isImage) {
    return { content: await readFileAsDataUrl(file), contentKind: "data-url", previewUrl: URL.createObjectURL(file) };
  }
  const isText = file.type.startsWith("text/") || isTextExtension(file.name);
  if (isText) {
    return { content: await file.text(), contentKind: "inline" };
  }
  return {};
}

function getElectronApi() {
  return typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null;
}

/** Processa um FileList em FileAttachment[] — reutilizável em drag-and-drop */
export async function processFileList(fileList: FileList | File[], sessionId?: string): Promise<FileAttachment[]> {
  const files = Array.from(fileList);
  const processed: FileAttachment[] = [];
  const api = getElectronApi();

  for (const file of files) {
    const id = `file-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
    const filePath = api?.getPathForFile?.(file) || undefined;
    const hasNoExtension = !file.name.includes(".");
    const isImage = file.type.startsWith("image/");

    let content: string | undefined;
    let contentKind: ContentKind | undefined;
    let previewUrl: string | undefined;
    let isDir = file.type === "" && hasNoExtension && !!filePath;

    if (isDir) {
      content = filePath;
      contentKind = "path";
    } else if (api?.saveFileToCache) {
      const result = await processFileViaElectron(file, filePath, api, sessionId);
      content = result.content;
      contentKind = result.contentKind;
      isDir = result.isDir;
      if (isImage) previewUrl = URL.createObjectURL(file);
    } else {
      const result = await processFileWeb(file);
      content = result.content;
      contentKind = result.contentKind;
      previewUrl = result.previewUrl;
    }

    processed.push({
      id, name: file.name, size: file.size,
      type: isDir ? "directory" : (file.type || "application/octet-stream"),
      content, contentKind, previewUrl,
    });
  }

  return processed;
}

const TEXT_EXTENSIONS = new Set([
  'json', 'js', 'ts', 'tsx', 'jsx', 'md', 'yaml', 'yml', 'toml',
  'css', 'html', 'xml', 'sql', 'py', 'rb', 'go', 'rs', 'java',
  'c', 'cpp', 'h', 'sh', 'bash', 'env', 'ini', 'cfg', 'conf',
  'log', 'csv', 'diff', 'patch', 'vue', 'svelte', 'astro', 'swift',
  'kt', 'scala', 'lua', 'php', 'pl', 'r', 'graphql', 'proto',
  'tf', 'hcl', 'nix', 'zig', 'mjs', 'cjs',
]);

/** Checks if a filename has a known text-file extension */
export function isTextExtension(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return TEXT_EXTENSIONS.has(ext);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
}

/** Response type from POST /image/compress */
interface CompressImageResponse {
  dataUri: string;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  processed: boolean;
}

/**
 * Comprime uma imagem via ghost-server POST /image/compress.
 * Aceita File (multipart) ou data URL string (JSON).
 * Retorna null em caso de falha (fallback: usa original).
 */
export async function compressImageViaServer(
  input: CompressionInput,
  signal?: AbortSignal,
): Promise<CompressImageResponse | null> {
  try {
    let resp: Response;
    if (typeof input === "string") {
      // Data URL → JSON body
      resp = await fetch(`${GHOST_URL}/image/compress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUri: input }),
        signal,
      });
    } else {
      // File or Blob → multipart/form-data
      const formData = new FormData();
      formData.append("file", input);
      resp = await fetch(`${GHOST_URL}/image/compress`, {
        method: "POST",
        body: formData,
        signal,
      });
    }
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    // Network error, abort, etc — graceful fallback
    return null;
  }
}

/**
 * Resolve the compression input: in Electron, content is a file system path
 * (contentKind === "path") which the server cannot parse as a data URI.
 * Use the previewUrl blob (created via URL.createObjectURL during processFileList)
 * to recover the original file bytes and send as multipart File instead.
 */
export async function resolveCompressionInput(
  input: CompressionInput,
  attachment: FileAttachment,
): Promise<CompressionInput> {
  if (typeof input === "string" && attachment.contentKind === "path" && attachment.previewUrl) {
    const resp = await fetch(attachment.previewUrl);
    return await resp.blob();
  }
  return input;
}

/**
 * Dispara compressão assíncrona de uma imagem e chama onUpdate
 * quando a compressão terminar (ou falhar).
 */
export function startImageCompression(
  attachment: FileAttachment,
  input: CompressionInput,
  onUpdate: (id: string, updates: Partial<FileAttachment>) => void,
): AbortController {
  const controller = new AbortController();

  resolveCompressionInput(input, attachment)
    .then((resolved) => {
      if (controller.signal.aborted) return null;
      return compressImageViaServer(resolved, controller.signal);
    })
    .then((result) => {
      if (controller.signal.aborted) return;

      if (result?.processed) {
        const reductionPct = result.originalSize > 0
          ? Math.round((1 - result.compressedSize / result.originalSize) * 100)
          : 0;
        trackMetric("image.compression_completed", "count", 1, {
          original_size: String(result.originalSize),
          compressed_size: String(result.compressedSize),
          reduction_percent: String(reductionPct),
          mime_type: attachment.type,
        });
        trackMetric("image.compression_saved_bytes", "histogram", result.originalSize - result.compressedSize);
        onUpdate(attachment.id, {
          content: result.dataUri,
          contentKind: "data-url",
          compressing: false,
          compressedSize: result.compressedSize,
          size: result.originalSize, // keep original size for display
        });
      } else {
        trackMetric("image.compression_skipped", "count", 1, {
          mime_type: attachment.type,
        });
        // No compression needed or failed — just mark as done
        onUpdate(attachment.id, { compressing: false });
      }
    })
    .catch(() => {
      // Ensure attachment never stays stuck in compressing state
      if (!controller.signal.aborted) {
        trackLog("image.compression_failed", "WARN", {
          mime_type: attachment.type,
          file_size: String(attachment.size),
        });
        onUpdate(attachment.id, { compressing: false });
      }
    });

  return controller;
}

/**
 * Botão de upload de arquivos — apenas o ícone de clipe + input hidden.
 */
export function FileUploadButton({ onFilesAdded, sessionId }: Readonly<FileUploadButtonProps>) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        const processed = await processFileList(e.target.files, sessionId);
        if (processed.length > 0) onFilesAdded(processed);
        e.target.value = "";
      }
    },
    [onFilesAdded, sessionId],
  );

  return (
    <>
      <IconButton
        onClick={() => inputRef.current?.click()}
        className="h-7 w-7 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/50"
        title="Anexar arquivo"
      >
        <Paperclip className="h-4 w-4" />
      </IconButton>
      <input // ds-guardrail-ignore
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleChange}
      />
    </>
  );
}

/** Returns the border class based on compression state */
function fileBorderClass(isCompressing: boolean, wasCompressed: boolean): string {
  if (isCompressing) return "border-warning/40";
  if (wasCompressed) return "border-success/40";
  return "border-border/50";
}

/** Renders the file size/status subtitle */
function FileSubtitle({ file, isCompressing, wasCompressed, isDir }: Readonly<{
  file: FileAttachment;
  isCompressing: boolean;
  wasCompressed: boolean;
  isDir: boolean;
}>) {
  if (isCompressing) {
    return (
      <div className="flex items-center gap-1">
        <Spinner size={8} className="text-warning" />
        <p className="text-xs text-warning font-medium">Comprimindo...</p>
      </div>
    );
  }
  if (wasCompressed) {
    return (
      <p className="text-xs text-muted-foreground">
        {formatSize(file.size)} → <span className="text-success font-semibold">{formatSize(file.compressedSize!)}</span>
      </p>
    );
  }
  if (!isDir) {
    return <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>;
  }
  return null;
}

/**
 * Preview de arquivos anexados — barra horizontal de chips com estados de compressão.
 */
export function FilePreview({ attachments, onRemove }: Readonly<FilePreviewProps>) {
  if (attachments.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {attachments.map((file) => {
        const Icon = getFileIcon(file.type);
        const isDir = file.type === "directory";
        const isCompressing = file.compressing === true;
        const wasCompressed = file.compressedSize != null && file.compressedSize > 0;
        return (
          <div
            key={file.id}
            className={cn(
              "flex items-center gap-1.5 px-2 py-1 rounded-lg max-w-[200px] group relative overflow-hidden",
              "bg-muted/30 border transition-colors",
              fileBorderClass(isCompressing, wasCompressed),
            )}
          >
            {/* Shimmer animation during compression */}
            {isCompressing && (
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-warning/10 to-transparent animate-[shimmer_1.5s_infinite]" />
            )}

            {file.previewUrl ? (
              <img
                src={file.previewUrl}
                alt={file.name}
                className={cn(
                  "h-5 w-5 rounded object-cover shrink-0",
                  isCompressing && "opacity-70",
                )}
              />
            ) : (
              <Icon className={`h-3.5 w-3.5 shrink-0 ${isDir ? "text-primary" : "text-muted-foreground"}`} />
            )}
            <div className="min-w-0 flex-1 relative z-[1]">
              <p className="text-xs text-foreground truncate">{file.name}</p>
              <FileSubtitle file={file} isCompressing={isCompressing} wasCompressed={wasCompressed} isDir={isDir} />
            </div>
            <IconButton
              size="xs"
              variant="destructive"
              onClick={() => onRemove(file.id)}
              className="opacity-0 group-hover:opacity-100 relative z-[1]"
            >
              <X className="h-2.5 w-2.5" />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Hook para manejar paste de arquivos no textarea.
 */
export function useFilePaste(onFilesAdded: (files: FileAttachment[]) => void, sessionId?: string) {
  const handlePaste = useCallback(
    async (e: React.ClipboardEvent) => {
      const items = Array.from(e.clipboardData.items);
      const fileItems = items.filter((item) => item.kind === "file");

      if (fileItems.length === 0) return;

      const files = fileItems
        .map((item) => item.getAsFile())
        .filter((f): f is globalThis.File => f !== null);

      if (files.length > 0) {
        const processed = await processFileList(files, sessionId);
        if (processed.length > 0) onFilesAdded(processed);
      }
    },
    [onFilesAdded, sessionId],
  );

  return { handlePaste };
}
