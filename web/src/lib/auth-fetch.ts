import { GHOST_URL } from '@/lib/ghost-url';
import { getAuthToken, setRawFetch } from '@/lib/auth-token';

/**
 * Coloca o Bearer rotativo em toda requisicao que o app faz ao ghost-server e
 * repete uma vez com token novo em caso de 401.
 *
 * Instalado uma vez, antes do app renderizar, para que todos os pontos de
 * chamada existentes continuem funcionando sem mudanca.
 */

let installed = false;

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function installAuthFetch() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const original = window.fetch.bind(window);
  setRawFetch(original);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (!url.startsWith(GHOST_URL)) return original(input, init);

    const withToken = async (value: string | null) => {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      if (value) headers.set('Authorization', `Bearer ${value}`);
      return original(input, { ...init, headers });
    };

    let res = await withToken(await getAuthToken());
    if (res.status === 401) {
      res = await withToken(await getAuthToken(true));
    }
    return res;
  };
}
