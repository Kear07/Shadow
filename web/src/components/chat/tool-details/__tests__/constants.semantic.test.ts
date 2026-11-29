/**
 * Token compliance tests for constants.ts — verifies that
 * SOURCE_CHIP_STYLES and VARIANT_ICON_COLORS use semantic DS tokens.
 */
import { describe, it, expect } from "vitest";
import { SOURCE_CHIP_STYLES, VARIANT_ICON_COLORS } from "../constants";

/** Regex to detect hardcoded Tailwind colors (zinc-500, blue-400, etc.) */
const HARDCODED_TAILWIND_COLOR = /\b(zinc|emerald|blue|amber|purple)-\d{3}/;

describe("SOURCE_CHIP_STYLES — tokens semânticos", () => {
  it("deve ter todas as 5 variantes definidas", () => {
    expect(Object.keys(SOURCE_CHIP_STYLES)).toEqual(["zinc", "blue", "purple", "amber", "emerald"]);
  });

  it("variante zinc deve usar tokens muted", () => {
    expect(SOURCE_CHIP_STYLES.zinc).toContain("text-muted-foreground");
    expect(SOURCE_CHIP_STYLES.zinc).toContain("border-border");
  });

  it("variante blue deve usar token info", () => {
    expect(SOURCE_CHIP_STYLES.blue).toContain("text-info");
    expect(SOURCE_CHIP_STYLES.blue).toContain("bg-info/10");
  });

  it("variante purple deve usar token purple", () => {
    expect(SOURCE_CHIP_STYLES.purple).toContain("text-purple");
    expect(SOURCE_CHIP_STYLES.purple).toContain("bg-purple/10");
  });

  it("variante amber deve usar token warning", () => {
    expect(SOURCE_CHIP_STYLES.amber).toContain("text-warning");
    expect(SOURCE_CHIP_STYLES.amber).toContain("bg-warning/10");
  });

  it("variante emerald deve usar token success", () => {
    expect(SOURCE_CHIP_STYLES.emerald).toContain("text-success");
    expect(SOURCE_CHIP_STYLES.emerald).toContain("bg-success/10");
  });

  it("NÃO deve ter cores hardcoded em nenhuma variante", () => {
    for (const [variant, classes] of Object.entries(SOURCE_CHIP_STYLES)) {
      expect(classes, `variante ${variant} tem cor hardcoded`).not.toMatch(HARDCODED_TAILWIND_COLOR);
    }
  });
});

describe("VARIANT_ICON_COLORS — tokens semânticos", () => {
  it("deve ter todas as 5 variantes definidas", () => {
    expect(Object.keys(VARIANT_ICON_COLORS)).toEqual(["zinc", "blue", "purple", "amber", "emerald"]);
  });

  it("variante zinc deve usar text-muted-foreground", () => {
    expect(VARIANT_ICON_COLORS.zinc).toBe("text-muted-foreground");
  });

  it("variante blue deve usar text-info", () => {
    expect(VARIANT_ICON_COLORS.blue).toBe("text-info");
  });

  it("variante purple deve usar text-purple", () => {
    expect(VARIANT_ICON_COLORS.purple).toBe("text-purple");
  });

  it("variante amber deve usar text-warning", () => {
    expect(VARIANT_ICON_COLORS.amber).toBe("text-warning");
  });

  it("variante emerald deve usar text-success", () => {
    expect(VARIANT_ICON_COLORS.emerald).toBe("text-success");
  });

  it("NÃO deve ter cores hardcoded em nenhuma variante", () => {
    for (const [variant, classes] of Object.entries(VARIANT_ICON_COLORS)) {
      expect(classes, `variante ${variant} tem cor hardcoded`).not.toMatch(HARDCODED_TAILWIND_COLOR);
    }
  });
});
