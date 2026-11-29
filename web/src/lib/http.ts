import { GHOST_URL } from '@/lib/ghost-url';

/**
 * Minimal HTTP client that prefixes all paths with the ghost-server base URL.
 * Drop-in replacement for the ghostClient used in Nitro.
 */
export const ghostClient = {
  async fetch(path: string, init?: RequestInit): Promise<Response> {
    const url = path.startsWith('http') ? path : `${GHOST_URL}${path}`;
    return fetch(url, init);
  },
};
