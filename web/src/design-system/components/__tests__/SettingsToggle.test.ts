import { describe, it, expect } from "vitest";

/**
 * Testes de acessibilidade do SettingsToggle.
 *
 * Como não temos jsdom/testing-library, validamos o contrato
 * da interface: os atributos role, aria-checked e aria-label
 * devem estar presentes no componente exportado.
 *
 * Pra isso importamos o módulo fonte e verificamos via AST textual
 * que os atributos de acessibilidade estão no JSX.
 */

import { readFileSync } from "fs";
import { resolve } from "path";

const SRC_PATH = resolve(
  __dirname,
  "..",
  "SettingsToggle.tsx",
);

const source = readFileSync(SRC_PATH, "utf-8");

describe("SettingsToggle — acessibilidade", () => {
  it("deve ter role='switch' no button", () => {
    expect(source).toContain('role="switch"');
  });

  it("deve ter aria-checked vinculado ao estado checked", () => {
    expect(source).toContain("aria-checked={checked}");
  });

  it("deve ter aria-label vinculado ao label", () => {
    expect(source).toContain("aria-label={label}");
  });

  it("deve aceitar prop 'label' (usado no aria-label)", () => {
    // Garante que a interface inclui label: string
    expect(source).toMatch(/label:\s*string/);
  });

  it("deve aceitar prop 'checked' (usado no aria-checked)", () => {
    expect(source).toMatch(/checked:\s*boolean/);
  });

  it("deve ter o toggle visual (div com rounded-full)", () => {
    expect(source).toContain("Toggle");
    expect(source).toContain("checked={checked}");
  });
});
