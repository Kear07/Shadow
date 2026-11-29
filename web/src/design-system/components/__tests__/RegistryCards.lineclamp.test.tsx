/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { RegistryItemCard } from "../RegistryItemCard";
import { RegistryAvailableCard } from "../RegistryAvailableCard";

describe("RegistryItemCard — line-clamp fix", () => {
  it("renderiza descrição com line-clamp-2 em vez de truncate", () => {
    const { container } = render(
      <RegistryItemCard
        icon={<span>I</span>}
        title="Test"
        description="Uma descrição longa que deveria usar line-clamp"
        enabled={true}
        onToggle={() => {}}
        expanded={false}
        onToggleExpand={() => {}}
      />,
    );
    const desc = container.querySelector("p");
    expect(desc).not.toBeNull();
    expect(desc!.className).toContain("line-clamp-2");
    expect(desc!.className).not.toContain("truncate");
  });
});

describe("RegistryAvailableCard — line-clamp fix", () => {
  it("renderiza descrição com line-clamp-2 em vez de truncate", () => {
    const { container } = render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Test"
        description="Uma descrição longa que deveria usar line-clamp"
        action={<button>Install</button>}
      />,
    );
    const desc = container.querySelector("p");
    expect(desc).not.toBeNull();
    expect(desc!.className).toContain("line-clamp-2");
    expect(desc!.className).not.toContain("truncate");
  });
});
