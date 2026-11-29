import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { CollapseProvider, useCollapse, useCollapseContext } from "../CollapseContext";

afterEach(() => {
  cleanup();
});

// ─── useCollapse ────────────────────────────────────────────────────

describe("useCollapse", () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <CollapseProvider sessionId="test">{children}</CollapseProvider>
  );

  it("deve iniciar com defaultValue=false quando key não tem valor armazenado", () => {
    const { result } = renderHook(() => useCollapse("msg1:tools"), { wrapper });
    const [expanded] = result.current;
    expect(expanded).toBe(false);
  });

  it("deve iniciar com defaultValue customizado", () => {
    const { result } = renderHook(() => useCollapse("msg-open:tools", true), { wrapper });
    const [expanded] = result.current;
    expect(expanded).toBe(true);
  });

  it("toggle deve alternar o estado", () => {
    const { result } = renderHook(() => useCollapse("msg2:tools"), { wrapper });
    expect(result.current[0]).toBe(false);

    act(() => {
      result.current[1](); // toggle
    });
    expect(result.current[0]).toBe(true);

    act(() => {
      result.current[1](); // toggle back
    });
    expect(result.current[0]).toBe(false);
  });

  it("setExpanded deve definir valor específico", () => {
    const { result } = renderHook(() => useCollapse("msg3:tools"), { wrapper });

    act(() => {
      result.current[2](true); // setExpanded
    });
    expect(result.current[0]).toBe(true);

    act(() => {
      result.current[2](false);
    });
    expect(result.current[0]).toBe(false);
  });

  it("deve persistir estado via context map (toggle persiste para próximo hook)", () => {
    // Both hooks share the same provider instance
    let toggleFirst: () => void;

    function TestComponent() {
      const [val, toggle] = useCollapse("persist-key:tools");
      toggleFirst = toggle;
      return <div data-testid="val">{String(val)}</div>;
    }

    function SecondReader() {
      const [val] = useCollapse("persist-key:tools");
      return <div data-testid="val2">{String(val)}</div>;
    }

    const { rerender } = render(
      <CollapseProvider sessionId="test">
        <TestComponent />
      </CollapseProvider>,
    );

    // Toggle first hook to true
    act(() => { toggleFirst!(); });

    // Now mount second component reading same key — should find persisted value in map
    rerender(
      <CollapseProvider sessionId="test">
        <TestComponent />
        <SecondReader />
      </CollapseProvider>,
    );

    const val2 = screen.getByTestId("val2");
    expect(val2.textContent).toBe("true");
  });

  it("deve funcionar sem provider (fallback para state local)", () => {
    // No wrapper — useContext returns null
    const { result } = renderHook(() => useCollapse("no-ctx:tools"));
    expect(result.current[0]).toBe(false);

    act(() => {
      result.current[1]();
    });
    expect(result.current[0]).toBe(true);
  });

  it("deve funcionar com key undefined (state puramente local)", () => {
    const { result } = renderHook(() => useCollapse(undefined, true), { wrapper });
    expect(result.current[0]).toBe(true);

    act(() => {
      result.current[1]();
    });
    expect(result.current[0]).toBe(false);
  });
});

// ─── useCollapseContext ─────────────────────────────────────────────

describe("useCollapseContext", () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <CollapseProvider sessionId="ctx-test">{children}</CollapseProvider>
  );

  it("deve lançar erro quando usado fora do provider", () => {
    expect(() => {
      renderHook(() => useCollapseContext());
    }).toThrow("useCollapseContext deve ser usado dentro de CollapseProvider");
  });

  it("get/set devem armazenar e recuperar valores boolean", () => {
    const { result } = renderHook(() => useCollapseContext(), { wrapper });

    act(() => {
      result.current.set("key1", true);
    });
    expect(result.current.get("key1")).toBe(true);
    expect(result.current.get("unknown-key")).toBeUndefined();
  });

  it("getData/setData devem armazenar dados arbitrários", () => {
    const { result } = renderHook(() => useCollapseContext(), { wrapper });

    act(() => {
      result.current.setData("duration:msg1", 1500);
      result.current.setData("obj:msg2", { foo: "bar" });
    });

    expect(result.current.getData("duration:msg1")).toBe(1500);
    expect(result.current.getData("obj:msg2")).toEqual({ foo: "bar" });
    expect(result.current.getData("nope")).toBeUndefined();
  });

  it("getExpandedSteps deve retornar Set de steps expandidos para um messageId", () => {
    const { result } = renderHook(() => useCollapseContext(), { wrapper });

    act(() => {
      result.current.setStepExpanded("msg-a", "step1", true);
      result.current.setStepExpanded("msg-a", "step2", true);
      result.current.setStepExpanded("msg-a", "step3", false);
      result.current.setStepExpanded("msg-b", "step1", true); // different message
    });

    const steps = result.current.getExpandedSteps("msg-a");
    expect(steps).toBeInstanceOf(Set);
    expect(steps.size).toBe(2);
    expect(steps.has("step1")).toBe(true);
    expect(steps.has("step2")).toBe(true);
    expect(steps.has("step3")).toBe(false);

    const stepsB = result.current.getExpandedSteps("msg-b");
    expect(stepsB.size).toBe(1);
    expect(stepsB.has("step1")).toBe(true);
  });

  it("clear deve limpar todo o estado", () => {
    const { result } = renderHook(() => useCollapseContext(), { wrapper });

    act(() => {
      result.current.set("k1", true);
      result.current.setStepExpanded("msg", "s1", true);
    });
    expect(result.current.get("k1")).toBe(true);

    act(() => {
      result.current.clear();
    });
    expect(result.current.get("k1")).toBeUndefined();
    expect(result.current.getExpandedSteps("msg").size).toBe(0);
  });
});

// ─── CollapseProvider — session change ──────────────────────────────

describe("CollapseProvider — mudança de sessão", () => {
  it("deve limpar estado quando sessionId muda", () => {
    let sessionId = "session-1";

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <CollapseProvider sessionId={sessionId}>{children}</CollapseProvider>
    );

    const { result, rerender } = renderHook(() => useCollapseContext(), { wrapper });

    // Set some state
    act(() => {
      result.current.set("key1", true);
      result.current.setData("data1", 42);
    });
    expect(result.current.get("key1")).toBe(true);

    // Change session
    sessionId = "session-2";
    rerender();

    // State should be cleared
    expect(result.current.get("key1")).toBeUndefined();
    expect(result.current.getData("data1")).toBeUndefined();
  });

  it("deve manter estado quando sessionId é o mesmo", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <CollapseProvider sessionId="stable">{children}</CollapseProvider>
    );

    const { result, rerender } = renderHook(() => useCollapseContext(), { wrapper });

    act(() => {
      result.current.set("persistent", true);
    });

    rerender();
    expect(result.current.get("persistent")).toBe(true);
  });
});
