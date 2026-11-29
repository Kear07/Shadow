/**
 * Format bytes to human-readable string.
 *
 * @example
 * formatBytes(500)        → "500 B"
 * formatBytes(1536)       → "1.5 KB"
 * formatBytes(5242880)    → "5.0 MB"
 * formatBytes(-1)         → "?"
 */
export function formatBytes(bytes: number): string {
  if (bytes < 0) return "?"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
