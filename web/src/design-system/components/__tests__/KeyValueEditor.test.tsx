/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { KeyValueEditor, kvPair, type KeyValuePair } from "../KeyValueEditor";

beforeEach(() => cleanup());

describe("kvPair", () => {
  it("cria par com valores padrão vazios", () => {
    const pair = kvPair();
    expect(pair.key).toBe("");
    expect(pair.value).toBe("");
    expect(pair._id).toBeTruthy();
  });

  it("cria par com key e value", () => {
    const pair = kvPair("API_KEY", "abc123");
    expect(pair.key).toBe("API_KEY");
    expect(pair.value).toBe("abc123");
  });

  it("gera ids únicos", () => {
    const a = kvPair();
    const b = kvPair();
    expect(a._id).not.toBe(b._id);
  });
});

describe("KeyValueEditor — modo edição", () => {
  const makePairs = (): KeyValuePair[] => [
    { _id: "1", key: "HOST", value: "localhost" },
    { _id: "2", key: "PORT", value: "3000" },
  ];

  it("renderiza inputs de chave e valor para cada par", () => {
    render(
      <KeyValueEditor pairs={makePairs()} onChange={vi.fn()} label="Env vars" />
    );
    expect(screen.getByDisplayValue("HOST")).toBeInTheDocument();
    expect(screen.getByDisplayValue("localhost")).toBeInTheDocument();
    expect(screen.getByDisplayValue("PORT")).toBeInTheDocument();
  });

  it("renderiza botão Adicionar", () => {
    render(
      <KeyValueEditor pairs={[]} onChange={vi.fn()} label="Headers" />
    );
    expect(screen.getByText("Adicionar")).toBeInTheDocument();
  });

  it("adiciona novo par ao clicar em Adicionar", () => {
    const onChange = vi.fn();
    render(
      <KeyValueEditor pairs={makePairs()} onChange={onChange} label="Env" />
    );
    fireEvent.click(screen.getByText("Adicionar"));
    expect(onChange).toHaveBeenCalledOnce();
    const newPairs = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(newPairs).toHaveLength(3);
    expect(newPairs[2].key).toBe("");
    expect(newPairs[2].value).toBe("");
  });

  it("remove par ao clicar no botão remover", () => {
    const onChange = vi.fn();
    render(
      <KeyValueEditor pairs={makePairs()} onChange={onChange} label="Env" />
    );
    const removeButtons = screen.getAllByLabelText("Remover par de Env");
    fireEvent.click(removeButtons[0]);
    expect(onChange).toHaveBeenCalledOnce();
    const newPairs = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(newPairs).toHaveLength(1);
    expect(newPairs[0].key).toBe("PORT");
  });

  it("atualiza key ao digitar", () => {
    const onChange = vi.fn();
    render(
      <KeyValueEditor pairs={makePairs()} onChange={onChange} label="Env" />
    );
    fireEvent.change(screen.getByDisplayValue("HOST"), {
      target: { value: "HOSTNAME" },
    });
    expect(onChange).toHaveBeenCalledOnce();
    const newPairs = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(newPairs[0].key).toBe("HOSTNAME");
  });

  it("converte key para uppercase quando uppercaseKey=true", () => {
    const onChange = vi.fn();
    const pairs = [{ _id: "1", key: "", value: "" }];
    render(
      <KeyValueEditor
        pairs={pairs}
        onChange={onChange}
        label="Env"
        uppercaseKey
      />
    );
    const keyInput = document.getElementById("kv-key-1") as HTMLInputElement;
    fireEvent.change(keyInput, { target: { value: "my_key" } });
    const newPairs = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(newPairs[0].key).toBe("MY_KEY");
  });

  it("atualiza value ao digitar", () => {
    const onChange = vi.fn();
    render(
      <KeyValueEditor pairs={makePairs()} onChange={onChange} label="Env" />
    );
    const valueInput = document.getElementById("kv-val-1") as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: "127.0.0.1" } });
    const newPairs = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(newPairs[0].value).toBe("127.0.0.1");
  });

  it("renderiza botões Salvar e Cancelar quando onSave e onCancel estão presentes", () => {
    render(
      <KeyValueEditor
        pairs={[]}
        onChange={vi.fn()}
        label="Env"
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText("Salvar")).toBeInTheDocument();
    expect(screen.getByText("Cancelar")).toBeInTheDocument();
  });

  it("dispara onSave ao clicar em Salvar", () => {
    const onSave = vi.fn();
    render(
      <KeyValueEditor
        pairs={[]}
        onChange={vi.fn()}
        label="Env"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("Salvar"));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("dispara onCancel ao clicar em Cancelar", () => {
    const onCancel = vi.fn();
    render(
      <KeyValueEditor
        pairs={[]}
        onChange={vi.fn()}
        label="Env"
        onSave={vi.fn()}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText("Cancelar"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("não renderiza Salvar/Cancelar se apenas onSave sem onCancel", () => {
    render(
      <KeyValueEditor
        pairs={[]}
        onChange={vi.fn()}
        label="Env"
        onSave={vi.fn()}
      />
    );
    expect(screen.queryByText("Salvar")).not.toBeInTheDocument();
  });
});

describe("KeyValueEditor — modo readOnly", () => {
  it("mostra chaves e valores mascarados por padrão", () => {
    const pairs = [{ _id: "1", key: "SECRET", value: "s3cr3t" }];
    render(
      <KeyValueEditor pairs={pairs} onChange={vi.fn()} label="Env" readOnly />
    );
    expect(screen.getByText("SECRET")).toBeInTheDocument();
    expect(screen.getByText("••••••••")).toBeInTheDocument();
    expect(screen.queryByText("s3cr3t")).not.toBeInTheDocument();
  });

  it("mostra valores sem máscara quando maskValue=false", () => {
    const pairs = [{ _id: "1", key: "HOST", value: "localhost" }];
    render(
      <KeyValueEditor
        pairs={pairs}
        onChange={vi.fn()}
        label="Env"
        readOnly
        maskValue={false}
      />
    );
    expect(screen.getByText("localhost")).toBeInTheDocument();
  });

  it("mostra mensagem vazia quando não há pares com chave", () => {
    const pairs = [{ _id: "1", key: "", value: "val" }];
    render(
      <KeyValueEditor pairs={pairs} onChange={vi.fn()} label="Headers" readOnly />
    );
    expect(
      screen.getByText("Nenhuma configuração de headers.")
    ).toBeInTheDocument();
  });

  it("não renderiza inputs no modo readOnly", () => {
    const pairs = [{ _id: "1", key: "X", value: "Y" }];
    render(
      <KeyValueEditor pairs={pairs} onChange={vi.fn()} label="Env" readOnly />
    );
    expect(document.querySelector("input")).toBeNull();
  });
});
