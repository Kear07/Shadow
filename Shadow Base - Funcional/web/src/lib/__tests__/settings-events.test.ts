import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Testes para settings-events (sistema de eventos customizados).
 *
 * Como o vitest roda com environment: node (sem jsdom), precisamos
 * mockar `window` com um EventTarget nativo do Node.js.
 */

// Node.js não tem CustomEvent global até v22 — polyfill se necessário
class FakeCustomEvent<T = unknown> extends Event {
  detail: T;
  constructor(type: string, init?: { detail?: T }) {
    super(type);
    this.detail = init?.detail as T;
  }
}

beforeEach(() => {
  // Cria um EventTarget novo por teste para isolar listeners e evitar vazamento
  const fakeWindow = new EventTarget();

  // @ts-expect-error — injetando mock mínimo de window para testes
  globalThis.window = fakeWindow;

  if (typeof globalThis.CustomEvent === "undefined") {
    // @ts-expect-error — polyfill para Node < 22
    globalThis.CustomEvent = FakeCustomEvent;
  }

  // Limpa cache de módulos para cada teste usar o window mockado corretamente
  vi.resetModules();
});

afterEach(() => {
  // @ts-expect-error — limpeza do mock
  delete globalThis.window;
});

// Import dinâmico para o módulo usar nosso mock de window
async function loadModule() {
  const mod = await import("../settings-events");
  return mod;
}

describe("settings-events — abertura de settings", () => {
  it("deve disparar evento com a tab especificada", async () => {
    const { openSettings, onOpenSettings } = await loadModule();
    const handler = vi.fn();
    const cleanup = onOpenSettings(handler);

    openSettings("models-providers");

    expect(handler).toHaveBeenCalledWith("models-providers");
    cleanup();
  });

  it("deve disparar evento com undefined quando nenhuma tab é passada", async () => {
    const { openSettings, onOpenSettings } = await loadModule();
    const handler = vi.fn();
    const cleanup = onOpenSettings(handler);

    openSettings();

    expect(handler).toHaveBeenCalledWith(undefined);
    cleanup();
  });

  it("deve remover o listener após cleanup", async () => {
    const { openSettings, onOpenSettings } = await loadModule();
    const handler = vi.fn();
    const cleanup = onOpenSettings(handler);

    cleanup();
    openSettings("models-providers");

    expect(handler).not.toHaveBeenCalled();
  });

  it("deve notificar múltiplos listeners", async () => {
    const { openSettings, onOpenSettings } = await loadModule();
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    const c1 = onOpenSettings(handler1);
    const c2 = onOpenSettings(handler2);

    openSettings("general");

    expect(handler1).toHaveBeenCalledWith("general");
    expect(handler2).toHaveBeenCalledWith("general");
    c1();
    c2();
  });
});

describe("settings-events — atualização de auth", () => {
  it("deve disparar evento com o providerId correto", async () => {
    const { emitAuthUpdated, onAuthUpdated } = await loadModule();
    const handler = vi.fn();
    const cleanup = onAuthUpdated(handler);

    emitAuthUpdated("anthropic");

    expect(handler).toHaveBeenCalledWith("anthropic");
    cleanup();
  });

  it("deve funcionar com diferentes providers", async () => {
    const { emitAuthUpdated, onAuthUpdated } = await loadModule();
    const handler = vi.fn();
    const cleanup = onAuthUpdated(handler);

    emitAuthUpdated("github-copilot");

    expect(handler).toHaveBeenCalledWith("github-copilot");
    cleanup();
  });

  it("deve remover o listener de auth-updated após cleanup", async () => {
    const { emitAuthUpdated, onAuthUpdated } = await loadModule();
    const handler = vi.fn();
    const cleanup = onAuthUpdated(handler);

    cleanup();
    emitAuthUpdated("anthropic");

    expect(handler).not.toHaveBeenCalled();
  });

  it("deve notificar múltiplos listeners de auth-updated", async () => {
    const { emitAuthUpdated, onAuthUpdated } = await loadModule();
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    const c1 = onAuthUpdated(handler1);
    const c2 = onAuthUpdated(handler2);

    emitAuthUpdated("anthropic");

    expect(handler1).toHaveBeenCalledWith("anthropic");
    expect(handler2).toHaveBeenCalledWith("anthropic");
    c1();
    c2();
  });

  it("eventos de auth-updated e open-settings devem ser independentes", async () => {
    const { openSettings, onOpenSettings, emitAuthUpdated, onAuthUpdated } = await loadModule();
    const settingsHandler = vi.fn();
    const authHandler = vi.fn();
    const c1 = onOpenSettings(settingsHandler);
    const c2 = onAuthUpdated(authHandler);

    openSettings("general");
    expect(settingsHandler).toHaveBeenCalledTimes(1);
    expect(authHandler).not.toHaveBeenCalled();

    emitAuthUpdated("anthropic");
    expect(settingsHandler).toHaveBeenCalledTimes(1);
    expect(authHandler).toHaveBeenCalledTimes(1);

    c1();
    c2();
  });
});
