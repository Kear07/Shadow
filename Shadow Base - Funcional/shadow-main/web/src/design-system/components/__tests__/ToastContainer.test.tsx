/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ToastContainer } from "../ToastContainer";
import { useToastStore } from "@/store/toastStore";

vi.mock("../IconButton", () => ({
  IconButton: ({ children, onClick, ...props }: any) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

describe("ToastContainer", () => {
  beforeEach(() => {
    cleanup();
    useToastStore.setState({ toasts: [] });
  });

  it("não renderiza nada quando não há toasts", () => {
    const { container } = render(<ToastContainer />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza toast de sucesso", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Salvo com sucesso", type: "success" }],
    });
    render(<ToastContainer />);
    expect(screen.getByText("Salvo com sucesso")).toBeInTheDocument();
  });

  it("renderiza múltiplos toasts", () => {
    useToastStore.setState({
      toasts: [
        { id: "1", message: "Toast 1", type: "success" },
        { id: "2", message: "Toast 2", type: "error" },
      ],
    });
    render(<ToastContainer />);
    expect(screen.getByText("Toast 1")).toBeInTheDocument();
    expect(screen.getByText("Toast 2")).toBeInTheDocument();
  });

  it("aplica classes de estilo para tipo success", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "OK", type: "success" }],
    });
    render(<ToastContainer />);
    const toast = screen.getByText("OK").closest("div[class*='border']")!;
    expect(toast.className).toContain("border-success/30");
    expect(toast.className).toContain("bg-success/10");
    expect(toast.className).toContain("text-success");
  });

  it("aplica classes de estilo para tipo error", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Falhou", type: "error" }],
    });
    render(<ToastContainer />);
    const toast = screen.getByText("Falhou").closest("div[class*='border']")!;
    expect(toast.className).toContain("border-destructive/30");
    expect(toast.className).toContain("bg-destructive/10");
  });

  it("aplica classes de estilo para tipo info", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Info", type: "info" }],
    });
    render(<ToastContainer />);
    const toast = screen.getByText("Info").closest("div[class*='border']")!;
    expect(toast.className).toContain("border-info/30");
    expect(toast.className).toContain("bg-info/10");
  });

  it("aplica classes de estilo para tipo warning", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Atenção", type: "warning" }],
    });
    render(<ToastContainer />);
    const toast = screen.getByText("Atenção").closest("div[class*='border']")!;
    expect(toast.className).toContain("border-warning/30");
    expect(toast.className).toContain("bg-warning/10");
  });

  it("aplica animação de entrada por padrão", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Novo", type: "success" }],
    });
    render(<ToastContainer />);
    const toast = screen.getByText("Novo").closest("div[class*='animate']")!;
    expect(toast.className).toContain("animate-toast-in");
  });

  it("botão de fechar tem aria-label Fechar", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "Toast", type: "info" }],
    });
    render(<ToastContainer />);
    expect(screen.getByLabelText("Fechar")).toBeInTheDocument();
  });

  it("chama removeToast ao clicar no botão de fechar (com delay)", () => {
    vi.useFakeTimers();
    const removeToast = vi.fn();
    useToastStore.setState({
      toasts: [{ id: "1", message: "Bye", type: "success" }],
      removeToast,
    });
    render(<ToastContainer />);
    fireEvent.click(screen.getByLabelText("Fechar"));
    vi.advanceTimersByTime(200);
    expect(removeToast).toHaveBeenCalledWith("1");
    vi.useRealTimers();
  });

  it("container tem posição fixed no canto inferior direito", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "T", type: "info" }],
    });
    const { container } = render(<ToastContainer />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("fixed");
    expect(wrapper.className).toContain("bottom-4");
    expect(wrapper.className).toContain("right-4");
  });

  it("container tem z-30", () => {
    useToastStore.setState({
      toasts: [{ id: "1", message: "T", type: "info" }],
    });
    const { container } = render(<ToastContainer />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("z-30");
  });
});
