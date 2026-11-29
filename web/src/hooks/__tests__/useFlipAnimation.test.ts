/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFlipAnimation } from "../useFlipAnimation";
import { useRef } from "react";

describe("useFlipAnimation", () => {
  it("não quebra sem container", () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null);
      useFlipAnimation(ref, ["a", "b"]);
      return ref;
    });
    expect(result.current.current).toBeNull();
  });

  it("aceita keys vazias", () => {
    expect(() => {
      renderHook(() => {
        const ref = useRef<HTMLDivElement>(null);
        useFlipAnimation(ref, []);
        return ref;
      });
    }).not.toThrow();
  });

  it("aceita options customizadas", () => {
    expect(() => {
      renderHook(() => {
        const ref = useRef<HTMLDivElement>(null);
        useFlipAnimation(ref, ["a"], { duration: 300, easing: "ease-in" });
        return ref;
      });
    }).not.toThrow();
  });

  it("re-executa quando keys mudam", () => {
    const { rerender } = renderHook(
      ({ keys }) => {
        const ref = useRef<HTMLDivElement>(null);
        useFlipAnimation(ref, keys);
        return ref;
      },
      { initialProps: { keys: ["a", "b"] } },
    );
    // Should not throw on rerender with different keys
    expect(() => rerender({ keys: ["b", "a"] })).not.toThrow();
  });
});
