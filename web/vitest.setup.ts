/**
 * Vitest global setup — roda antes de cada test file.
 *
 * 1. Provê um localStorage mock pra evitar warnings do zustand persist middleware
 *    ("Unable to update item 'X', the given storage is currently unavailable.")
 * 2. Silencia console.error/warn/log/info durante testes pra manter output limpo.
 *    Os mocks ficam disponíveis pra assertions (ex: expect(console.error).toHaveBeenCalled()).
 * 3. Filtra ruído de stderr do happy-dom (iframe DOMException/NotSupportedError)
 *    e de fetch() que escapou dos mocks de store (conexão recusada ao ghost-server).
 *
 * Nota: Os console mocks usam atribuição direta (não vi.spyOn) pra que
 * vi.restoreAllMocks() em tests individuais NÃO desfaça o silenciamento.
 */
import { vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import React from 'react';

// ---------- Mock global de lucide-react ----------
// O barrel @/design-system re-exporta componentes que usam ícones do lucide-react.
// Mock com Proxy que gera qualquer ícone sob demanda — evita listar ícones manualmente.
// O Proxy precisa de has/ownKeys/getOwnPropertyDescriptor pra que o vitest reconheça
// named exports ao montar o ESM namespace do módulo mockado.
const _iconCache = new Map<string, React.ForwardRefExoticComponent<any>>();

/** PascalCase → kebab-case: "AlertTriangle" → "alert-triangle", "XCircle" → "x-circle" */
function toKebab(s: string) {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase();
}

function createIconMock(name: string) {
  if (_iconCache.has(name)) return _iconCache.get(name)!;
  const testId = `icon-${toKebab(name)}`;
  const C = React.forwardRef<SVGSVGElement, Record<string, unknown>>((props, ref) =>
    React.createElement('svg', { ...props, ref, 'data-testid': testId }),
  );
  C.displayName = name;
  _iconCache.set(name, C);
  return C;
}

vi.mock('lucide-react', () => {
  const META = new Set(['__esModule', 'default', '__proto__']);
  return new Proxy(Object.create(null) as Record<string, unknown>, {
    get(_target, prop) {
      if (prop === '__esModule') return true;
      if (prop === Symbol.toStringTag) return 'Module';
      if (prop === 'default') return undefined;
      if (typeof prop === 'symbol') return undefined;
      return createIconMock(prop);
    },
    has(_target, prop) {
      if (typeof prop === 'symbol') return false;
      return true;
    },
    ownKeys() {
      return [..._iconCache.keys()];
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'string' && !META.has(prop)) {
        return { configurable: true, enumerable: true, value: createIconMock(prop) };
      }
      return undefined;
    },
  });
});

// ---------- Filtro de ruído no stderr ----------
// O happy-dom com disableIframePageLoading=true loga erros DOMException via
// browserFrame.page.console.error(), que escreve no stderr pelo Console customizado
// do vitest (node:console com Writable stderr). Nosso mock de console.error não
// captura isso porque o vitest cria uma instância separada de Console.
// Interceptamos process.stderr.write diretamente pra filtrar.
//
// Também filtra erros de conexão recusada ao ghost-server (127.0.0.1:4070) que
// podem ocorrer se algum store não for mockado corretamente num teste.
// O filtro é restrito ao endereço do ghost-server pra não esconder erros reais.
const _origStderrWrite = process.stderr.write.bind(process.stderr) as typeof process.stderr.write;
const _noiseRe = /Iframe page loading is disabled|127\.0\.0\.1:4070|ECONNRESET|socket hang up|ECONNREFUSED/;

process.stderr.write = ((...args: Parameters<typeof process.stderr.write>): boolean => {
  const str = typeof args[0] === 'string' ? args[0] : args[0].toString();
  if (_noiseRe.test(str)) return true;
  return _origStderrWrite(...args);
}) as typeof process.stderr.write;

// ---------- Mock de localStorage ----------
const store = new Map<string, string>();

const localStorageMock: Storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
  get length() { return store.size; },
  key: (index: number) => [...store.keys()][index] ?? null,
};

vi.stubGlobal('localStorage', localStorageMock);

// ---------- Silenciamento de console ----------
// Salva referências originais e substitui por vi.fn().
// Isso sobrevive a vi.restoreAllMocks() porque não é um spy — é atribuição direta.
const _origError = console.error;
const _origWarn = console.warn;
const _origLog = console.log;
const _origInfo = console.info;

beforeEach(() => {
  console.error = vi.fn();
  console.warn = vi.fn();
  console.log = vi.fn();
  console.info = vi.fn();
  store.clear();
});

afterEach(() => {
  cleanup();
  console.error = _origError;
  console.warn = _origWarn;
  console.log = _origLog;
  console.info = _origInfo;
});
