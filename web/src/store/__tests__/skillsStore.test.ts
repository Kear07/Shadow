import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { silenceConsole } from '@/__tests__/suppress-console';

// ─── Mock chatStore (imported by skillsStore for workingDirectory) ──────────
vi.mock('@/store/chatStore', () => ({
  useChatStore: {
    getState: () => ({
      workingDirectory: '/test/project',
    }),
  },
}));

import { useSkillsStore, type Skill, type SkillSourceTool, type RemoteSkill, type InstallResult, type AnnotatedRegistrySkill } from '@/store/skillsStore';

// ─── Mock fetch globally ────────────────────────────────────────────────────

const mockFetch = vi.fn() as Mock;
vi.stubGlobal('fetch', mockFetch);

// ─── Helpers ────────────────────────────────────────────────────────────────

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

const SKILL_A: Skill = {
  slug: 'code-review',
  name: 'Code Review',
  description: 'Reviews code quality',
  source: 'agent',
  enabled: true,
  hasScripts: false,
  content: '# Code Review\nReview code.',
  path: '/home/.shadow/skills/code-review',
  sourceDir: '/home/.shadow/skills',
  sourceTool: 'ghost',
};

const SKILL_B: Skill = {
  slug: 'testing',
  name: 'Testing',
  description: 'Writes tests',
  source: 'project',
  enabled: false,
  hasScripts: true,
  content: '# Testing\nWrite tests.',
  path: '/project/.claude/skills/testing',
  sourceDir: '/project/.claude/skills',
  sourceTool: 'claude',
};

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('skillsStore', () => {
  beforeEach(() => {
    // Silencia logs esperados em testes de paths de erro
    silenceConsole('error');

    mockFetch.mockReset();
    // Reset store
    useSkillsStore.setState({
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
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── Initial state ──────────────────────────────────────────────────────

  describe('initial state', () => {
    it('has empty skills array', () => {
      expect(useSkillsStore.getState().skills).toEqual([]);
    });

    it('has loading false', () => {
      expect(useSkillsStore.getState().loading).toBe(false);
    });

    it('has removing null', () => {
      expect(useSkillsStore.getState().removing).toBeNull();
    });

    it('has installing false', () => {
      expect(useSkillsStore.getState().installing).toBe(false);
    });

    it('has error null', () => {
      expect(useSkillsStore.getState().error).toBeNull();
    });

    it('has empty remoteSkills', () => {
      expect(useSkillsStore.getState().remoteSkills).toEqual([]);
    });

    it('has remoteLoading false', () => {
      expect(useSkillsStore.getState().remoteLoading).toBe(false);
    });
  });

  // ─── fetchSkills ────────────────────────────────────────────────────────

  describe('fetchSkills', () => {
    it('fetches and sets skills from server', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({
          skills: [SKILL_A, SKILL_B],
          agentDir: '/home/.shadow/skills',
          projectDir: '/project/.wolf/skills',
        }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.skills).toHaveLength(2);
      expect(state.skills[0].slug).toBe('code-review');
      expect(state.skills[1].slug).toBe('testing');
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
    });

    it('sets loading to true during fetch', async () => {
      let capturedLoading = false;
      mockFetch.mockImplementationOnce(() => {
        capturedLoading = useSkillsStore.getState().loading;
        return Promise.resolve(
          jsonResponse({ skills: [], agentDir: '', projectDir: '' }),
        );
      });

      await useSkillsStore.getState().fetchSkills();
      expect(capturedLoading).toBe(true);
    });

    it('handles null skills in response', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: null, agentDir: '', projectDir: '' }),
      );

      await useSkillsStore.getState().fetchSkills();
      expect(useSkillsStore.getState().skills).toEqual([]);
    });

    it('handles HTTP error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Internal Server Error'),
      } as unknown as Response);

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.loading).toBe(false);
      expect(state.error).toContain('Internal Server Error');
    });

    it('handles network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection refused'));

      await useSkillsStore.getState().fetchSkills();

      expect(useSkillsStore.getState().loading).toBe(false);
      expect(useSkillsStore.getState().error).toContain('Connection refused');
    });

    it('sends directory param in URL', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: [], agentDir: '', projectDir: '' }),
      );

      await useSkillsStore.getState().fetchSkills();

      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain('directory=');
    });

    it('preserves sourceDir and sourceTool from response', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({
          skills: [SKILL_A, SKILL_B],
          agentDir: '/home/.shadow/skills',
          projectDir: '/project/.wolf/skills',
        }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.skills[0].sourceDir).toBe('/home/.shadow/skills');
      expect(state.skills[0].sourceTool).toBe('ghost');
      expect(state.skills[1].sourceDir).toBe('/project/.claude/skills');
      expect(state.skills[1].sourceTool).toBe('claude');
    });

    it('handles skills without sourceDir/sourceTool (backward compat)', async () => {
      const legacySkill: Skill = {
        slug: 'legacy',
        name: 'Legacy',
        description: 'Old skill',
        source: 'agent',
        enabled: true,
        hasScripts: false,
        content: '# Legacy',
        path: '/skills/legacy',
        // no sourceDir or sourceTool
      };

      mockFetch.mockResolvedValueOnce(
        jsonResponse({
          skills: [legacySkill],
          agentDir: '',
          projectDir: '',
        }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.skills[0].sourceDir).toBeUndefined();
      expect(state.skills[0].sourceTool).toBeUndefined();
    });
  });

  // ─── toggleSkill ────────────────────────────────────────────────────────

  describe('toggleSkill', () => {
    beforeEach(() => {
      useSkillsStore.setState({ skills: [SKILL_A, { ...SKILL_B }] });
    });

    it('optimistically updates enabled state', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

      const promise = useSkillsStore.getState().toggleSkill('testing', 'project', true);

      // Optimistic update should be immediate
      expect(
        useSkillsStore.getState().skills.find((s) => s.slug === 'testing')?.enabled,
      ).toBe(true);

      await promise;
    });

    it('rolls back on server error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve('fail'),
      } as unknown as Response);

      await useSkillsStore.getState().toggleSkill('testing', 'project', true);

      // Should rollback
      expect(
        useSkillsStore.getState().skills.find((s) => s.slug === 'testing')?.enabled,
      ).toBe(false);
    });

    it('rolls back on network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network fail'));

      await useSkillsStore.getState().toggleSkill('code-review', 'agent', false);

      // Should rollback to original (true)
      expect(
        useSkillsStore.getState().skills.find((s) => s.slug === 'code-review')?.enabled,
      ).toBe(true);
    });

    it('does not affect other skills', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

      await useSkillsStore.getState().toggleSkill('testing', 'project', true);

      expect(
        useSkillsStore.getState().skills.find((s) => s.slug === 'code-review')?.enabled,
      ).toBe(true); // unchanged
    });

    it('sends POST with correct body', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

      await useSkillsStore.getState().toggleSkill('code-review', 'agent', false);

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toContain('/skills/code-review/toggle');
      expect(url).toContain('source=agent');
      expect(opts.method).toBe('POST');
      expect(JSON.parse(opts.body)).toEqual({ enabled: false });
    });

    it('preserves sourceDir and sourceTool after toggle', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

      await useSkillsStore.getState().toggleSkill('code-review', 'agent', false);

      const skill = useSkillsStore.getState().skills.find((s) => s.slug === 'code-review');
      expect(skill?.sourceDir).toBe('/home/.shadow/skills');
      expect(skill?.sourceTool).toBe('ghost');
    });
  });

  // ─── createSkill ────────────────────────────────────────────────────────

  describe('createSkill', () => {
    it('creates skill and adds to local state', async () => {
      const newSkill: Skill = {
        slug: 'new-skill',
        name: 'New Skill',
        description: 'A new skill',
        source: 'agent',
        enabled: true,
        hasScripts: false,
        content: '# New',
        path: '/skills/new-skill',
        sourceDir: '/home/.shadow/skills',
        sourceTool: 'ghost',
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(newSkill));

      const result = await useSkillsStore.getState().createSkill(
        'new-skill', 'New Skill', 'A new skill', '# New',
      );

      expect(result).toEqual(newSkill);
      expect(useSkillsStore.getState().skills).toHaveLength(1);
      expect(useSkillsStore.getState().skills[0].slug).toBe('new-skill');
      expect(useSkillsStore.getState().skills[0].sourceTool).toBe('ghost');
    });

    it('returns null and sets error on failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ error: 'Skill already exists' }),
      } as unknown as Response);

      const result = await useSkillsStore.getState().createSkill(
        'dup', 'Dup', 'Duplicate', '# Dup',
      );

      expect(result).toBeNull();
      expect(useSkillsStore.getState().error).toContain('already exists');
    });

    it('sends POST with correct body', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ slug: 'x', name: 'X', description: 'X', source: 'agent', enabled: true, hasScripts: false, content: '#', path: '/x' }));

      await useSkillsStore.getState().createSkill('x', 'X', 'X desc', '# content');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toContain('/skills');
      expect(opts.method).toBe('POST');
      expect(JSON.parse(opts.body)).toEqual({
        slug: 'x',
        name: 'X',
        description: 'X desc',
        content: '# content',
      });
    });
  });

  // ─── removeSkill ────────────────────────────────────────────────────────

  describe('removeSkill', () => {
    beforeEach(() => {
      useSkillsStore.setState({ skills: [SKILL_A, SKILL_B] });
    });

    it('removes skill from local state on success', async () => {
      // DELETE /skills/code-review
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      // GET /skills/registry (fire-and-forget refresh after remove)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().removeSkill('code-review', 'agent');

      const state = useSkillsStore.getState();
      expect(state.skills).toHaveLength(1);
      expect(state.skills[0].slug).toBe('testing');
      expect(state.removing).toBeNull();
    });

    it('sets removing flag during operation', async () => {
      let capturedRemoving: string | null = null;
      mockFetch.mockImplementationOnce(() => {
        capturedRemoving = useSkillsStore.getState().removing;
        return Promise.resolve(jsonResponse({ ok: true }));
      });
      // GET /skills/registry (fire-and-forget refresh after remove)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().removeSkill('testing', 'project');
      expect(capturedRemoving).toBe('project:testing');
    });

    it('sets error on failure and keeps skills', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ error: 'Not found' }),
      } as unknown as Response);

      await useSkillsStore.getState().removeSkill('ghost', 'agent');

      const state = useSkillsStore.getState();
      expect(state.error).toContain('Not found');
      expect(state.removing).toBeNull();
      expect(state.skills).toHaveLength(2); // unchanged
    });

    it('sends DELETE with source param', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      // GET /skills/registry (fire-and-forget refresh after remove)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().removeSkill('code-review', 'agent');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toContain('/skills/code-review');
      expect(url).toContain('source=agent');
      expect(opts.method).toBe('DELETE');
    });
  });

  // ─── installSkill ───────────────────────────────────────────────────────

  describe('installSkill', () => {
    it('installs and refetches skills', async () => {
      const installResult: InstallResult = {
        slug: 'cool-skill',
        source: 'agent',
        path: '/skills/cool-skill',
        total: 3,
        success: 3,
        skipped: 0,
      };
      // POST /skills/install
      mockFetch.mockResolvedValueOnce(jsonResponse(installResult));
      // GET /skills (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: [SKILL_A], agentDir: '', projectDir: '' }),
      );
      // GET /skills/registry (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      const result = await useSkillsStore.getState().installSkill('user/repo', 'cool-skill', 'agent');

      expect(result).toEqual(installResult);
      expect(useSkillsStore.getState().installing).toBe(false);
      expect(useSkillsStore.getState().skills).toHaveLength(1); // refetched
    });

    it('sets installing flag during operation', async () => {
      let capturedInstalling = false;
      mockFetch.mockImplementationOnce(() => {
        capturedInstalling = useSkillsStore.getState().installing;
        return Promise.resolve(jsonResponse({ slug: 'x', source: 'agent', path: '/x', total: 1, success: 1, skipped: 0 }));
      });
      // GET /skills (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: [], agentDir: '', projectDir: '' }),
      );
      // GET /skills/registry (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().installSkill('user/repo');
      expect(capturedInstalling).toBe(true);
    });

    it('returns null and sets error on failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: () => Promise.resolve({ error: 'Invalid repo' }),
      } as unknown as Response);

      const result = await useSkillsStore.getState().installSkill('bad/repo');

      expect(result).toBeNull();
      expect(useSkillsStore.getState().installing).toBe(false);
      expect(useSkillsStore.getState().error).toContain('Invalid repo');
    });

    it('sends correct body with defaults', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ slug: 'x', source: 'agent', path: '/x', total: 1, success: 1, skipped: 0 }));
      // GET /skills (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(jsonResponse({ skills: [], agentDir: '', projectDir: '' }));
      // GET /skills/registry (refetch via Promise.all)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().installSkill('user/repo');

      const [, opts] = mockFetch.mock.calls[0];
      const body = JSON.parse(opts.body);
      expect(body.repo).toBe('user/repo');
      expect(body.scope).toBe('agent'); // default
    });
  });

  // ─── fetchRemoteSkills ──────────────────────────────────────────────────

  describe('fetchRemoteSkills', () => {
    it('fetches remote skills for a repo', async () => {
      const remoteSkills: RemoteSkill[] = [
        { name: 'Skill A', description: 'Desc A', path: 'skills/a', hasScripts: false },
        { name: 'Skill B', description: 'Desc B', path: 'skills/b', hasScripts: true },
      ];
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ repo: 'user/repo', skills: remoteSkills }),
      );

      await useSkillsStore.getState().fetchRemoteSkills('user/repo');

      const state = useSkillsStore.getState();
      expect(state.remoteSkills).toHaveLength(2);
      expect(state.remoteSkills[0].name).toBe('Skill A');
      expect(state.remoteLoading).toBe(false);
    });

    it('clears previous remoteSkills before loading', async () => {
      useSkillsStore.setState({
        remoteSkills: [{ name: 'old', description: '', path: '', hasScripts: false }],
      });

      let capturedRemoteSkills: RemoteSkill[] = [];
      mockFetch.mockImplementationOnce(() => {
        capturedRemoteSkills = useSkillsStore.getState().remoteSkills;
        return Promise.resolve(jsonResponse({ repo: 'x', skills: [] }));
      });

      await useSkillsStore.getState().fetchRemoteSkills('x');
      expect(capturedRemoteSkills).toEqual([]); // cleared before fetch
    });

    it('handles error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ error: 'Repo not found' }),
      } as unknown as Response);

      await useSkillsStore.getState().fetchRemoteSkills('bad/repo');

      expect(useSkillsStore.getState().remoteLoading).toBe(false);
      expect(useSkillsStore.getState().error).toContain('Repo not found');
    });

    it('handles null skills', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ repo: 'x', skills: null }));

      await useSkillsStore.getState().fetchRemoteSkills('x');
      expect(useSkillsStore.getState().remoteSkills).toEqual([]);
    });
  });

  // ─── reloadSkills ───────────────────────────────────────────────────────

  describe('reloadSkills', () => {
    it('posts reload and updates skills', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: [SKILL_A] }),
      );

      await useSkillsStore.getState().reloadSkills();

      expect(useSkillsStore.getState().skills).toHaveLength(1);
      expect(useSkillsStore.getState().loading).toBe(false);
    });

    it('handles error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Reload failed'),
      } as unknown as Response);

      await useSkillsStore.getState().reloadSkills();

      expect(useSkillsStore.getState().loading).toBe(false);
      expect(useSkillsStore.getState().error).toContain('Reload failed');
    });

    it('sends POST to /skills/reload', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ skills: [] }));

      await useSkillsStore.getState().reloadSkills();

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toContain('/skills/reload');
      expect(opts.method).toBe('POST');
    });
  });

  // ─── clearError ─────────────────────────────────────────────────────────

  describe('clearError', () => {
    it('clears error', () => {
      useSkillsStore.setState({ error: 'Some error' });
      useSkillsStore.getState().clearError();
      expect(useSkillsStore.getState().error).toBeNull();
    });
  });

  // ─── sourceTool handling ───────────────────────────────────────────────

  describe('sourceTool handling', () => {
    it('handles all valid sourceTool values', async () => {
      const sourceTools: SkillSourceTool[] = [
        'ghost', 'claude', 'agents', 'openai', 'copilot', 'cursor', 'windsurf', 'other',
      ];

      const skills: Skill[] = sourceTools.map((tool, i) => ({
        slug: `skill-${tool}`,
        name: `Skill ${tool}`,
        description: `From ${tool}`,
        source: 'agent' as const,
        enabled: true,
        hasScripts: false,
        content: `# ${tool}`,
        path: `/skills/${tool}`,
        sourceDir: `/home/.${tool}/skills/skill-${tool}`,
        sourceTool: tool,
      }));

      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills, agentDir: '', projectDir: '' }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.skills).toHaveLength(8);
      sourceTools.forEach((tool, i) => {
        expect(state.skills[i].sourceTool).toBe(tool);
        expect(state.skills[i].sourceDir).toContain(tool);
      });
    });

    it('groups skills by source correctly regardless of sourceTool', async () => {
      const skills: Skill[] = [
        { ...SKILL_A, slug: 'wolf-skill', sourceTool: 'ghost', source: 'agent' },
        { ...SKILL_A, slug: 'claude-skill', sourceTool: 'claude', source: 'agent' },
        { ...SKILL_B, slug: 'cursor-skill', sourceTool: 'cursor', source: 'project' },
        { ...SKILL_B, slug: 'copilot-skill', sourceTool: 'copilot', source: 'project' },
      ];

      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills, agentDir: '', projectDir: '' }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      const agentSkills = state.skills.filter((s) => s.source === 'agent');
      const projectSkills = state.skills.filter((s) => s.source === 'project');

      expect(agentSkills).toHaveLength(2);
      expect(projectSkills).toHaveLength(2);

      // Agent group has wolf and claude tools
      expect(agentSkills.map((s) => s.sourceTool)).toEqual(['ghost', 'claude']);
      // Project group has cursor and copilot tools
      expect(projectSkills.map((s) => s.sourceTool)).toEqual(['cursor', 'copilot']);
    });

    it('handles mixed skills with and without sourceTool', async () => {
      const skills: Skill[] = [
        { ...SKILL_A, slug: 'with-tool', sourceTool: 'ghost', sourceDir: '/some/dir' },
        { ...SKILL_A, slug: 'without-tool', sourceTool: undefined, sourceDir: undefined },
      ];

      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills, agentDir: '', projectDir: '' }),
      );

      await useSkillsStore.getState().fetchSkills();

      const state = useSkillsStore.getState();
      expect(state.skills[0].sourceTool).toBe('ghost');
      expect(state.skills[0].sourceDir).toBe('/some/dir');
      expect(state.skills[1].sourceTool).toBeUndefined();
      expect(state.skills[1].sourceDir).toBeUndefined();
    });
  });

  // ─── fetchRegistry ──────────────────────────────────────────────────────

  describe('fetchRegistry', () => {
    const REGISTRY_SKILLS: AnnotatedRegistrySkill[] = [
      {
        id: 'code-review', name: 'Code Review', version: '2.0.0',
        description: 'Review code quality', author: 'picpay', category: 'development',
        tags: ['code', 'review'], hasScripts: false,
        downloadUrl: 'https://example.com/code-review-v2.0.0.zip',
        size: 925, updatedAt: '2026-03-10T12:00:00Z',
        installed: true, installedVersion: '1.0.0', updateAvailable: true,
      },
      {
        id: 'ui-ux-pro-max', name: 'UI/UX Pro Max', version: '1.0.0',
        description: 'Design intelligence', author: 'ghost', category: 'design',
        tags: ['ui', 'ux'], hasScripts: true,
        downloadUrl: 'https://example.com/ui-ux-pro-max-v1.0.0.zip',
        size: 171249, updatedAt: '2026-03-10T12:00:00Z',
        installed: false, updateAvailable: false,
      },
    ];

    it('busca e popula registrySkills', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(REGISTRY_SKILLS));

      await useSkillsStore.getState().fetchRegistry();

      const state = useSkillsStore.getState();
      expect(state.registrySkills).toHaveLength(2);
      expect(state.registrySkills[0].id).toBe('code-review');
      expect(state.registrySkills[0].installed).toBe(true);
      expect(state.registrySkills[0].updateAvailable).toBe(true);
      expect(state.registrySkills[1].installed).toBe(false);
      expect(state.registryLoading).toBe(false);
      expect(state.registryError).toBeNull();
    });

    it('seta registryLoading durante fetch', async () => {
      let capturedLoading = false;
      mockFetch.mockImplementationOnce(() => {
        capturedLoading = useSkillsStore.getState().registryLoading;
        return Promise.resolve(jsonResponse(REGISTRY_SKILLS));
      });

      await useSkillsStore.getState().fetchRegistry();
      expect(capturedLoading).toBe(true);
    });

    it('trata erro HTTP', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false, status: 502,
        text: () => Promise.resolve('Bad Gateway'),
      } as unknown as Response);

      await useSkillsStore.getState().fetchRegistry();

      const state = useSkillsStore.getState();
      expect(state.registryLoading).toBe(false);
      expect(state.registryError).toContain('Bad Gateway');
      expect(state.registrySkills).toEqual([]);
    });

    it('trata erro de rede', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await useSkillsStore.getState().fetchRegistry();

      expect(useSkillsStore.getState().registryLoading).toBe(false);
      expect(useSkillsStore.getState().registryError).toContain('Network error');
    });

    it('trata response null', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(null));

      await useSkillsStore.getState().fetchRegistry();

      expect(useSkillsStore.getState().registrySkills).toEqual([]);
    });

    it('envia request para /skills/registry', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().fetchRegistry();

      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain('/skills/registry');
    });
  });

  // ─── installFromRegistry ────────────────────────────────────────────────

  describe('installFromRegistry', () => {
    it('instala e atualiza skills + registry', async () => {
      // POST /skills/install-registry
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ slug: 'code-review', version: '2.0.0', name: 'Code Review' }, 201),
      );
      // GET /skills (refetch)
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ skills: [SKILL_A], agentDir: '', projectDir: '' }),
      );
      // GET /skills/registry (refetch)
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().installFromRegistry('code-review');

      const state = useSkillsStore.getState();
      expect(state.registryInstalling).toBeNull();
      expect(state.registryError).toBeNull();
      // Both fetchSkills and fetchRegistry were called
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('seta registryInstalling durante operação', async () => {
      let capturedInstalling: string | null = null;
      mockFetch.mockImplementationOnce(() => {
        capturedInstalling = useSkillsStore.getState().registryInstalling;
        return Promise.resolve(jsonResponse({ slug: 'x', version: '1.0.0', name: 'X' }, 201));
      });
      mockFetch.mockResolvedValueOnce(jsonResponse({ skills: [], agentDir: '', projectDir: '' }));
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().installFromRegistry('test-skill');
      expect(capturedInstalling).toBe('test-skill');
    });

    it('seta registryError em caso de falha', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false, status: 404,
        json: () => Promise.resolve({ error: 'Skill not found in registry' }),
      } as unknown as Response);

      await useSkillsStore.getState().installFromRegistry('nonexistent');

      const state = useSkillsStore.getState();
      expect(state.registryInstalling).toBeNull();
      expect(state.registryError).toContain('Skill not found');
    });

    it('envia POST com skillId correto', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ slug: 'x', version: '1.0.0', name: 'X' }, 201));
      mockFetch.mockResolvedValueOnce(jsonResponse({ skills: [], agentDir: '', projectDir: '' }));
      mockFetch.mockResolvedValueOnce(jsonResponse([]));

      await useSkillsStore.getState().installFromRegistry('my-skill');

      const [url, opts] = mockFetch.mock.calls[0];
      expect(url).toContain('/skills/install-registry');
      expect(opts.method).toBe('POST');
      expect(JSON.parse(opts.body)).toEqual({ skillId: 'my-skill' });
    });
  });
});
