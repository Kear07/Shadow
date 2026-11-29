/**
 * Reactive flag hooks for Shadow.
 * All flags are enabled by default — these are no-op stubs.
 */

/** Returns true if the flag is enabled. Always true in Shadow. */
export function useFlag(_key: string): boolean {
  return true;
}

/** Returns the string value of a flag. Always empty in Shadow. */
export function useFlagValue(_key: string): string {
  return '';
}

/** Returns the numeric value of a flag. Always 0 in Shadow. */
export function useFlagNumber(_key: string, fallback = 0): number {
  return fallback;
}
