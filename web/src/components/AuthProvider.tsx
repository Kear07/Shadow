'use client';

import { installAuthFetch } from '@/lib/auth-fetch';

/**
 * Instala o Bearer rotativo antes de qualquer chamada ao ghost-server.
 *
 * Roda no topo do modulo, e nao num efeito: os efeitos dos filhos rodam antes
 * do efeito do pai, e a primeira chamada (carregar a config) saia sem token e
 * tomava 401. No servidor a instalacao e no-op, porque nao existe window.
 */
installAuthFetch();

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
