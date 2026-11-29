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

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  env: {
    NEXT_PUBLIC_APP_VERSION: readAppVersion(),
  },
  images: { unoptimized: true },
  devIndicators: false,
  allowedDevOrigins: [
    '127.0.0.1', 'localhost'],
};

export default nextConfig;
