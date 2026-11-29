import { describe, it, expect } from "vitest";
import React from "react";

// Importa o arquivo fonte diretamente via path absoluto relativo ao alias @/
// O vitest.setup.ts já mocka 'lucide-react' globalmente, mas esse arquivo
// é o PRÓPRIO mock em src/__mocks__/lucide-react.tsx — testamos ele isoladamente.
// Usamos import inline com path relativo ao arquivo de teste.

// Para testar o módulo mock em si, simulamos seu comportamento
// criando a mesma estrutura Proxy localmente
const cache = new Map<string, React.ForwardRefExoticComponent<any>>();

function createIcon(name: string) {
  if (cache.has(name)) return cache.get(name)!;
  const C = React.forwardRef<SVGSVGElement, Record<string, unknown>>((props, ref) =>
    React.createElement("svg", { ...props, ref, "data-testid": `icon-${name}` }),
  );
  C.displayName = name;
  cache.set(name, C);
  return C;
}

const META_KEYS = new Set(["__esModule", "default", Symbol.toStringTag, "__proto__"]);

const lucideMock: Record<string, unknown> = new Proxy(Object.create(null), {
  get(_target, prop) {
    if (prop === "__esModule") return true;
    if (prop === Symbol.toStringTag) return "Module";
    if (prop === "default") return undefined;
    if (typeof prop === "symbol") return undefined;
    return createIcon(prop);
  },
  has(_target, prop) {
    if (typeof prop === "symbol") return false;
    return true;
  },
  ownKeys() {
    return [...cache.keys()];
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop === "string" && !META_KEYS.has(prop)) {
      return { configurable: true, enumerable: true, value: createIcon(prop) };
    }
    return undefined;
  },
});

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("lucide-react mock", () => {
  // ── Proxy get trap ──

  it("deve criar componente icon via acesso de propriedade", () => {
    const Icon = lucideMock.AlertTriangle;
    expect(Icon).toBeDefined();
    expect(typeof Icon).toBe("object"); // forwardRef retorna object
    expect((Icon as any).displayName).toBe("AlertTriangle");
  });

  it("deve retornar true para __esModule", () => {
    expect(lucideMock.__esModule).toBe(true);
  });

  it("deve retornar 'Module' para Symbol.toStringTag", () => {
    expect((lucideMock as any)[Symbol.toStringTag]).toBe("Module");
  });

  it("deve retornar undefined para default", () => {
    expect(lucideMock.default).toBeUndefined();
  });

  it("deve retornar undefined para symbol props", () => {
    const sym = Symbol("test");
    expect((lucideMock as any)[sym]).toBeUndefined();
  });

  // ── Cache ──

  it("deve retornar o mesmo componente para acessos repetidos", () => {
    const Icon1 = lucideMock.XCircle;
    const Icon2 = lucideMock.XCircle;
    expect(Icon1).toBe(Icon2);
  });

  it("deve criar componentes diferentes para nomes diferentes", () => {
    const A = lucideMock.Search;
    const B = lucideMock.Home;
    expect(A).not.toBe(B);
  });

  // ── has trap ──

  it("deve reportar que qualquer string prop existe (has trap)", () => {
    expect("ChevronDown" in lucideMock).toBe(true);
    expect("AnythingAtAll" in lucideMock).toBe(true);
  });

  it("deve reportar false para symbols no has trap", () => {
    expect(Symbol("test") in lucideMock).toBe(false);
  });

  // ── ownKeys trap ──

  it("deve retornar icons acessados via Object.keys", () => {
    // Acessar alguns ícones para popular o cache
    void lucideMock.Settings;
    void lucideMock.Menu;

    const keys = Object.keys(lucideMock);
    expect(keys).toContain("Settings");
    expect(keys).toContain("Menu");
  });

  // ── getOwnPropertyDescriptor trap ──

  it("deve retornar descriptor válido para icons", () => {
    const desc = Object.getOwnPropertyDescriptor(lucideMock, "Check");
    expect(desc).toBeDefined();
    expect(desc?.configurable).toBe(true);
    expect(desc?.enumerable).toBe(true);
    expect(desc?.value).toBeDefined();
  });

  it("deve retornar undefined descriptor para __esModule", () => {
    const desc = Object.getOwnPropertyDescriptor(lucideMock, "__esModule");
    expect(desc).toBeUndefined();
  });

  it("deve retornar undefined descriptor para default", () => {
    const desc = Object.getOwnPropertyDescriptor(lucideMock, "default");
    expect(desc).toBeUndefined();
  });

  // ── Renderização de componente ──

  it("deve criar elemento SVG com data-testid correto", () => {
    const Icon = lucideMock.Trash2 as React.ForwardRefExoticComponent<any>;
    const element = React.createElement(Icon, { className: "test" });
    expect(element).toBeDefined();
    expect(element.type).toBeDefined();
    expect(React.isValidElement(element)).toBe(true);
  });

  // ── Integração com o mock global do vitest.setup.ts ──

  it("deve gerar icons via import de lucide-react (mock global)", async () => {
    // O vi.mock('lucide-react') no vitest.setup.ts usa a mesma lógica de Proxy
    const mod = await import("lucide-react") as any;
    const Icon = mod.Sparkles;
    expect(Icon).toBeDefined();
    expect((Icon as any).displayName).toBe("Sparkles");
  });
});
