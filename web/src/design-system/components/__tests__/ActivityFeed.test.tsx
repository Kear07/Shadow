/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ActivityFeed, type ActivityEvent } from "../ActivityFeed";

const makeEvent = (overrides: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: "test-1",
  kind: "installed",
  icon: <span data-testid="evt-icon">⚡</span>,
  title: "Test Item",
  ...overrides,
});

describe("ActivityFeed", () => {
  it("renderiza mensagem vazia quando sem eventos", () => {
    render(<ActivityFeed events={[]} />);
    expect(screen.getByText("Nenhuma atividade recente")).toBeInTheDocument();
  });

  it("renderiza mensagem vazia customizada", () => {
    render(<ActivityFeed events={[]} emptyMessage="Nada aqui" />);
    expect(screen.getByText("Nada aqui")).toBeInTheDocument();
  });

  it("renderiza título do evento", () => {
    render(<ActivityFeed events={[makeEvent()]} />);
    expect(screen.getByText("Test Item")).toBeInTheDocument();
  });

  it("renderiza descrição do evento", () => {
    render(<ActivityFeed events={[makeEvent({ description: "Desc" })]} />);
    expect(screen.getByText("Desc")).toBeInTheDocument();
  });

  it("renderiza badge do evento", () => {
    render(
      <ActivityFeed
        events={[makeEvent({ badge: <span>Badge</span> })]}
      />,
    );
    expect(screen.getByText("Badge")).toBeInTheDocument();
  });

  it("renderiza timestamp do evento", () => {
    render(
      <ActivityFeed events={[makeEvent({ timestamp: "há 5 min" })]} />,
    );
    expect(screen.getByText("há 5 min")).toBeInTheDocument();
  });

  it("renderiza ícone do evento", () => {
    render(<ActivityFeed events={[makeEvent()]} />);
    expect(screen.getByTestId("evt-icon")).toBeInTheDocument();
  });

  it("respeita o limit de eventos exibidos", () => {
    const events = Array.from({ length: 10 }, (_, i) =>
      makeEvent({ id: `e-${i}`, title: `Item ${i}` }),
    );
    render(<ActivityFeed events={events} limit={3} />);
    expect(screen.getByText("Item 0")).toBeInTheDocument();
    expect(screen.getByText("Item 2")).toBeInTheDocument();
    expect(screen.queryByText("Item 3")).not.toBeInTheDocument();
  });

  it("aplica dot de cor correta por kind", () => {
    const { container } = render(
      <ActivityFeed events={[makeEvent({ kind: "installed" })]} />,
    );
    const dot = container.querySelector(".bg-success");
    expect(dot).not.toBeNull();
  });

  it("aplica dot destructive para kind=removed", () => {
    const { container } = render(
      <ActivityFeed events={[makeEvent({ kind: "removed" })]} />,
    );
    const dot = container.querySelector(".bg-destructive");
    expect(dot).not.toBeNull();
  });

  it("aplica dot primary para kind=updated", () => {
    const { container } = render(
      <ActivityFeed events={[makeEvent({ kind: "updated" })]} />,
    );
    const dot = container.querySelector(".bg-primary");
    expect(dot).not.toBeNull();
  });

  it("aplica className customizado", () => {
    const { container } = render(
      <ActivityFeed events={[makeEvent()]} className="custom" />,
    );
    expect(container.firstChild).toHaveClass("custom");
  });
});
