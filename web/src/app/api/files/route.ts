import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { resolveInsideRoots } from './_lib/fs-safety';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 200;
const MAX_DEPTH = 6;
const SKIP = new Set([
  'node_modules', '.git', '.next', '.next-beta', 'dist', 'build', 'out',
  'coverage', '.cache', '.vite', '__pycache__', '.venv', 'venv', 'target',
]);

type Item = { name: string; path: string; type: 'file' | 'folder' };

async function walk(
  root: string,
  rel: string,
  query: string,
  out: Item[],
  depth: number,
): Promise<void> {
  if (out.length >= MAX_ITEMS || depth > MAX_DEPTH) return;
  let entries;
  try {
    entries = await fs.readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort(
    (a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (out.length >= MAX_ITEMS) return;
    if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    const isDir = entry.isDirectory();
    if (!query || entry.name.toLowerCase().includes(query)) {
      out.push({ name: entry.name, path: childRel, type: isDir ? 'folder' : 'file' });
    }
    if (isDir) await walk(root, childRel, query, out, depth + 1);
  }
}

export async function GET(req: NextRequest) {
  const dir = req.nextUrl.searchParams.get('dir');
  const query = (req.nextUrl.searchParams.get('query') || '').toLowerCase();
  if (!dir) {
    return NextResponse.json({ items: [], error: 'dir obrigatorio' }, { status: 400 });
  }
  const root = await resolveInsideRoots(dir);
  if (!root) {
    return NextResponse.json(
      { items: [], error: 'diretorio fora das raizes permitidas' },
      { status: 403 },
    );
  }
  const items: Item[] = [];
  await walk(root, '', query, items, 0);
  return NextResponse.json({ items });
}
