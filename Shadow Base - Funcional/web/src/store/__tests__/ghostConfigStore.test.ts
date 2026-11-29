import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { silenceConsole } from "@/__tests__/suppress-console";
import { useGhostConfigStore } from '@/store/ghostConfigStore';
import type { WolfConfig } from '@/lib/ghost-defaults';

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

function textResponse(body: string, status = 200, contentType = 'text/html'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': contentType }),
    json: () => Promise.reject(new Error('not json')),
    text: () => Promise.resolve(body),
  } as unknown as Response;
}

const SAMPLE_CONFIG: WolfConfig = {
  $schema: 'https://opencode.ai/config.json',
  provider: 'github-copilot',
  model: 'github-copilot/claude-sonnet-4.6',
  permission: {
    'bash': 'allow',
    'write': 'deny',
  },
};

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('ghostConfigStore', () => {
  beforeEach(() => {
    // Silencia logs esperados em testes de paths de erro
    silenceConsole('error');

    mockFetch.mockReset();
    // Reset store to initial state
    useGhostConfigStore.setState({
      config: null,
      permissions: {},
      loading: false,
      saving: false,
      error: null,
      loaded: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── Initial state ──────────────────────────────────────────────────────

  describe('initial state', () => {
    it('has null config', () => {
      expect(useGhostConfigStore.getState().config).toBeNull();
    });

    it('has empty permissions', () => {
      expect(useGhostConfigStore.getState().permissions).toEqual({});
    });

    it('has loading false', () => {
      expect(useGhostConfigStore.getState().loading).toBe(false);
    });

    it('has saving false', () => {
      expect(useGhostConfigStore.getState().saving).toBe(false);
    });

    it('has error null', () => {
      expect(useGhostConfigStore.getState().error).toBeNull();
    });

    it('has loaded false', () => {
      expect(useGhostConfigStore.getState().loaded).toBe(false);
    });

    it('has filePath set', () => {
      expect(useGhostConfigStore.getState().filePath).toBeTruthy();
      expect(useGhostConfigStore.getState().filePath).toContain('opencode.json');
    });
  });

  // ─── loadFromDisk ───────────────────────────────────────────────────────

  describe('loadFromDisk', () => {
    it('loads config and extracts permissions', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(SAMPLE_CONFIG));

      await useGhostConfigStore.getState().loadFromDisk();

      const state = useGhostConfigStore.getState();
      expect(state.config).toEqual(SAMPLE_CONFIG);
      expect(state.permissions).toEqual({ bash: 'allow', write: 'deny' });
      expect(state.loading).toBe(false);
      expect(state.loaded).toBe(true);
      expect(state.error).toBeNull();
    });

    it('sets loading to true while fetching', async () => {
      let capturedLoading = false;
      mockFetch.mockImplementationOnce(() => {
        capturedLoading = useGhostConfigStore.getState().loading;
        return Promise.resolve(jsonResponse(SAMPLE_CONFIG));
      });

      await useGhostConfigStore.getState().loadFromDisk();
      expect(capturedLoading).toBe(true);
    });

    it('handles config without permissions', async () => {
      const configNoPerms: WolfConfig = { provider: 'openai', model: 'gpt-4o' };
      mockFetch.mockResolvedValueOnce(jsonResponse(configNoPerms));

      await useGhostConfigStore.getState().loadFromDisk();

      const state = useGhostConfigStore.getState();
      expect(state.config).toEqual(configNoPerms);
      expect(state.permissions).toEqual({});
    });

    it('handles network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await useGhostConfigStore.getState().loadFromDisk();

      const state = useGhostConfigStore.getState();
      expect(state.loading).toBe(false);
      expect(state.error).toContain('não está acessível');
      expect(state.loaded).toBe(false);
    });

    it('handles non-ok HTTP status', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        headers: new Headers({ 'content-type': 'application/json' }),
      } as Response);

      await useGhostConfigStore.getState().loadFromDisk();

      const state = useGhostConfigStore.getState();
      expect(state.error).toContain('500');
      expect(state.loading).toBe(false);
    });

    it('handles non-JSON content-type', async () => {
      mockFetch.mockResolvedValueOnce(textResponse('<html>Not Found</html>', 200, 'text/html'));

      await useGhostConfigStore.getState().loadFromDisk();

      const state = useGhostConfigStore.getState();
      expect(state.error).toContain('content-type inesperado');
      expect(state.loading).toBe(false);
    });

    it('calls GET /config with Accept header', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(SAMPLE_CONFIG));

      await useGhostConfigStore.getState().loadFromDisk();

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/config'),
        expect.objectContaining({
          headers: { Accept: 'application/json' },
        }),
      );
    });
  });

  // ─── setPermission ──────────────────────────────────────────────────────

  describe('setPermission', () => {
    it('patches and reloads config on success', async () => {
      // First: PATCH succeeds
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      // Second: GET /config reload
      const updatedConfig: WolfConfig = {
        ...SAMPLE_CONFIG,
        permission: { bash: 'allow', write: 'deny', read: 'allow' },
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(updatedConfig));

      // Pre-set some permissions
      useGhostConfigStore.setState({ permissions: { bash: 'allow', write: 'deny' } });

      await useGhostConfigStore.getState().setPermission('read', 'allow');

      const state = useGhostConfigStore.getState();
      expect(state.permissions).toEqual({ bash: 'allow', write: 'deny', read: 'allow' });
      expect(state.saving).toBe(false);

      // Verify PATCH was called with merged permissions
      const patchCall = mockFetch.mock.calls[0];
      expect(patchCall[1].method).toBe('PATCH');
      expect(JSON.parse(patchCall[1].body)).toEqual({
        permission: { bash: 'allow', write: 'deny', read: 'allow' },
      });
    });

    it('sets error on PATCH failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: () => Promise.resolve('Bad request'),
      } as unknown as Response);

      await useGhostConfigStore.getState().setPermission('bash', 'allow');

      const state = useGhostConfigStore.getState();
      expect(state.saving).toBe(false);
      expect(state.error).toContain('Bad request');
    });

    it('sets saving to true during operation', async () => {
      let capturedSaving = false;
      mockFetch.mockImplementationOnce(() => {
        capturedSaving = useGhostConfigStore.getState().saving;
        return Promise.resolve(jsonResponse({ ok: true }));
      });
      mockFetch.mockResolvedValueOnce(jsonResponse(SAMPLE_CONFIG));

      await useGhostConfigStore.getState().setPermission('bash', 'allow');
      expect(capturedSaving).toBe(true);
    });
  });

  // ─── removePermission ───────────────────────────────────────────────────

  describe('removePermission', () => {
    it('removes key and patches', async () => {
      // PATCH success
      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      // GET reload — config without 'write' permission
      const updatedConfig: WolfConfig = {
        ...SAMPLE_CONFIG,
        permission: { bash: 'allow' },
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(updatedConfig));

      useGhostConfigStore.setState({ permissions: { bash: 'allow', write: 'deny' } });

      await useGhostConfigStore.getState().removePermission('write');

      const state = useGhostConfigStore.getState();
      expect(state.permissions).toEqual({ bash: 'allow' });

      // Verify PATCH body doesn't contain 'write'
      const patchBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(patchBody.permission).not.toHaveProperty('write');
    });

    it('handles error on patch failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Server error'),
      } as unknown as Response);

      useGhostConfigStore.setState({ permissions: { bash: 'allow' } });

      await useGhostConfigStore.getState().removePermission('bash');

      expect(useGhostConfigStore.getState().error).toContain('Server error');
      expect(useGhostConfigStore.getState().saving).toBe(false);
    });
  });

  // ─── setAllPermissions ──────────────────────────────────────────────────

  describe('setAllPermissions', () => {
    it('replaces all permissions', async () => {
      const newPerms = { '*': 'allow' };

      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ ...SAMPLE_CONFIG, permission: newPerms }),
      );

      await useGhostConfigStore.getState().setAllPermissions(newPerms);

      expect(useGhostConfigStore.getState().permissions).toEqual({ '*': 'allow' });

      // Verify PATCH body
      const patchBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(patchBody).toEqual({ permission: { '*': 'allow' } });
    });

    it('handles PATCH network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection refused'));

      await useGhostConfigStore.getState().setAllPermissions({ x: 'y' });

      const state = useGhostConfigStore.getState();
      expect(state.saving).toBe(false);
      expect(state.error).toContain('Connection refused');
    });

    it('handles non-ok PATCH response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 422,
        text: () => Promise.resolve('Validation failed'),
      } as unknown as Response);

      await useGhostConfigStore.getState().setAllPermissions({});

      expect(useGhostConfigStore.getState().error).toContain('Validation failed');
    });
  });

  // ─── Merge behavior ─────────────────────────────────────────────────────

  describe('merge behavior', () => {
    it('setPermission merges with existing permissions', async () => {
      useGhostConfigStore.setState({ permissions: { a: '1', b: '2' } });

      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ permission: { a: '1', b: '2', c: '3' } }),
      );

      await useGhostConfigStore.getState().setPermission('c', '3');

      // Verify the PATCH sent all three keys
      const patchBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(patchBody.permission).toEqual({ a: '1', b: '2', c: '3' });
    });

    it('setPermission overwrites existing key', async () => {
      useGhostConfigStore.setState({ permissions: { bash: 'deny' } });

      mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ permission: { bash: 'allow' } }),
      );

      await useGhostConfigStore.getState().setPermission('bash', 'allow');

      const patchBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(patchBody.permission.bash).toBe('allow');
    });
  });
});
