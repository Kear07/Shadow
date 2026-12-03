import { afterEach, describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { allowedRoots } from '../fs-safety';

const original = process.env.SHADOW_FS_ROOTS;

afterEach(() => {
  if (original === undefined) delete process.env.SHADOW_FS_ROOTS;
  else process.env.SHADOW_FS_ROOTS = original;
});

describe('allowedRoots', () => {
  it('sem SHADOW_FS_ROOTS, permite só a pasta de trabalho do Shadow', () => {
    delete process.env.SHADOW_FS_ROOTS;
    expect(allowedRoots()).toEqual([path.join(os.homedir(), 'Shadow')]);
  });

  it('com SHADOW_FS_ROOTS, usa exatamente a lista informada', () => {
    const a = path.join(os.tmpdir(), 'projeto-a');
    const b = path.join(os.tmpdir(), 'projeto-b');
    process.env.SHADOW_FS_ROOTS = [a, b].join(path.delimiter);
    expect(allowedRoots()).toEqual([path.resolve(a), path.resolve(b)]);
  });

  it('descarta a pasta do usuário e a raiz do disco mesmo listadas', () => {
    const home = os.homedir();
    process.env.SHADOW_FS_ROOTS = [home, path.parse(home).root].join(path.delimiter);
    expect(allowedRoots()).toEqual([]);
  });

  it('descarta pastas de sistema', () => {
    const system =
      process.platform === 'win32' ? process.env.SystemRoot || 'C:\\Windows' : '/etc';
    process.env.SHADOW_FS_ROOTS = system;
    expect(allowedRoots()).toEqual([]);
  });
});
