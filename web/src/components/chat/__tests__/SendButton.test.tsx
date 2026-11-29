/**
 * Testes de renderização do SendButton e resolveSendButtonVariant.
 *
 * Cenários cobertos:
 * - Cada variante renderiza o ícone correto
 * - Title correto por variante
 * - Estado disabled aplica classes corretas
 * - Badge de queue aparece apenas quando stop + queueCount > 0
 * - onClick é chamado
 * - resolveSendButtonVariant retorna variante correta
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Button: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
}));

import { SendButton, resolveSendButtonVariant } from "../SendButton";

afterEach(() => {
  cleanup();
});

describe("SendButton — renderização por variante", () => {
  it("variante 'send' renderiza ícone ArrowUp", () => {
    render(
      <SendButton
        variant="send"
        disabled={false}
        onClick={vi.fn()}
        queueCount={0}
        isQuestionMode={false}
        showStopButton={false}
      />,
    );
    expect(screen.getByTestId("icon-arrow-up")).toBeTruthy();
  });

  it("variante 'stop' renderiza ícone Square", () => {
    render(
      <SendButton
        variant="stop"
        disabled={false}
        onClick={vi.fn()}
        queueCount={0}
        isQuestionMode={false}
        showStopButton={true}
      />,
    );
    expect(screen.getByTestId("icon-square")).toBeTruthy();
  });

  it("variante 'question-next' renderiza ícone ArrowRight", () => {
    render(
      <SendButton
        variant="question-next"
        disabled={false}
        onClick={vi.fn()}
        queueCount={0}
        isQuestionMode={true}
        showStopButton={false}
      />,
    );
    expect(screen.getByTestId("icon-arrow-right")).toBeTruthy();
  });

  it("variante 'question-last' renderiza ícone Send", () => {
    render(
      <SendButton
        variant="question-last"
        disabled={false}
        onClick={vi.fn()}
        queueCount={0}
        isQuestionMode={true}
        showStopButton={false}
      />,
    );
    expect(screen.getByTestId("icon-send")).toBeTruthy();
  });
});

describe("SendButton — title por variante", () => {
  it("'send' tem title 'Enviar'", () => {
    render(
      <SendButton variant="send" disabled={false} onClick={vi.fn()} queueCount={0} isQuestionMode={false} showStopButton={false} />,
    );
    expect(screen.getByTitle("Enviar")).toBeTruthy();
  });

  it("'stop' com queueCount > 0 tem title 'Parar (ver opções)'", () => {
    render(
      <SendButton variant="stop" disabled={false} onClick={vi.fn()} queueCount={3} isQuestionMode={false} showStopButton={true} />,
    );
    expect(screen.getByTitle("Parar (ver opções)")).toBeTruthy();
  });

  it("'stop' com queueCount 0 tem title 'Parar'", () => {
    render(
      <SendButton variant="stop" disabled={false} onClick={vi.fn()} queueCount={0} isQuestionMode={false} showStopButton={true} />,
    );
    expect(screen.getByTitle("Parar")).toBeTruthy();
  });

  it("'question-next' tem title 'Próxima etapa'", () => {
    render(
      <SendButton variant="question-next" disabled={false} onClick={vi.fn()} queueCount={0} isQuestionMode={true} showStopButton={false} />,
    );
    expect(screen.getByTitle("Próxima etapa")).toBeTruthy();
  });

  it("'question-last' tem title 'Enviar resposta'", () => {
    render(
      <SendButton variant="question-last" disabled={false} onClick={vi.fn()} queueCount={0} isQuestionMode={true} showStopButton={false} />,
    );
    expect(screen.getByTitle("Enviar resposta")).toBeTruthy();
  });
});

describe("SendButton — estados", () => {
  it("disabled aplica atributo disabled no botão", () => {
    render(
      <SendButton variant="send" disabled={true} onClick={vi.fn()} queueCount={0} isQuestionMode={false} showStopButton={false} />,
    );
    const btn = screen.getByTestId("chat-send-btn");
    expect(btn).toHaveProperty("disabled", true);
  });

  it("onClick é chamado ao clicar", () => {
    const onClick = vi.fn();
    render(
      <SendButton variant="send" disabled={false} onClick={onClick} queueCount={0} isQuestionMode={false} showStopButton={false} />,
    );
    fireEvent.click(screen.getByTestId("chat-send-btn"));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("SendButton — queue badge", () => {
  it("exibe badge com queueCount quando stop + queueCount > 0 + !isQuestionMode", () => {
    render(
      <SendButton variant="stop" disabled={false} onClick={vi.fn()} queueCount={5} isQuestionMode={false} showStopButton={true} />,
    );
    expect(screen.getByText("5")).toBeTruthy();
  });

  it("NÃO exibe badge quando isQuestionMode=true (variant question-next não tem badge)", () => {
    render(
      <SendButton variant="question-next" disabled={false} onClick={vi.fn()} queueCount={5} isQuestionMode={true} showStopButton={false} />,
    );
    expect(screen.queryByText("5")).toBeNull();
  });

  it("NÃO exibe badge quando showStopButton=false", () => {
    render(
      <SendButton variant="send" disabled={false} onClick={vi.fn()} queueCount={5} isQuestionMode={false} showStopButton={false} />,
    );
    expect(screen.queryByText("5")).toBeNull();
  });

  it("NÃO exibe badge quando queueCount=0", () => {
    render(
      <SendButton variant="stop" disabled={false} onClick={vi.fn()} queueCount={0} isQuestionMode={false} showStopButton={true} />,
    );
    // Nenhum span com número
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("resolveSendButtonVariant", () => {
  it("retorna 'question-last' quando isQuestionMode e isLast", () => {
    expect(resolveSendButtonVariant(true, { isLast: true } as any, false)).toBe("question-last");
  });

  it("retorna 'question-next' quando isQuestionMode e não isLast", () => {
    expect(resolveSendButtonVariant(true, { isLast: false } as any, false)).toBe("question-next");
  });

  it("retorna 'question-next' quando isQuestionMode e questionState null", () => {
    expect(resolveSendButtonVariant(true, null, false)).toBe("question-next");
  });

  it("retorna 'stop' quando showStopButton e não isQuestionMode", () => {
    expect(resolveSendButtonVariant(false, null, true)).toBe("stop");
  });

  it("retorna 'send' quando não isQuestionMode e não showStopButton", () => {
    expect(resolveSendButtonVariant(false, null, false)).toBe("send");
  });
});
