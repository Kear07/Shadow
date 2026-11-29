import { describe, it, expect } from 'vitest';
import { compareVersions } from '@shadow/shared';

/**
 * Testes para a lógica do ReleasesPanel e types de Release Management.
 * Testa:
 * - Tipos compartilhados (ReleaseVersion, ReleasesData)
 * - Helpers de formatação
 * - Filtragem de versões (all/stable/alpha)
 * - Ordenação por versão (compareVersions — importada de @shadow/shared)
 */

// ─── Helper: formatDate (replicada do ReleasesPanel) ─────────────────

function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

// ─── Types ──────────────────────────────────────────────────────────

import type { ReleaseVersion, ReleasesData } from '@shadow/shared';

// ─── Mock data ──────────────────────────────────────────────────────

const mockReleases: ReleaseVersion[] = [
  {
    version: '0.0.45',
    date: '2026-03-09',
    isAlpha: false,
    files: {
      'mac-arm64': { dmg: 'arm64/0.0.45/HubAI-Nitro-0.0.45-arm64.dmg', zip: 'arm64/0.0.45/HubAI-Nitro-0.0.45-arm64.zip' },
      'mac-x64': { dmg: 'x64/0.0.45/HubAI-Nitro-0.0.45-x64.dmg', zip: 'x64/0.0.45/HubAI-Nitro-0.0.45-x64.zip' },
      'win-x64': { exe: 'win/x64/0.0.45/HubAI-Nitro-0.0.45-win-x64-setup.exe' },
      'win-arm64': { exe: null },
    },
  },
  {
    version: '0.0.46-alpha.2',
    date: '2026-03-10',
    isAlpha: true,
    files: {
      'mac-arm64': { dmg: 'arm64/0.0.46-alpha.2/HubAI-Nitro-0.0.46-alpha.2-arm64.dmg', zip: null },
      'mac-x64': { dmg: null, zip: null },
      'win-x64': { exe: null },
      'win-arm64': { exe: null },
    },
  },
  {
    version: '0.0.46-alpha.1',
    date: '2026-03-10',
    isAlpha: true,
    files: {
      'mac-arm64': { dmg: 'arm64/0.0.46-alpha.1/HubAI-Nitro-0.0.46-alpha.1-arm64.dmg', zip: null },
      'mac-x64': { dmg: null, zip: null },
      'win-x64': { exe: null },
      'win-arm64': { exe: null },
    },
  },
  {
    version: '0.0.44',
    date: '2026-03-09',
    isAlpha: false,
    files: {
      'mac-arm64': { dmg: 'arm64/0.0.44/HubAI-Nitro-0.0.44-arm64.dmg', zip: null },
      'mac-x64': { dmg: null, zip: null },
      'win-x64': { exe: null },
      'win-arm64': { exe: null },
    },
  },
];

// ─── Tests ──────────────────────────────────────────────────────────

describe('compareVersions — ordenação de releases', () => {
  it('versão maior vem primeiro', () => {
    expect(compareVersions('0.0.45', '0.0.44')).toBeGreaterThan(0);
    expect(compareVersions('0.1.0', '0.0.99')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
  });

  it('stable > pre-release da mesma versão', () => {
    expect(compareVersions('0.0.46', '0.0.46-alpha.3')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0-alpha.1')).toBeGreaterThan(0);
  });

  it('pre-release mais alto > pre-release mais baixo', () => {
    expect(compareVersions('0.0.46-alpha.2', '0.0.46-alpha.1')).toBeGreaterThan(0);
    expect(compareVersions('0.0.46-alpha.10', '0.0.46-alpha.2')).toBeGreaterThan(0);
  });

  it('versões iguais retornam 0', () => {
    expect(compareVersions('0.0.45', '0.0.45')).toBe(0);
    expect(compareVersions('0.0.46-alpha.1', '0.0.46-alpha.1')).toBe(0);
  });

  it('ordena lista completa corretamente (mais recente primeiro)', () => {
    const versions = ['0.0.44', '0.0.46-alpha.2', '0.0.45', '0.0.46-alpha.1'];
    const sorted = [...versions];
    sorted.sort((a, b) => -compareVersions(a, b));
    expect(sorted).toEqual(['0.0.46-alpha.2', '0.0.46-alpha.1', '0.0.45', '0.0.44']);
  });

  it('stable 0.0.46 vem antes de alpha 0.0.46', () => {
    const versions = ['0.0.46-alpha.1', '0.0.46'];
    const sorted = [...versions];
    sorted.sort((a, b) => -compareVersions(a, b));
    expect(sorted).toEqual(['0.0.46', '0.0.46-alpha.1']);
  });
});

describe('formatDate — formatação pt-BR', () => {
  it('formata data YYYY-MM-DD corretamente', () => {
    const result = formatDate('2026-03-09');
    // Formato esperado: "9 de mar. de 2026" (variações do Intl)
    expect(result).toContain('2026');
    expect(result).toMatch(/mar/i);
  });

  it('não lança erro ao formatar data inválida', () => {
    expect(() => formatDate('invalid')).not.toThrow();
  });
});

describe('filtragem de releases', () => {
  it('filtro "all" retorna todas', () => {
    expect(mockReleases.length).toBe(4);
  });

  it('filtro "stable" retorna apenas versões sem -alpha', () => {
    const stable = mockReleases.filter((r) => !r.isAlpha && !r.version.includes('-alpha'));
    expect(stable.length).toBe(2);
    expect(stable.map((r) => r.version)).toEqual(['0.0.45', '0.0.44']);
  });

  it('filtro "alpha" retorna apenas versões com -alpha', () => {
    const alpha = mockReleases.filter((r) => r.isAlpha || r.version.includes('-alpha'));
    expect(alpha.length).toBe(2);
    expect(alpha.map((r) => r.version)).toEqual(['0.0.46-alpha.2', '0.0.46-alpha.1']);
  });
});

describe('detecção de versão instalada', () => {
  it('identifica versão como alpha se contém -alpha', () => {
    expect('0.0.46-alpha.1'.includes('-alpha')).toBe(true);
    expect('0.0.45'.includes('-alpha')).toBe(false);
  });

  it('identifica versão como current', () => {
    const currentVersion = '0.0.45';
    const current = mockReleases.find((r) => r.version === currentVersion);
    expect(current).toBeDefined();
    expect(current!.version).toBe('0.0.45');
  });
});

describe('download URL construction', () => {
  const S3_BASE = 'https://ci-mobile-ios.s3.amazonaws.com/shadow-app';

  function getDownloadUrl(relativePath: string | null | undefined, isAlpha: boolean): string | null {
    if (!relativePath) return null;
    const prefix = isAlpha ? `${S3_BASE}/alpha` : S3_BASE;
    return `${prefix}/${relativePath}`;
  }

  it('constrói URL stable corretamente', () => {
    const url = getDownloadUrl('arm64/0.0.45/HubAI-Nitro-0.0.45-arm64.dmg', false);
    expect(url).toBe(`${S3_BASE}/arm64/0.0.45/HubAI-Nitro-0.0.45-arm64.dmg`);
  });

  it('constrói URL alpha corretamente', () => {
    const url = getDownloadUrl('arm64/0.0.46-alpha.1/HubAI-Nitro-0.0.46-alpha.1-arm64.dmg', true);
    expect(url).toBe(`${S3_BASE}/alpha/arm64/0.0.46-alpha.1/HubAI-Nitro-0.0.46-alpha.1-arm64.dmg`);
  });

  it('retorna null para path null/undefined', () => {
    expect(getDownloadUrl(null, false)).toBeNull();
    expect(getDownloadUrl(undefined, false)).toBeNull();
  });
});

describe('ReleasesData type validation', () => {
  it('aceita formato correto de versions.json', () => {
    const data: ReleasesData = {
      latest: '0.0.45',
      updated: '2026-03-09T22:44:59Z',
      versions: mockReleases,
    };

    expect(data.latest).toBe('0.0.45');
    expect(data.versions).toHaveLength(4);
    expect(data.versions[0].files['mac-arm64'].dmg).toBeTruthy();
  });

  it('ReleaseVersion tem campo isAlpha derivado', () => {
    const alpha: ReleaseVersion = mockReleases[1];
    expect(alpha.isAlpha).toBe(true);
    expect(alpha.version.includes('-alpha')).toBe(true);

    const stable: ReleaseVersion = mockReleases[0];
    expect(stable.isAlpha).toBe(false);
    expect(stable.version.includes('-alpha')).toBe(false);
  });
});
