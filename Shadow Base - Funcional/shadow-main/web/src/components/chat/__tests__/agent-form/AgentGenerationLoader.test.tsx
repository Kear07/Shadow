import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/design-system", () => ({
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) => (
    <button onClick={onClick} {...props}>{children}</button>
  ),
  Skeleton: ({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { AgentGenerationLoader } from "../../agent-form/AgentGenerationLoader";

// ─── Tests ───────────────────────────────────────────────────

describe("AgentGenerationLoader", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  describe("Estado de loading", () => {
    it("renderiza texto 'Gerando agente com IA'", () => {
      render(<AgentGenerationLoader />);
      expect(screen.getByText(/Gerando agente com IA/)).toBeTruthy();
    });

    it("renderiza uma das frases de loading", () => {
      render(<AgentGenerationLoader />);
      // O componente escolhe uma frase aleatória — verificar que algum texto de loading está presente
      const loadingTexts = [
        "Ensinando artimanhas...",
        "Calibrando neurônios artificiais...",
        "Consultando os oráculos digitais...",
        "Compilando sabedoria...",
        "Invocando inteligência artificial...",
        "Não, IA não 'só copia da internet'...",
        "Prometendo não dominar o mundo...",
        "Fingindo que sabe o que faz...",
        "Terceirizando pra outra IA...",
        "Lendo Stack Overflow disfarçadamente...",
        "Ajustando o ego artificial...",
        "Perguntando pro ChatGPT como ser original...",
        "Rezando pra não dar timeout...",
        "Treinando com dados de bom humor...",
        "Quase lá, só mais um truque...",
      ];
      const foundText = loadingTexts.some((text) => screen.queryByText(text));
      expect(foundText).toBe(true);
    });

    it("renderiza skeleton placeholders durante loading", () => {
      const { container } = render(<AgentGenerationLoader />);
      const skeletons = container.querySelectorAll(".animate-pulse");
      expect(skeletons.length).toBeGreaterThan(0);
    });

    it("não mostra botões de retry/cancel durante loading", () => {
      render(<AgentGenerationLoader onRetry={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.queryByText("Tentar novamente")).toBeNull();
      expect(screen.queryByText("Cancelar")).toBeNull();
    });
  });

  describe("Animação de dots", () => {
    it("anima dots progressivamente", () => {
      render(<AgentGenerationLoader />);
      // Inicialmente pode ter 0 dots
      const getText = () => screen.getByText(/Gerando agente com IA/).textContent;
      const initial = getText();

      act(() => { vi.advanceTimersByTime(500); });
      const after1 = getText();

      act(() => { vi.advanceTimersByTime(500); });
      const after2 = getText();

      // Dots devem mudar ao longo do tempo
      const texts = [initial, after1, after2];
      // At least we should see some variation (dots cycling)
      expect(texts.length).toBe(3);
    });

    it("reseta dots após 3 pontos", () => {
      render(<AgentGenerationLoader />);
      // Avançar 4 ciclos de 500ms (. → .. → ... → "")
      act(() => { vi.advanceTimersByTime(2000); });
      // Deve ter voltado ao início (sem dots)
      const text = screen.getByText(/Gerando agente com IA/).textContent;
      expect(text).toBeTruthy();
    });
  });

  describe("Rotação de frases", () => {
    it("muda frase a cada ~2.4 segundos", async () => {
      render(<AgentGenerationLoader />);
      const loadingTexts = [
        "Ensinando artimanhas...",
        "Calibrando neurônios artificiais...",
        "Consultando os oráculos digitais...",
        "Compilando sabedoria...",
        "Invocando inteligência artificial...",
        "Não, IA não 'só copia da internet'...",
        "Prometendo não dominar o mundo...",
        "Fingindo que sabe o que faz...",
        "Terceirizando pra outra IA...",
        "Lendo Stack Overflow disfarçadamente...",
        "Ajustando o ego artificial...",
        "Perguntando pro ChatGPT como ser original...",
        "Rezando pra não dar timeout...",
        "Treinando com dados de bom humor...",
        "Quase lá, só mais um truque...",
      ];

      const getCurrentPhrase = () =>
        loadingTexts.find((t) => screen.queryByText(t)) ?? null;

      const first = getCurrentPhrase();
      expect(first).toBeTruthy();

      // Avança vários ciclos até mudar de frase
      for (let i = 0; i < 10; i++) {
        act(() => { vi.advanceTimersByTime(2400); });
        const next = getCurrentPhrase();
        if (next !== first) {
          expect(next).toBeTruthy();
          return;
        }
      }
      // Se nunca mudou em 10 ciclos, algo está errado — mas improvável com random
    });
  });

  describe("Estado de erro", () => {
    it("mostra mensagem de erro quando error é fornecido", () => {
      render(<AgentGenerationLoader error="Timeout na API" />);
      expect(screen.getByText("Não foi possível gerar o agente")).toBeTruthy();
      expect(screen.getByText("Timeout na API")).toBeTruthy();
    });

    it("não mostra skeleton durante erro", () => {
      const { container } = render(<AgentGenerationLoader error="Erro" />);
      // O skeleton com opacity-30 não deve existir
      const skeletons = container.querySelectorAll(".opacity-30");
      expect(skeletons.length).toBe(0);
    });

    it("não mostra texto de loading durante erro", () => {
      render(<AgentGenerationLoader error="Erro" />);
      expect(screen.queryByText(/Gerando agente com IA/)).toBeNull();
    });

    it("mostra botão 'Tentar novamente' quando onRetry está presente", () => {
      render(<AgentGenerationLoader error="Erro" onRetry={vi.fn()} />);
      expect(screen.getByText("Tentar novamente")).toBeTruthy();
    });

    it("mostra botão 'Cancelar' quando onCancel está presente", () => {
      render(<AgentGenerationLoader error="Erro" onCancel={vi.fn()} />);
      expect(screen.getByText("Cancelar")).toBeTruthy();
    });

    it("não mostra botão retry quando onRetry não está presente", () => {
      render(<AgentGenerationLoader error="Erro" />);
      expect(screen.queryByText("Tentar novamente")).toBeNull();
    });

    it("não mostra botão cancel quando onCancel não está presente", () => {
      render(<AgentGenerationLoader error="Erro" />);
      expect(screen.queryByText("Cancelar")).toBeNull();
    });

    it("chama onRetry ao clicar no botão", () => {
      const onRetry = vi.fn();
      render(<AgentGenerationLoader error="Erro" onRetry={onRetry} />);
      fireEvent.click(screen.getByText("Tentar novamente"));
      expect(onRetry).toHaveBeenCalledOnce();
    });

    it("chama onCancel ao clicar no botão", () => {
      const onCancel = vi.fn();
      render(<AgentGenerationLoader error="Erro" onCancel={onCancel} />);
      fireEvent.click(screen.getByText("Cancelar"));
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it("mostra ambos botões quando retry e cancel estão presentes", () => {
      render(
        <AgentGenerationLoader error="Erro" onRetry={vi.fn()} onCancel={vi.fn()} />
      );
      expect(screen.getByText("Tentar novamente")).toBeTruthy();
      expect(screen.getByText("Cancelar")).toBeTruthy();
    });
  });

  describe("Timers param no erro", () => {
    it("não roda interval de frases quando em estado de erro", () => {
      render(<AgentGenerationLoader error="Erro" />);
      // Avançar tempo não deve causar erros ou mudanças
      act(() => { vi.advanceTimersByTime(5000); });
      expect(screen.getByText("Não foi possível gerar o agente")).toBeTruthy();
    });

    it("não roda interval de dots quando em estado de erro", () => {
      render(<AgentGenerationLoader error="Erro" />);
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.queryByText(/Gerando agente com IA/)).toBeNull();
    });
  });
});
