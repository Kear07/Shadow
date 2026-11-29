/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

import { Dialog } from "../Dialog";

describe("Dialog — fullBody fix", () => {
  it("aplica flex-1 e min-h-0 no wrapper quando fullBody=true", () => {
    render(
      <Dialog open={true} onClose={() => {}} title="Test" fullBody>
        <div data-testid="child">Content</div>
      </Dialog>,
    );
    const child = screen.getByTestId("child");
    const wrapper = child.parentElement!;
    expect(wrapper.className).toContain("flex-1");
    expect(wrapper.className).toContain("min-h-0");
    expect(wrapper.className).toContain("flex");
    expect(wrapper.className).toContain("flex-col");
  });

  it("aplica p-4 no wrapper quando fullBody=false (default)", () => {
    render(
      <Dialog open={true} onClose={() => {}} title="Test">
        <div data-testid="child">Content</div>
      </Dialog>,
    );
    const child = screen.getByTestId("child");
    const wrapper = child.parentElement!;
    expect(wrapper.className).toContain("p-4");
    expect(wrapper.className).not.toContain("flex-1");
  });

  it("renderiza children normalmente com fullBody", () => {
    render(
      <Dialog open={true} onClose={() => {}} title="Test" fullBody>
        <p>Hello</p>
      </Dialog>,
    );
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });
});
