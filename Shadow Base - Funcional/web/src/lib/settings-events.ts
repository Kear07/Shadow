/**
 * Eventos customizados globais para abrir o dialog de Settings de qualquer lugar
 * e notificar mudanças de autenticação.
 *
 * Uso:
 *   openSettings("models-providers")   // abre Settings na tab especificada
 *   emitAuthUpdated("anthropic")       // notifica que o token de um provedor foi salvo
 *
 * O ChatPanel escuta ambos os eventos.
 */

const SETTINGS_OPEN_EVENT = "shadow:open-settings";
const AUTH_UPDATED_EVENT = "shadow:auth-updated";

export interface OpenSettingsDetail {
  tab?: string;
}

export interface AuthUpdatedDetail {
  providerId: string;
}

// ─── Abertura de Settings ─────────────────────────────────────────

/** Dispara evento global para abrir Settings (opcionalmente em uma tab específica). */
export function openSettings(tab?: string): void {
  window.dispatchEvent(
    new CustomEvent<OpenSettingsDetail>(SETTINGS_OPEN_EVENT, {
      detail: { tab },
    }),
  );
}

/** Inscreve-se em eventos de abertura de Settings. Retorna função de cleanup. */
export function onOpenSettings(
  callback: (tab?: string) => void,
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<OpenSettingsDetail>).detail;
    callback(detail?.tab);
  };
  window.addEventListener(SETTINGS_OPEN_EVENT, handler);
  return () => window.removeEventListener(SETTINGS_OPEN_EVENT, handler);
}

// ─── Auth Atualizado ──────────────────────────────────────────────

/** Notifica que o token de um provedor foi configurado/atualizado com sucesso. */
export function emitAuthUpdated(providerId: string): void {
  window.dispatchEvent(
    new CustomEvent<AuthUpdatedDetail>(AUTH_UPDATED_EVENT, {
      detail: { providerId },
    }),
  );
}

/** Inscreve-se em eventos de atualização de auth. Retorna função de cleanup. */
export function onAuthUpdated(
  callback: (providerId: string) => void,
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<AuthUpdatedDetail>).detail;
    if (detail?.providerId) callback(detail.providerId);
  };
  window.addEventListener(AUTH_UPDATED_EVENT, handler);
  return () => window.removeEventListener(AUTH_UPDATED_EVENT, handler);
}

// ─── Logout (voltar pra tela de login) ────────────────────────────

const LOGOUT_EVENT = "shadow:logout";

/** Dispara evento global para voltar à tela de login. */
export function emitLogout(): void {
  window.dispatchEvent(new CustomEvent(LOGOUT_EVENT));
}

/** Inscreve-se em eventos de logout. Retorna função de cleanup. */
export function onLogout(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener(LOGOUT_EVENT, handler);
  return () => window.removeEventListener(LOGOUT_EVENT, handler);
}
