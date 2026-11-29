import type { NextConfig } from 'next';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const pkgVersion = (() => {
  try {
    const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));
    return pkg.version || 'dev';
  } catch { return 'dev'; }
})();

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  env: {
    NEXT_PUBLIC_APP_VERSION: pkgVersion,
  },
  images: { unoptimized: true },
  devIndicators: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
};

export default nextConfig;
