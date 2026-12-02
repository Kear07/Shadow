/**
 * Test helper for mocking Houston feature flags in Vitest.
 *
 * Provides a factory that creates a complete mock compatible with vi.mock("@/store/flagsStore").
 * Eliminates boilerplate — no more reimplementing isEnabled/stringValue/subscribe in every test file.
 *
 * Usage:
 *
 *   import { createFlagsMock } from "@/lib/flags/__tests__/flags-mock";
 *
 *   const { mock, setFlag, enableFlag, disableFlag, setFlags, notifySubscribers } =
 *     createFlagsMock({ [FLAGS.HEARTBEAT.key]: "true" });
 *
 *   vi.mock("@/store/flagsStore", () => mock);
 *
 *   // In tests:
 *   enableFlag(FLAGS.HEARTBEAT.key);           // flip a flag
 *   setFlag(FLAGS.BANNED_PLUGINS.key, '["a"]');  // set JSON value
 *   notifySubscribers();                 // trigger store-to-store subscriptions
 */

import { vi } from "vitest";
import { resolveDefault, type FlagKey } from "../keys.generated";

interface FlagValueMock {
  value: string;
  variant: "REMOTE" | "FALLBACK" | "MOCK" | "OVERRIDE";
}

type Subscriber = (state: { flags: Record<string, FlagValueMock> }) => void;

export interface FlagsMock {
  /** The object to pass to vi.mock("@/store/flagsStore", () => mock) */
  mock: {
     
    useFlagsStore: any;
    subscribeToFlag: (key: string, onChange: (value: string, prev: string) => void) => () => void;
    subscribeToBoolFlag: (key: string, onChange: (enabled: boolean) => void) => () => void;
  };

  /** Set a flag to an arbitrary string value */
  setFlag: (key: string, value: string) => void;

  /** Enable a boolean flag (value="true") */
  enableFlag: (key: string) => void;

  /** Disable a boolean flag (value="false") */
  disableFlag: (key: string) => void;

  /** Set multiple flags at once (replaces all) */
  setFlags: (flags: Record<string, string>) => void;

  /** Fire all registered subscribers (simulates SSE flags.updated) */
  notifySubscribers: () => void;

  /** Direct access to the internal flags record */
  flags: Record<string, FlagValueMock>;

  /** Direct access to the subscribers list */
  subscribers: Subscriber[];
}

function createStoreProxy(
  flags: Record<string, FlagValueMock>,
  subscribers: Subscriber[],
   
): any {
  const isEnabled = (key: string): boolean => {
    const fv = flags[key];
    if (!fv || (fv.variant === "FALLBACK" && fv.value === "")) {
      return resolveDefault(key as FlagKey) === "true";
    }
    return fv.value === "true";
  };

  const stringValue = (key: string, fallback?: string): string => {
    const fv = flags[key];
    if (!fv || (fv.variant === "FALLBACK" && fv.value === "")) {
      return fallback ?? resolveDefault(key as FlagKey);
    }
    return fv.value;
  };

  const numberValue = (key: string, fallback?: number): number => {
    const fv = flags[key];
    if (!fv || (fv.variant === "FALLBACK" && fv.value === "")) {
      return fallback ?? 0;
    }
    const n = Number(fv.value);
    return Number.isNaN(n) ? (fallback ?? 0) : n;
  };

  const getState = () => ({
    flags,
    isEnabled,
    stringValue,
    numberValue,
    handleFlagsEvent: vi.fn(),
    fetchFlags: vi.fn().mockResolvedValue(undefined),
    refreshFlags: vi.fn().mockResolvedValue(undefined),
    startPolling: vi.fn(),
    stopPolling: vi.fn(),
    fetchOverrides: vi.fn().mockResolvedValue(undefined),
    setOverride: vi.fn().mockResolvedValue(undefined),
    removeOverride: vi.fn().mockResolvedValue(undefined),
    clearOverrides: vi.fn().mockResolvedValue(undefined),
    isOverrideEnabled: vi.fn().mockReturnValue(false),
    overrides: {},
    overrideActive: false,
    updatedAt: null,
    loading: false,
    error: null,
    lastFetchAt: 0,
    _visibilityHandler: null,
    _visibilityListening: false,
  });

  // Zustand store-as-hook pattern: store(selector) returns selector(state)
  const store = Object.assign(
    (selector: (s: ReturnType<typeof getState>) => unknown) =>
      selector(getState()),
    {
      getState,
      setState: vi.fn(),
      subscribe: vi.fn((fn: Subscriber) => {
        subscribers.push(fn);
        return () => {
          const idx = subscribers.indexOf(fn);
          if (idx >= 0) subscribers.splice(idx, 1);
        };
      }),
      destroy: vi.fn(),
    },
  );

  return store;
}

/**
 * Creates a complete flags mock for use with vi.mock("@/store/flagsStore").
 *
 * @param initial - Initial flag values as { "shadow_xxx": "true" }
 */
export function createFlagsMock(
  initial: Record<string, string> = {},
): FlagsMock {
  const flags: Record<string, FlagValueMock> = {};
  for (const [key, value] of Object.entries(initial)) {
    flags[key] = { value, variant: "MOCK" };
  }

  const subscribers: Subscriber[] = [];
  const store = createStoreProxy(flags, subscribers);

  // subscribeToFlag — selector-based subscribe (same as production)
  const subscribeToFlag = vi.fn(
    (key: string, onChange: (value: string, prev: string) => void) => {
      let prev = flags[key]?.value ?? "";
      const fn: Subscriber = (state) => {
        const current = state.flags[key]?.value ?? "";
        if (current !== prev) {
          const oldPrev = prev;
          prev = current;
          onChange(current, oldPrev);
        }
      };
      subscribers.push(fn);
      return () => {
        const idx = subscribers.indexOf(fn);
        if (idx >= 0) subscribers.splice(idx, 1);
      };
    },
  );

  // subscribeToBoolFlag
  const subscribeToBoolFlag = vi.fn(
    (key: string, onChange: (enabled: boolean) => void) => {
      const fv = flags[key];
      let prev =
        fv && !(fv.variant === "FALLBACK" && fv.value === "")
          ? fv.value === "true"
          : resolveDefault(key as FlagKey) === "true";
      const fn: Subscriber = () => {
        const currentFv = flags[key];
        const current =
          currentFv && !(currentFv.variant === "FALLBACK" && currentFv.value === "")
            ? currentFv.value === "true"
            : resolveDefault(key as FlagKey) === "true";
        if (current !== prev) {
          prev = current;
          onChange(current);
        }
      };
      subscribers.push(fn);
      return () => {
        const idx = subscribers.indexOf(fn);
        if (idx >= 0) subscribers.splice(idx, 1);
      };
    },
  );

  const setFlag = (key: string, value: string) => {
    flags[key] = { value, variant: "MOCK" };
  };

  const enableFlag = (key: string) => setFlag(key, "true");
  const disableFlag = (key: string) => setFlag(key, "false");

  const setFlags = (newFlags: Record<string, string>) => {
    // Clear existing
    for (const key of Object.keys(flags)) delete flags[key];
    // Set new
    for (const [key, value] of Object.entries(newFlags)) {
      flags[key] = { value, variant: "MOCK" };
    }
  };

  const notifySubscribers = () => {
    for (const fn of [...subscribers]) {
      fn({ flags });
    }
  };

  return {
    mock: { useFlagsStore: store, subscribeToFlag, subscribeToBoolFlag },
    setFlag,
    enableFlag,
    disableFlag,
    setFlags,
    notifySubscribers,
    flags,
    subscribers,
  };
}
