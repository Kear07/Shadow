/**
 * ghost config Store — Gerenciamento de configuração do ghost-server.
 *
 * NÃO persiste em localStorage (a fonte de verdade é o ghost-server).
 * Carrega do ghost-server via GET /config e salva via PATCH /config.
 * O ghost-server aplica hot reload automaticamente (permissões, MCP, etc.).
 *
 * Skills são gerenciadas pelo skillsStore (endpoints dedicados /skills/*).
 * Este store cuida apenas de config geral e permissões.
 */

'use client';

import { create } from 'zustand';
import { type WolfConfig } from '@/lib/ghost-defaults';

// URL do ghost-server — mesma lógica do bridge
const WOLF_BASE_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

// Caminho do config (ghost-server usa ~/.shadow/opencode.json em prod, ~/shadow-config/.shadow-dev/opencode.json em dev)
const CONFIG_FILE_PATH =
  process.env.NODE_ENV === 'development'
    ? '~/shadow-config/.shadow-dev/opencode.json'
    : '~/.shadow/opencode.json';

// ─── Tipos ────────────────────────────────────────────────────────

interface WolfConfigState {
  /** Configuração carregada do ghost-server */
  config: WolfConfig | null;
  /** Permissões extraídas do config (chave → valor) */
  permissions: Record<string, unknown>;
  /** Caminho do ghost config (informativo) */
  filePath: string;
  /** Se está carregando */
  loading: boolean;
  /** Se está salvando */
  saving: boolean;
  /** Último erro */
  error: string | null;
  /** Se já foi carregado pelo menos uma vez */
  loaded: boolean;

  // ─── Ações ────────────────────────────────────────────────────
  /** Carrega a configuração do ghost-server */
  loadFromDisk: () => Promise<void>;
  /** Define uma permissão individual (chave = nome da tool ou wildcard, valor = allow/deny) */
  setPermission: (key: string, value: string) => Promise<void>;
  /** Remove uma permissão individual */
  removePermission: (key: string) => Promise<void>;
  /** Define todas as permissões de uma vez (substitui o mapa inteiro) */
  setAllPermissions: (permissions: Record<string, unknown>) => Promise<void>;
}

// ─── Helpers ──────────────────────────────────────────────────────

/** Extrai permissões do config completo */
function extractPermissions(config: WolfConfig | null): Record<string, unknown> {
  if (!config?.permission) return {};
  return { ...config.permission };
}

/** Lê config do ghost-server via GET /config */
async function readConfig(): Promise<WolfConfig> {
  let res: Response;
  try {
    res = await fetch(`${WOLF_BASE_URL}/config`, {
      headers: { 'Accept': 'application/json' },
    });
  } catch (err: unknown) {
    // Network error — ghost-server provavelmente não está rodando
    throw new Error(
      `Ghost server não está acessível em ${WOLF_BASE_URL}. Verifique se o servidor está rodando.`,
      { cause: err },
    );
  }

  if (!res.ok) {
    throw new Error(`GET /config falhou: ${res.status} ${res.statusText}`);
  }

  // Verifica se a resposta é JSON antes de parsear
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      `GET /config retornou content-type inesperado: "${contentType}". ` +
      `Ghost server pode não estar rodando em ${WOLF_BASE_URL}.`
    );
  }

  return await res.json() as WolfConfig;
}

/** Aplica patch parcial no ghost-server via PATCH /config (JSON Merge Patch) */
async function patchConfig(patch: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${WOLF_BASE_URL}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/merge-patch+json' },
      body: JSON.stringify(patch),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error('[WolfConfig] Falha ao salvar:', text);
      return { ok: false, error: text };
    }

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[WolfConfig] Erro de rede ao salvar:', msg);
    return { ok: false, error: msg };
  }
}

// ─── Store ────────────────────────────────────────────────────────

export const useGhostConfigStore = create<WolfConfigState>()((set, get) => ({
  config: null,
  permissions: {},
  filePath: CONFIG_FILE_PATH,
  loading: false,
  saving: false,
  error: null,
  loaded: false,

  loadFromDisk: async () => {
    set({ loading: true, error: null });
    try {
      const config = await readConfig();
      const permissions = extractPermissions(config);

      set({ config, permissions, loading: false, loaded: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[WolfConfig] Erro ao carregar:', msg);
      set({ loading: false, error: msg });
    }
  },

  setPermission: async (key: string, value: string) => {
    const { permissions } = get();
    const updated = { ...permissions, [key]: value };

    set({ saving: true, error: null });
    const result = await patchConfig({ permission: updated });
    if (result.ok) {
      const config = await readConfig();
      set({
        config,
        permissions: extractPermissions(config),
        saving: false,
      });
    } else {
      set({ saving: false, error: result.error ?? 'Erro ao salvar permissão' });
    }
  },

  removePermission: async (key: string) => {
    const { permissions } = get();
    const updated = { ...permissions };
    delete updated[key];

    set({ saving: true, error: null });
    const result = await patchConfig({ permission: updated });
    if (result.ok) {
      const config = await readConfig();
      set({
        config,
        permissions: extractPermissions(config),
        saving: false,
      });
    } else {
      set({ saving: false, error: result.error ?? 'Erro ao remover permissão' });
    }
  },

  setAllPermissions: async (newPermissions: Record<string, unknown>) => {
    set({ saving: true, error: null });
    const result = await patchConfig({ permission: newPermissions });
    if (result.ok) {
      const config = await readConfig();
      set({
        config,
        permissions: extractPermissions(config),
        saving: false,
      });
    } else {
      set({ saving: false, error: result.error ?? 'Erro ao salvar permissões' });
    }
  },
}));
