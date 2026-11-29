/**
 * Provider lifecycle actions for the chat store.
 *
 * Extracted from chatStore.ts — initializeProvider and destroyProvider.
 * Handles bridge initialization, retry logic, and cleanup.
 */

import { ensureBridgeAI, useProviderStore } from "../providerStore";
import type { ChatSet, ChatGet } from "./types";
import {
  validateAndFixSelectedModel,
  ensureProviderReadyPromise,
  resolveProviderReadyIfPending,
  resetProviderReadyPromise,
  clearAllSuppressLoadMessages,
} from "./helpers";
import { registerGlobalCallbacks } from "./callbacks";

// ─── initializeProvider ───────────────────────────────────────────

export function createInitializeProvider(set: ChatSet, get: ChatGet) {
  return async (): Promise<void> => {
    // Criar a promise que restoreLastSession vai aguardar
    ensureProviderReadyPromise();

    try {
      set({ providerError: "Conectando ao backend..." });

      // Inicializar o bridge (cria provider, verifica saúde, inicia SSE)
      const ok = await useProviderStore.getState().initializeBridge();

      if (ok) {
        registerGlobalCallbacks(set, get);
        validateAndFixSelectedModel();
        set({ providerReady: true, providerError: null });
        resolveProviderReadyIfPending();
        void get().loadSessions();
        console.log("[chatStore] Provider inicializado com sucesso");
        return;
      }

      // O provider não está pronto ainda — iniciar retry em background
      set({ providerError: "Aguardando backend iniciar..." });

      const retryInBackground = async () => {
        const MAX_RETRIES = 30; // ~2.5 min total com backoff
        const provider = ensureBridgeAI();

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
          const delay = Math.min(1000 * Math.pow(1.5, attempt - 1), 5000);
          set({
            providerError: `Aguardando backend... (tentativa ${attempt}/${MAX_RETRIES})`,
          });
          await new Promise((r) => setTimeout(r, delay));

          try {
            const healthy = await provider.isHealthy();
            if (healthy) {
              console.log(`[chatStore] Backend conectado após ${attempt} tentativa(s)`);
              // Reinicializar o bridge para iniciar SSE listener
              const freshOk = await useProviderStore.getState().initializeBridge();
              if (freshOk) {
                registerGlobalCallbacks(set, get);
                validateAndFixSelectedModel();
              }
              set({
                providerReady: freshOk,
                providerError: freshOk ? null : "Falha ao reconectar ao backend",
              });
              resolveProviderReadyIfPending();
              if (freshOk) {
                void get().loadSessions();
              }
              return;
            }
          } catch {
            // Continua tentando
          }
        }

        // Esgotou tentativas
        set({
          providerReady: false,
          providerError: "Backend não está acessível. Verifique se o serviço está rodando.",
        });
        resolveProviderReadyIfPending();
      };

      // Executa retry em background (não bloqueia)
      void retryInBackground();
    } catch (error) {
      set({
        providerReady: false,
        providerError: `Erro ao inicializar provider: ${error}`,
      });
      resolveProviderReadyIfPending();
    }
  };
}

// ─── destroyProvider ──────────────────────────────────────────────

export function createDestroyProvider(set: ChatSet, _get: ChatGet) {
  return (): void => {
    useProviderStore.getState().destroyBridge();
    resetProviderReadyPromise();
    clearAllSuppressLoadMessages();
    set({
      providerReady: false,
      providerError: null,
      activeSessionId: null,
    });
  };
}
