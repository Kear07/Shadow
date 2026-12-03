import type { NextConfig } from 'next';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// `next.config.ts` roda como ESM: `__dirname` nao existe aqui.
const configDir = path.dirname(fileURLToPath(import.meta.url));

function readAppVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(configDir, 'package.json'), 'utf-8')) as {
      version?: string;
    };
    return pkg.version || 'dev';
  } catch (err) {
    // Nao engole o erro em silencio: avisa e segue com a versao de fallback.
    console.warn('[next.config] nao consegui ler a versao do package.json:', err);
    return 'dev';
  }
}

/**
 * Destino do proxy /ghost/*.
 *
 * Uma URL relativa aqui viraria loop (o Next chamando a si mesmo), entao ela
 * cai no padrao. GHOST_SERVER_URL existe para o caso de o ghost-server rodar
 * em outra porta ou em outra maquina.
 */
function ghostTarget(): string {
  const raw = (process.env.GHOST_SERVER_URL || process.env.NEXT_PUBLIC_GHOST_URL || '').trim();
  if (!raw || raw.startsWith('/')) return 'http://127.0.0.1:4080';
  return raw.replace(/\/+$/, '');
}

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  env: {
    NEXT_PUBLIC_APP_VERSION: readAppVersion(),
  },
  images: {
    unoptimized: true,
  },
  devIndicators: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  async rewrites() {
    return [
      {
        source: '/ghost/:path*',
        destination: `${ghostTarget()}/:path*`,
      },
    ];
  },
};

export default nextConfig;
