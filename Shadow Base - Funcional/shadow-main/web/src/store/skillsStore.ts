/**
 * Skills Store — wrapper HTTP fino sobre a API REST do ghost-server.
 *
 * Backend é source of truth. Sem localStorage, sem sync bridges.
 * Endpoints consumidos:
 *   GET    /skills                   — listar skills (agent + project)
 *   POST   /skills                   — criar skill
 *   DELETE  /skills/{slug}?source=   — remover skill
 *   POST   /skills/{slug}/toggle     — habilitar/desabilitar
 *   POST   /skills/install           — instalar do GitHub
 *   GET    /skills/remote?repo=      — listar skills de um repo remoto
 *   POST   /skills/reload            — recarregar do filesystem
 */

import { create } from 'zustand';
import { useChatStore } from './chatStore';

// ─── Config ──────────────────────────────────────────────────────────────────

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

/**
 * Build skills API URL with dynamic working directory from chatStore.
 * Falls back to NEXT_PUBLIC_PROJECT_DIR env var if chatStore has no directory.
 */
function skillsUrl(path: string, params?: Record<string, string>): string {
  const url = new URL(`${GHOST_URL}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v) url.searchParams.set(k, v);
    }
  }
  // Send current working directory so backend resolves project skills correctly
  if (!url.searchParams.has('directory')) {
    const dir = useChatStore.getState().workingDirectory
      || process.env.NEXT_PUBLIC_PROJECT_DIR
      || '';
    if (dir && dir !== '.') {
      url.searchParams.set('directory', dir);
    }
  }
  return url.toString();
}

// ─── Types (mirror backend Skill struct) ─────────────────────────────────────

export type SkillSource = 'agent' | 'project';

/** Source tool that originated the skill (which AI tool's config dir it comes from) */
export type SkillSourceTool =
  | 'ghost'
  | 'claude'
  | 'agents'
  | 'openai'
  | 'copilot'
  | 'cursor'
  | 'windsurf'
  | 'other';

export interface Skill {
  slug: string;
  name: string;
  description: string;
  source: SkillSource;
  enabled: boolean;
  hasScripts: boolean;
  content: string;
  path: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  githubSource?: string;
  computedHash?: string;
  /** Parent directory that contains the skill (e.g. ~/.shadow/skills) */
  sourceDir?: string;
  /** Which AI tool config dir the skill originated from */
  sourceTool?: SkillSourceTool;
}

/** Mirrors backend skills.RemoteSkill (discovered in GitHub repo) */
export interface RemoteSkill {
  name: string;
  description: string;
  path: string;        // path within repo, e.g. "skills/code-review"
  hasScripts: boolean;
}

/** Mirrors backend skills.InstallResult */
export interface InstallResult {
  slug: string;
  source: string;      // "agent" or "project"
  path: string;        // installed path on disk
  total: number;       // total files to download
  success: number;     // files downloaded successfully
  skipped: number;     // files skipped due to errors
}

/** Mirrors backend RegistrySkill from S3 registry */
export interface RegistrySkill {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  category?: string;
  tags?: string[];
  hasScripts: boolean;
  downloadUrl: string;
  size?: number;
  updatedAt?: string;
}

/** RegistrySkill annotated with local install info */
export interface AnnotatedRegistrySkill extends RegistrySkill {
  installed: boolean;
  installedVersion?: string;
  updateAvailable: boolean;
}

// ─── Store ───────────────────────────────────────────────────────────────────

interface SkillsState {
  /** All skills from backend */
  skills: Skill[];
  /** Loading state */
  loading: boolean;
  /** Unique ID of skill being removed (source:slug) */
  removing: string | null;
  /** Installing from GitHub */
  installing: boolean;
  /** Error message */
  error: string | null;
  /** Remote skills for GitHub install */
  remoteSkills: RemoteSkill[];
  /** Remote loading */
  remoteLoading: boolean;

  // ── Registry ─────────────────────────────────────────────────────────────

  /** Skills available in the S3 registry */
  registrySkills: AnnotatedRegistrySkill[];
  /** Registry loading state */
  registryLoading: boolean;
  /** Registry error */
  registryError: string | null;
  /** Skill ID currently being installed from registry */
  registryInstalling: string | null;

  // ── Actions ──────────────────────────────────────────────────────────────

  /** Fetch all skills from backend */
  fetchSkills: () => Promise<void>;
  /** Toggle skill enabled/disabled */
  toggleSkill: (slug: string, source: SkillSource, enabled: boolean) => Promise<void>;
  /** Create a new skill */
  createSkill: (slug: string, name: string, description: string, content: string) => Promise<Skill | null>;
  /** Remove a skill */
  removeSkill: (slug: string, source: SkillSource) => Promise<void>;
  /** Install from GitHub */
  installSkill: (repo: string, skill?: string, scope?: SkillSource) => Promise<InstallResult | null>;
  /** List remote skills from a GitHub repo */
  fetchRemoteSkills: (repo: string) => Promise<void>;
  /** Reload skills from filesystem */
  reloadSkills: () => Promise<void>;
  /** Clear error */
  clearError: () => void;

  /** Fetch skills available in the S3 registry */
  fetchRegistry: () => Promise<void>;
  /** Install a skill from registry (or update if already installed) */
  installFromRegistry: (skillId: string) => Promise<void>;
}

export const useSkillsStore = create<SkillsState>()((set, get) => ({
  skills: [],
  loading: false,
  removing: null,
  installing: false,
  error: null,
  remoteSkills: [],
  remoteLoading: false,
  registrySkills: [],
  registryLoading: false,
  registryError: null,
  registryInstalling: null,

  fetchSkills: async () => {
    set({ loading: true, error: null });
    try {
      const res = await fetch(skillsUrl('/skills'), { cache: 'no-store' });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(body || `HTTP ${res.status}`);
      }
      const data: { skills: Skill[]; agentDir: string; projectDir: string } = await res.json();
      set({ skills: data.skills ?? [], loading: false });
    } catch (err) {
      console.error('[Skills] fetch failed:', err);
      set({ loading: false, error: String(err) });
    }
  },

  toggleSkill: async (slug, source, enabled) => {
    // Optimistic update
    set((s) => ({
      skills: s.skills.map((sk) =>
        sk.slug === slug && sk.source === source ? { ...sk, enabled } : sk,
      ),
    }));

    try {
      const res = await fetch(skillsUrl(`/skills/${encodeURIComponent(slug)}/toggle`, { source }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        // Rollback
        set((s) => ({
          skills: s.skills.map((sk) =>
            sk.slug === slug && sk.source === source ? { ...sk, enabled: !enabled } : sk,
          ),
        }));
        const body = await res.text();
        console.error('[Skills] toggle failed:', body);
      }
    } catch (err) {
      // Rollback
      set((s) => ({
        skills: s.skills.map((sk) =>
          sk.slug === slug && sk.source === source ? { ...sk, enabled: !enabled } : sk,
        ),
      }));
      console.error('[Skills] toggle failed:', err);
    }
  },

  createSkill: async (slug, name, description, content) => {
    set({ error: null });
    try {
      const res = await fetch(skillsUrl('/skills'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, name, description, content }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const skill: Skill = await res.json();
      // Add to local state
      set((s) => ({ skills: [...s.skills, skill] }));
      return skill;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ error: msg });
      console.error('[Skills] create failed:', msg);
      return null;
    }
  },

  removeSkill: async (slug, source) => {
    set({ removing: `${source}:${slug}`, error: null });
    try {
      const res = await fetch(skillsUrl(`/skills/${encodeURIComponent(slug)}`, { source }), {
        method: 'DELETE',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      // Remove from local state and refresh registry (installed status may change)
      set((s) => ({
        skills: s.skills.filter((sk) => !(sk.slug === slug && sk.source === source)),
        removing: null,
      }));
      // Fire-and-forget: refresh registry to update installed/update badges
      void get().fetchRegistry();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ removing: null, error: msg });
      console.error('[Skills] remove failed:', msg);
    }
  },

  installSkill: async (repo, skill, scope) => {
    set({ installing: true, error: null });
    try {
      const res = await fetch(skillsUrl('/skills/install'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo,
          skill: skill || undefined,
          scope: scope || 'agent',
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const result: InstallResult = await res.json();
      // Refetch skills and registry to update installed status
      await Promise.all([get().fetchSkills(), get().fetchRegistry()]);
      set({ installing: false });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ installing: false, error: msg });
      console.error('[Skills] install failed:', msg);
      return null;
    }
  },

  fetchRemoteSkills: async (repo) => {
    set({ remoteLoading: true, remoteSkills: [], error: null });
    try {
      const res = await fetch(skillsUrl('/skills/remote', { repo }));
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data: { repo: string; skills: RemoteSkill[] } = await res.json();
      set({ remoteSkills: data.skills ?? [], remoteLoading: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ remoteLoading: false, error: msg });
      console.error('[Skills] fetchRemote failed:', msg);
    }
  },

  reloadSkills: async () => {
    set({ loading: true, error: null });
    try {
      const res = await fetch(skillsUrl('/skills/reload'), { method: 'POST', cache: 'no-store' });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(body || `HTTP ${res.status}`);
      }
      const data: { skills: Skill[] } = await res.json();
      set({ skills: data.skills ?? [], loading: false });
    } catch (err) {
      console.error('[Skills] reload failed:', err);
      set({ loading: false, error: String(err) });
    }
  },

  clearError: () => set({ error: null }),

  fetchRegistry: async () => {
    set({ registryLoading: true, registryError: null });
    try {
      const res = await fetch(skillsUrl('/skills/registry'), { cache: 'no-store' });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(body || `HTTP ${res.status}`);
      }
      const data: AnnotatedRegistrySkill[] = await res.json();
      set({ registrySkills: data ?? [], registryLoading: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[Skills] fetchRegistry failed:', msg);
      set({ registryLoading: false, registryError: msg });
    }
  },

  installFromRegistry: async (skillId: string) => {
    set({ registryInstalling: skillId, registryError: null });
    try {
      const res = await fetch(skillsUrl('/skills/install-registry'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      // Refresh both local skills and registry to update installed status
      await Promise.all([get().fetchSkills(), get().fetchRegistry()]);
      set({ registryInstalling: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[Skills] installFromRegistry failed:', msg);
      set({ registryInstalling: null, registryError: msg });
    }
  },
}));
