import { describe, it, expect } from "vitest";
import {
  computeProgress,
  ringOffset,
  readDismissed,
  persistDismissed,
  shouldRender,
} from "../BootstrapWizard";

const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

describe("BootstrapWizard — helpers puros", () => {
  describe("computeProgress", () => {
    it("retorna 0 quando total <= 0", () => {
      expect(computeProgress(3, 0)).toBe(0);
      expect(computeProgress(3, -1)).toBe(0);
    });

    it("retorna proporção correta", () => {
      expect(computeProgress(1, 4)).toBe(0.25);
      expect(computeProgress(2, 4)).toBe(0.5);
      expect(computeProgress(4, 4)).toBe(1);
    });

    it("limita a 1 quando done > total", () => {
      expect(computeProgress(5, 4)).toBe(1);
    });
  });

  describe("ringOffset", () => {
    it("retorna CIRCUMFERENCE quando progress 0 (anel vazio)", () => {
      expect(ringOffset(0)).toBeCloseTo(RING_CIRCUMFERENCE);
    });

    it("retorna 0 quando progress 1 (anel cheio)", () => {
      expect(ringOffset(1)).toBeCloseTo(0);
    });

    it("retorna metade quando progress 0.5", () => {
      expect(ringOffset(0.5)).toBeCloseTo(RING_CIRCUMFERENCE / 2);
    });
  });

  describe("readDismissed", () => {
    it("retorna false quando localStorage vazio", () => {
      localStorage.removeItem("bootstrap-wizard-dismissed");
      expect(readDismissed()).toBe(false);
    });

    it("retorna true quando localStorage tem '1'", () => {
      localStorage.setItem("bootstrap-wizard-dismissed", "1");
      expect(readDismissed()).toBe(true);
      localStorage.removeItem("bootstrap-wizard-dismissed");
    });

    it("retorna false quando localStorage tem valor diferente", () => {
      localStorage.setItem("bootstrap-wizard-dismissed", "0");
      expect(readDismissed()).toBe(false);
      localStorage.removeItem("bootstrap-wizard-dismissed");
    });
  });

  describe("persistDismissed", () => {
    it("seta '1' no localStorage", () => {
      localStorage.removeItem("bootstrap-wizard-dismissed");
      persistDismissed();
      expect(localStorage.getItem("bootstrap-wizard-dismissed")).toBe("1");
      localStorage.removeItem("bootstrap-wizard-dismissed");
    });
  });

  describe("shouldRender", () => {
    it("retorna false quando loading", () => {
      expect(shouldRender(true, false, false)).toBe(false);
    });

    it("retorna false quando allMet", () => {
      expect(shouldRender(false, true, false)).toBe(false);
    });

    it("retorna false quando dismissed", () => {
      expect(shouldRender(false, false, true)).toBe(false);
    });

    it("retorna true quando nenhuma condição de hide", () => {
      expect(shouldRender(false, false, false)).toBe(true);
    });

    it("retorna false quando múltiplas condições de hide", () => {
      expect(shouldRender(true, true, true)).toBe(false);
    });
  });
});
