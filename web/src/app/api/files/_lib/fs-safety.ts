import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Raízes que a API de arquivos pode servir.
 *
 * O cliente manda o diretório de trabalho na query string, então o servidor
 * precisa de uma lista própria de raízes permitidas: sem ela, qualquer um que
 * alcance a porta do Next.js lista e lê qualquer arquivo da máquina.
 *
 * Padrão: a pasta do usuário. Para trabalhar em projetos fora dela, defina
 * SHADOW_FS_ROOTS com as raízes extras separadas por path.delimiter
 * (";" no Windows, ":" no Linux e no macOS).
 */
export function allowedRoots(): string[] {
  const raw = (process.env.SHADOW_FS_ROOTS || '').trim();
  const list = raw ? raw.split(path.delimiter) : [os.homedir()];
  return list
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(entry));
}

function isInside(target: string, root: string): boolean {
  const rel = path.relative(root, target);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false; // outra unidade no Windows
  return rel !== '..' && !rel.startsWith('..' + path.sep);
}

async function realOrSelf(target: string): Promise<string> {
  try {
    return await fs.realpath(target);
  } catch {
    return target;
  }
}

/**
 * Resolve `input` dentro de `base` e devolve o caminho real, ou null quando
 * ele sai da base. Confere o caminho pedido e o caminho real, então um symlink
 * dentro da base que aponte para fora também é recusado.
 */
export async function resolveInside(base: string, input: string): Promise<string | null> {
  if (!input || input.includes('\0')) return null;

  const baseResolved = path.resolve(base);
  const target = path.resolve(baseResolved, input);
  if (!isInside(target, baseResolved)) return null;

  const realBase = await realOrSelf(baseResolved);
  const realTarget = await realOrSelf(target);
  if (!isInside(realTarget, realBase)) return null;

  return realTarget;
}

/**
 * Resolve `input` só quando ele está dentro de uma das raízes permitidas.
 * Devolve null quando está fora, não existe ou é inválido.
 */
export async function resolveInsideRoots(input: string): Promise<string | null> {
  if (!input || input.includes('\0')) return null;

  for (const root of allowedRoots()) {
    const resolved = await resolveInside(root, input);
    if (resolved) return resolved;
  }
  return null;
}
