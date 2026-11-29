'use client'

/**
 * Returns the app version from package.json (injected at build time via next.config.ts).
 */
export function useAppVersion(): string {
  return process.env.NEXT_PUBLIC_APP_VERSION || 'dev'
}
