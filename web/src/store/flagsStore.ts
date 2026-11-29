// flagsStore — stub no-op para Shadow (Houston feature flags removido)
import { create } from 'zustand';

export type FlagsSnapshot = Record<string, boolean | { value: string; variant: string }>;

interface FlagsState {
  flags: FlagsSnapshot;
  isEnabled: (key: string) => boolean;
  subscribeToFlag: (key: string, cb: (v: boolean) => void) => () => void;
  subscribeToBoolFlag: (key: string, cb: (v: boolean) => void) => () => void;
  fetchFlags: () => Promise<void>;
  fetchOverrides: () => Promise<void>;
  startPolling: () => void;
  stopPolling: () => void;
  refreshFlags: () => Promise<void>;
  handleFlagsEvent: (_data: unknown) => void;
  error?: string | null;
  loading?: boolean;
  lastFetchAt?: number;
  stringValue: (_key: string) => string;
  numberValue: (_key: string, _fallback?: number) => number;
}

export const useFlagsStore = create<FlagsState>(() => ({
  flags: {},
  isEnabled: (key: string) => {
    // Features disabled in Shadow (personal use, no corporate infrastructure)
    const disabled = [
      'shadow_is_enable_backup',      // Google Drive backup — no SSO
      'shadow_is_enable_connectors',  // Connectors tab — corporate feature
      'shadow_is_enable_connectors_catalog', // Connectors catalog
    ];
    return !disabled.includes(key);
  },
  subscribeToFlag: (_key, _cb) => () => {},
  subscribeToBoolFlag: (_key, _cb) => () => {},
  fetchFlags: async () => {},
  fetchOverrides: async () => {},
  startPolling: () => {},
  stopPolling: () => {},
  refreshFlags: async () => {},
  handleFlagsEvent: () => {},
  stringValue: () => "",
  numberValue: (_key: unknown, _fallback?: number) => _fallback ?? 0,
}));

// Named exports for compatibility
export const { subscribeToFlag } = useFlagsStore.getState();
export const { subscribeToBoolFlag } = useFlagsStore.getState();
