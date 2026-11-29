import { describe, it, expect } from "vitest";
import { DEFAULT_WOLF_CONFIG, DEFAULT_AGENTS_MD } from "../ghost-defaults";
import type { WolfConfig, HeartbeatConfig } from "../ghost-defaults";

describe("ghost-defaults", () => {
  describe("DEFAULT_WOLF_CONFIG", () => {
    it("should export a valid config object", () => {
      expect(DEFAULT_WOLF_CONFIG).toBeDefined();
      expect(DEFAULT_WOLF_CONFIG.$schema).toBe(
        "https://opencode.ai/config.json",
      );
      expect(DEFAULT_WOLF_CONFIG.provider).toBe("github-copilot");
      expect(DEFAULT_WOLF_CONFIG.model).toBeDefined();
    });

    it("should satisfy WolfConfig type", () => {
      const config: WolfConfig = DEFAULT_WOLF_CONFIG;
      expect(config).toBeDefined();
    });
  });

  describe("DEFAULT_AGENTS_MD", () => {
    it("should export a non-empty string", () => {
      expect(DEFAULT_AGENTS_MD).toBeDefined();
      expect(typeof DEFAULT_AGENTS_MD).toBe("string");
      expect(DEFAULT_AGENTS_MD.length).toBeGreaterThan(0);
    });

    it("should contain pt-BR language instructions", () => {
      expect(DEFAULT_AGENTS_MD).toContain("Portugues Brasileiro");
    });
  });

  describe("HeartbeatConfig type", () => {
    it("should accept a valid config shape", () => {
      const hb: HeartbeatConfig = {
        enabled: true,
        interval: "4h",
        model: "github-copilot/claude-haiku-4.5",
        ackMaxChars: 300,
        activeHours: {
          start: "08:00",
          end: "22:00",
          timezone: "America/Sao_Paulo",
        },
      };
      expect(hb.enabled).toBe(true);
      expect(hb.interval).toBe("4h");
    });
  });
});
