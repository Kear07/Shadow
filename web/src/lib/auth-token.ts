import { GHOST_URL } from '@/lib/ghost-url';

/**
 * Token rotativo do ghost-server.
 *
 * O launcher gera um bootstrap e passa para os dois processos. O navegador
 * pega esse bootstrap em /api/auth/bootstrap, troca por um token curto em
 * POST /auth/token e renova antes de expirar. O bootstrap continua valendo
 * durante a sessao (SHADOW_BOOTSTRAP_TTL), entao um reload ou uma aba nova
 * sempre consegue voltar a entrar.
 */

type TokenResponse = { token?: string; expires_in?: number };

const REFRESH_MARGIN_MS = 5_000;

let token: string | null = null;
let expiresAt = 0;
let inflight: Promise<string | null> | null = null;
let rawFetch: typeof fetch = (...args) => globalThis.fetch(...args);

/** O fetch sem o interceptor, para as chamadas de token nao recursarem. */
export function setRawFetch(fn: typeof fetch) {
  rawFetch = fn;
}

function store(data: TokenResponse | null): string | null {
  if (!data || typeof data.token !== 'string' || !data.token) return null;
  token = data.token;
  const ttl = typeof data.expires_in === 'number' ? data.expires_in : 30;
  expiresAt = Date.now() + ttl * 1000;
  return token;
}

async function postToken(body: unknown, bearer?: string): Promise<string | null> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const res = await rawFetch(`${GHOST_URL}/auth/token`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return store((await res.json()) as TokenResponse);
  } catch {
    return null;
  }
}

async function fetchBootstrap(): Promise<string | null> {
  try {
    const res = await rawFetch('/api/auth/bootstrap', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { bootstrap?: string };
    return typeof data.bootstrap === 'string' && data.bootstrap ? data.bootstrap : null;
  } catch {
    return null;
  }
}

async function renew(): Promise<string | null> {
  // 1) Renova com o token atual (sobrevive a sleep/idle).
  if (token) {
    const refreshed = await postToken({}, token);
    if (refreshed) return refreshed;
  }
  // 2) Volta ao bootstrap (primeiro load, reload, aba nova).
  const bootstrap = await fetchBootstrap();
  if (!bootstrap) return null;
  return postToken({ bootstrap });
}

/** Devolve um token valido, renovando quando falta ou esta perto de expirar. */
export async function getAuthToken(force = false): Promise<string | null> {
  if (!force && token && Date.now() < expiresAt - REFRESH_MARGIN_MS) return token;
  if (inflight) return inflight;
  inflight = renew().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Esquece o token em cache (usado nos testes). */
export function resetAuthToken() {
  token = null;
  expiresAt = 0;
  inflight = null;
}
