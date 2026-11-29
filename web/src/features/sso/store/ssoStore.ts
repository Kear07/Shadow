// ssoStore — stub no-op para Shadow (SSO corporativo removido)
import { create } from 'zustand';

interface SSOState {
  isAuthenticated: boolean;
  enabled: boolean;
  status: string;
  autoRestore: boolean;
  user: { name: string; email: string; picture?: string; sub?: string; hd?: string; } | null;
  fetchStatus: () => Promise<void>;
  login: () => void;
  logout: () => void;
  startLogin: () => void;
  setFromSSE: (_data: unknown) => void;
  restoreSession: () => Promise<void>;
}

export const useSSOStore = create<SSOState>(() => ({
  isAuthenticated: false,
  enabled: false,
  status: 'unauthenticated',
  autoRestore: false,
  user: null,
  fetchStatus: async () => {},
  login: () => {},
  logout: () => {},
  startLogin: () => {},
  setFromSSE: () => {},
  restoreSession: async () => {},
}));
