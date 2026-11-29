/**
 * Auto-mock for lucide-react — generates SVG stubs on demand via Proxy.
 *
 * Every named import returns a forwardRef SVG stub with data-testid="icon-{Name}".
 * Resolved via alias in vitest.config.ts (not vi.mock).
 *
 * The Proxy implements `has` and `ownKeys` traps so vitest's ESM module
 * resolution correctly detects that any named export "exists".
 */
import React from 'react';

const cache = new Map<string, React.ForwardRefExoticComponent<any>>();

function createIcon(name: string) {
  if (cache.has(name)) return cache.get(name)!;
  const C = React.forwardRef<SVGSVGElement, Record<string, unknown>>((props, ref) =>
    React.createElement('svg', { ...props, ref, 'data-testid': `icon-${name}` }),
  );
  C.displayName = name;
  cache.set(name, C);
  return C;
}

const META_KEYS = new Set(['__esModule', 'default', Symbol.toStringTag, '__proto__']);

/** Proxy that auto-generates any icon on property access */
const lucideMock: Record<string, unknown> = new Proxy(Object.create(null), {
  get(_target, prop) {
    if (prop === '__esModule') return true;
    if (prop === Symbol.toStringTag) return 'Module';
    if (prop === 'default') return undefined;
    if (typeof prop === 'symbol') return undefined;
    return createIcon(prop);
  },
  has(_target, prop) {
    // Tell vitest "yes, this named export exists"
    if (typeof prop === 'symbol') return false;
    return true;
  },
  ownKeys() {
    // Return cached icons so spread/Object.keys works on already-accessed icons
    return [...cache.keys()];
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop === 'string' && !META_KEYS.has(prop)) {
      return { configurable: true, enumerable: true, value: createIcon(prop) };
    }
    return undefined;
  },
});

export default lucideMock;
// Re-export everything so `import { X } from 'lucide-react'` works
// The wildcard re-export from a Proxy doesn't work in ESM, so we use
// the default export + alias resolution trick
