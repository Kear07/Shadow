'use client';

import { useEffect } from 'react';
import { installAuthFetch } from '@/lib/auth-fetch';

/**
 * Instala o Bearer rotativo antes de qualquer chamada ao ghost-server.
 *
 * Fica no topo da arvore (layout) e nao renderiza nada: o trabalho e so
 * trocar o window.fetch uma vez, no primeiro efeito do cliente.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    installAuthFetch();
  }, []);

  return <>{children}</>;
}
