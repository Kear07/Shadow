import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { FileAttachment } from "@shadow/shared";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockChatStore: Record<string, unknown> = {
  activeSessionId: "session-1",
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockChatStore),
}));

const mockFlagsStore = {
  isEnabled: vi.fn().mockReturnValue(false),
};

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockFlagsStore as unknown as Record<string, unknown>),
}));

vi.mock("@/lib/flag-keys", () => ({
  FLAGS: { IMAGE_COMPRESSION: { key: "image_compression" } },
}));

vi.mock("../../FileUpload", () => ({
  useFilePaste: vi.fn(),
  startImageCompression: vi.fn().mockReturnValue({ abort: vi.fn() }),
}));

vi.mock("@/lib/telemetry", () => ({
  trackMetric: vi.fn(),
}));

import { useAttachments } from "../useAttachments";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeFile(overrides: Partial<FileAttachment> = {}): FileAttachment {
  return {
    id: `file-${Math.random().toString(36).slice(2, 6)}`,
    name: "test.txt",
    type: "text/plain",
    size: 100,
    content: "hello",
    ...overrides,
  } as FileAttachment;
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("useAttachments", () => {
  let handleSubmitRef: React.RefObject<(() => Promise<void>) | undefined>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockChatStore.activeSessionId = "session-1";
    mockFlagsStore.isEnabled = vi.fn().mockReturnValue(false);
    handleSubmitRef = { current: vi.fn().mockResolvedValue(undefined) };
  });

  // ── Estado inicial ──

  it("deve retornar estado inicial com lista vazia de attachments", () => {
    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    expect(result.current.attachments).toEqual([]);
    expect(result.current.showCompressionDialog).toBe(false);
    expect(result.current.sessionId).toBe("session-1");
  });

  // ── handleFilesAdded ──

  it("handleFilesAdded deve adicionar arquivos à lista", () => {
    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    const file1 = makeFile({ id: "f1", name: "a.txt" });
    const file2 = makeFile({ id: "f2", name: "b.txt" });

    act(() => {
      result.current.handleFilesAdded([file1, file2]);
    });

    expect(result.current.attachments).toHaveLength(2);
    expect(result.current.attachments[0].id).toBe("f1");
    expect(result.current.attachments[1].id).toBe("f2");
  });

  it("handleFilesAdded deve acumular com arquivos existentes", () => {
    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    act(() => {
      result.current.handleFilesAdded([makeFile({ id: "f1" })]);
    });
    act(() => {
      result.current.handleFilesAdded([makeFile({ id: "f2" })]);
    });

    expect(result.current.attachments).toHaveLength(2);
  });

  // ── handleFileRemove ──

  it("handleFileRemove deve remover o arquivo pelo id", () => {
    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    act(() => {
      result.current.handleFilesAdded([
        makeFile({ id: "f1", name: "keep.txt" }),
        makeFile({ id: "f2", name: "remove.txt" }),
      ]);
    });

    expect(result.current.attachments).toHaveLength(2);

    act(() => {
      result.current.handleFileRemove("f2");
    });

    expect(result.current.attachments).toHaveLength(1);
    expect(result.current.attachments[0].id).toBe("f1");
  });

  it("handleFileRemove deve revogar previewUrl se existir", () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, revokeObjectURL });

    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    const file = makeFile({
      id: "f1",
      previewUrl: "blob:http://localhost/abc",
    });

    act(() => {
      result.current.handleFilesAdded([file]);
    });

    act(() => {
      result.current.handleFileRemove("f1");
    });

    expect(revokeObjectURL).toHaveBeenCalledWith("blob:http://localhost/abc");
    vi.unstubAllGlobals();
  });

  // ── addFilesRef ──

  it("deve expor handleFilesAdded via addFilesRef", () => {
    const addFilesRef: React.RefObject<
      ((files: FileAttachment[]) => void) | null
    > = { current: null };

    renderHook(() => useAttachments({ addFilesRef }, handleSubmitRef));

    expect(addFilesRef.current).toBeTypeOf("function");
  });

  // ── sessionId ──

  it("deve refletir sessionId do chatStore", () => {
    mockChatStore.activeSessionId = "abc-123";

    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    expect(result.current.sessionId).toBe("abc-123");
  });

  it("sessionId deve ser undefined quando activeSessionId é null", () => {
    mockChatStore.activeSessionId = null;

    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    expect(result.current.sessionId).toBeUndefined();
  });

  // ── setAttachments direto ──

  it("setAttachments deve permitir atualização direta", () => {
    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    act(() => {
      result.current.setAttachments([makeFile({ id: "direct-1" })]);
    });

    expect(result.current.attachments).toHaveLength(1);
    expect(result.current.attachments[0].id).toBe("direct-1");
  });

  // ── handleSendWithoutPending ──

  it("handleSendWithoutPending deve remover arquivos em compressão e chamar submit", async () => {
    vi.useFakeTimers();

    const submitFn = vi.fn().mockResolvedValue(undefined);
    handleSubmitRef.current = submitFn;

    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    act(() => {
      result.current.handleFilesAdded([
        makeFile({ id: "f1", compressing: true } as Partial<FileAttachment>),
        makeFile({ id: "f2" }),
      ]);
    });

    expect(result.current.attachments).toHaveLength(2);

    act(() => {
      result.current.handleSendWithoutPending();
    });

    // Compressing file f1 should be removed
    expect(result.current.attachments).toHaveLength(1);
    expect(result.current.attachments[0].id).toBe("f2");
    expect(result.current.showCompressionDialog).toBe(false);

    vi.useRealTimers();
  });

  // ── Image compression ──

  it("handleFilesAdded deve marcar imagens como compressing quando flag está ativa", () => {
    mockFlagsStore.isEnabled = vi.fn().mockReturnValue(true);

    const { result } = renderHook(() =>
      useAttachments({ addFilesRef: undefined }, handleSubmitRef),
    );

    const imgFile = makeFile({
      id: "img-1",
      type: "image/png",
      content: "imgdata",
    });

    act(() => {
      result.current.handleFilesAdded([imgFile]);
    });

    expect(result.current.attachments[0].compressing).toBe(true);
  });
});
