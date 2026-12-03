import { describe, expect, it } from 'vitest';
import { mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveInside, resolveInsideRoots } from '../fs-safety';

async function makeDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(tmpdir(), prefix));
}

describe('resolveInside', () => {
  it('aceita arquivo dentro da raiz', async () => {
    const root = await makeDir('shadow-fs-');
    await writeFile(path.join(root, 'a.txt'), 'ok');

    const resolved = await resolveInside(root, 'a.txt');

    expect(resolved).toBe(await realpath(path.join(root, 'a.txt')));
  });

  it('recusa caminho que sai da raiz', async () => {
    const root = await makeDir('shadow-fs-');

    expect(await resolveInside(root, '../fora.txt')).toBeNull();
    expect(await resolveInside(root, '/etc/passwd')).toBeNull();
  });

  it.skipIf(process.platform === 'win32')('recusa symlink que aponta para fora', async () => {
    const root = await makeDir('shadow-fs-');
    const outside = await makeDir('shadow-out-');
    await writeFile(path.join(outside, 'segredo.txt'), 'x');
    await symlink(path.join(outside, 'segredo.txt'), path.join(root, 'link.txt'));

    expect(await resolveInside(root, 'link.txt')).toBeNull();
  });
});

describe('resolveInsideRoots', () => {
  it('recusa diretorio fora das raizes permitidas', async () => {
    expect(await resolveInsideRoots('/etc')).toBeNull();
  });
});
