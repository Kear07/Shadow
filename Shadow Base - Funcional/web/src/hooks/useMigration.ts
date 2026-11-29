/**
 * Hook de inicialização one-shot.
 * - Carrega config do ghost-server (GET /config)
 * - Migra agents do localStorage → server (one-shot, idempotente)
 * - Carrega agents do server
 *
 * Deve ser chamado uma única vez no mount do componente raiz (ChatPanel).
 * É fire-and-forget — não bloqueia a renderização.
 */

'use client';

import { useEffect } from 'react';
import { useGhostConfigStore } from '@/store/ghostConfigStore';
import { useAgentStore } from '@/store/agentStore';

export function useMigration(): void {
  useEffect(() => {
    // Apenas lê config do ghost-server (GET /config) — sem PATCH
    void useGhostConfigStore.getState().loadFromDisk();

    // Agent migration: localStorage → server (idempotente, fire-and-forget)
    // Then fetch agents from server to populate store
    void (async () => {
      const agentStore = useAgentStore.getState();
      await agentStore.migrateLocalAgents();
      await agentStore.fetchAgents();
    })();
  }, []); // [] — executa apenas no mount
}
