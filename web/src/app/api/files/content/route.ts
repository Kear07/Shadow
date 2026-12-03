import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import { resolveInside, resolveInsideRoots } from '../_lib/fs-safety';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 512 * 1024;

export async function GET(req: NextRequest) {
  const dir = req.nextUrl.searchParams.get('dir');
  const rel = req.nextUrl.searchParams.get('path');
  if (!dir || !rel) {
    return NextResponse.json({ error: 'dir e path obrigatorios' }, { status: 400 });
  }

  const root = await resolveInsideRoots(dir);
  if (!root) {
    return NextResponse.json({ error: 'diretorio fora das raizes permitidas' }, { status: 403 });
  }

  const target = await resolveInside(root, rel);
  if (!target) {
    return NextResponse.json({ error: 'caminho fora do diretorio de trabalho' }, { status: 400 });
  }

  try {
    const stat = await fs.stat(target);
    if (!stat.isFile()) {
      return NextResponse.json({ error: 'nao e um arquivo' }, { status: 400 });
    }
    if (stat.size > MAX_BYTES) {
      return NextResponse.json({ error: 'arquivo grande demais' }, { status: 413 });
    }
    return NextResponse.json({ content: await fs.readFile(target, 'utf-8') });
  } catch {
    return NextResponse.json({ error: 'nao consegui ler o arquivo' }, { status: 404 });
  }
}
