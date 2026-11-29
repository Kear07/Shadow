import { useState, useEffect, useRef, useCallback } from "react";
import { useChatStore } from "@/store/chatStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { useFilePaste, startImageCompression } from "../FileUpload";
import { trackMetric } from "@/lib/telemetry";
import type { FileAttachment } from "@shadow/shared";

export interface UseAttachmentsOptions {
  addFilesRef?: React.RefObject<((files: FileAttachment[]) => void) | null>;
}

export interface UseAttachmentsReturn {
  attachments: FileAttachment[];
  setAttachments: React.Dispatch<React.SetStateAction<FileAttachment[]>>;
  showCompressionDialog: boolean;
  setShowCompressionDialog: React.Dispatch<React.SetStateAction<boolean>>;
  handleFilesAdded: (files: FileAttachment[]) => void;
  handleFileRemove: (id: string) => void;
  handleSendWithoutPending: () => void;
  compressionControllers: React.RefObject<Map<string, AbortController>>;
  attachmentsCacheRef: React.RefObject<Map<string, FileAttachment[]>>;
  sessionId: string | undefined;
}

export function useAttachments(
  { addFilesRef }: UseAttachmentsOptions,
  handleSubmitRef: React.RefObject<(() => Promise<void>) | undefined>,
): UseAttachmentsReturn {
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [showCompressionDialog, setShowCompressionDialog] = useState(false);
  const compressionControllers = useRef(new Map<string, AbortController>());

  const attachmentsCacheRef = useRef(new Map<string, FileAttachment[]>());
  const attachmentsRef = useRef<FileAttachment[]>([]);
  attachmentsRef.current = attachments;
  const prevSessionIdRef = useRef<string | undefined>(undefined);

  const imageCompressionEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.IMAGE_COMPRESSION.key));
  const sessionId = useChatStore((s) => s.activeSessionId) ?? undefined;

  const updateAttachment = useCallback((id: string, updates: Partial<FileAttachment>) => {
    setAttachments((prev) => prev.map((f) => f.id === id ? { ...f, ...updates } : f));
  }, []);

  const handleFilesAdded = useCallback((files: FileAttachment[]) => {
    const processed = files.map((f) => {
      if (imageCompressionEnabled && f.type.startsWith("image/") && f.content) {
        const controller = startImageCompression(f, f.content, updateAttachment);
        compressionControllers.current.set(f.id, controller);
        return { ...f, compressing: true };
      }
      return f;
    });
    setAttachments((prev) => [...prev, ...processed]);
  }, [imageCompressionEnabled, updateAttachment]);

  const handleFileRemove = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((f) => f.id === id);
      compressionControllers.current.get(id)?.abort();
      compressionControllers.current.delete(id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  useFilePaste(handleFilesAdded, sessionId);

  // Expose handleFilesAdded for ChatPanel drop zone
  useEffect(() => {
    if (addFilesRef) {
      addFilesRef.current = handleFilesAdded;
      return () => { addFilesRef.current = null; };
    }
  }, [addFilesRef, handleFilesAdded]);

  // Save/restore attachments on session switch
  useEffect(() => {
    const prev = prevSessionIdRef.current;
    prevSessionIdRef.current = sessionId;

    if (prev && prev !== sessionId) {
      const current = attachmentsRef.current;
      if (current.length > 0) {
        attachmentsCacheRef.current.set(prev, current);
      } else {
        attachmentsCacheRef.current.delete(prev);
      }
      for (const [, ctrl] of compressionControllers.current) {
        ctrl.abort();
      }
      compressionControllers.current.clear();
    }

    const cached = sessionId ? attachmentsCacheRef.current.get(sessionId) : undefined;
    setAttachments(cached ?? []);
  }, [sessionId]);

  const handleSendWithoutPending = useCallback(() => {
    setAttachments((prev) => {
      let abortedCount = 0;
      for (const f of prev) {
        if (f.compressing) {
          compressionControllers.current.get(f.id)?.abort();
          compressionControllers.current.delete(f.id);
          if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
          abortedCount++;
        }
      }
      if (abortedCount > 0) {
        trackMetric("image.compression_aborted", "count", abortedCount);
      }
      return prev.filter((f) => !f.compressing);
    });
    setShowCompressionDialog(false);
    requestAnimationFrame(() => {
      handleSubmitRef.current?.()?.catch(() => {});
    });
  }, [handleSubmitRef]);

  return {
    attachments,
    setAttachments,
    showCompressionDialog,
    setShowCompressionDialog,
    handleFilesAdded,
    handleFileRemove,
    handleSendWithoutPending,
    compressionControllers,
    attachmentsCacheRef,
    sessionId,
  };
}
