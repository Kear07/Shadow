import { describe, it, expect, vi } from "vitest";
import { createFlagsMock } from "./flags-mock";
import { FLAGS } from "../keys.generated";

describe("createFlagsMock — factory de mock para flags", () => {
  it("deve criar mock com flags iniciais", () => {
    const { mock } = createFlagsMock({
      [FLAGS.HEARTBEAT.key]: "true",
      [FLAGS.SSO.key]: "false",
    });

    const state = mock.useFlagsStore.getState();
    expect(state.isEnabled(FLAGS.HEARTBEAT.key)).toBe(true);
    expect(state.isEnabled(FLAGS.SSO.key)).toBe(false);
  });

  it("deve retornar default da definição quando flag não setada", () => {
    const { mock } = createFlagsMock();

    const state = mock.useFlagsStore.getState();
    // DEBUG_PANEL default = "true"
    expect(state.isEnabled(FLAGS.DEBUG_PANEL_IN_SETTINGS.key)).toBe(true);
    // LOG_FILES default = "false"
    expect(state.isEnabled(FLAGS.LOG_FILES_IN_SETTINGS.key)).toBe(false);
  });

  it("setFlag deve mudar valor da flag", () => {
    const { mock, setFlag } = createFlagsMock();

    setFlag(FLAGS.HEARTBEAT.key, "true");
    expect(mock.useFlagsStore.getState().isEnabled(FLAGS.HEARTBEAT.key)).toBe(true);

    setFlag(FLAGS.HEARTBEAT.key, "false");
    expect(mock.useFlagsStore.getState().isEnabled(FLAGS.HEARTBEAT.key)).toBe(false);
  });

  it("enableFlag / disableFlag devem funcionar como shortcuts", () => {
    const { mock, enableFlag, disableFlag } = createFlagsMock();

    enableFlag(FLAGS.SSO.key);
    expect(mock.useFlagsStore.getState().isEnabled(FLAGS.SSO.key)).toBe(true);

    disableFlag(FLAGS.SSO.key);
    expect(mock.useFlagsStore.getState().isEnabled(FLAGS.SSO.key)).toBe(false);
  });

  it("stringValue deve retornar valor string da flag", () => {
    const { mock, setFlag } = createFlagsMock();

    setFlag(FLAGS.BASH_SAFETY_CONFIG.key, '{"patterns": []}');
    expect(mock.useFlagsStore.getState().stringValue(FLAGS.BASH_SAFETY_CONFIG.key)).toBe(
      '{"patterns": []}'
    );
  });

  it("numberValue deve retornar valor numérico", () => {
    const { mock, setFlag } = createFlagsMock();

    setFlag("some_number" as string, "42");
    expect(mock.useFlagsStore.getState().numberValue("some_number" as string)).toBe(42);
  });

  it("store como hook deve funcionar com selector", () => {
    const { mock } = createFlagsMock({ [FLAGS.HEARTBEAT.key]: "true" });

    const result = mock.useFlagsStore((s: { isEnabled: (k: string) => boolean }) =>
      s.isEnabled(FLAGS.HEARTBEAT.key)
    );
    expect(result).toBe(true);
  });

  it("subscribeToFlag deve notificar quando flag muda", () => {
    const { mock, setFlag, notifySubscribers } = createFlagsMock({
      [FLAGS.HEARTBEAT.key]: "false",
    });

    const onChange = vi.fn();
    mock.subscribeToFlag(FLAGS.HEARTBEAT.key, onChange);

    setFlag(FLAGS.HEARTBEAT.key, "true");
    notifySubscribers();

    expect(onChange).toHaveBeenCalledWith("true", "false");
  });

  it("subscribeToFlag não deve notificar quando outra flag muda", () => {
    const { mock, setFlag, notifySubscribers } = createFlagsMock({
      [FLAGS.HEARTBEAT.key]: "false",
    });

    const onChange = vi.fn();
    mock.subscribeToFlag(FLAGS.HEARTBEAT.key, onChange);

    setFlag(FLAGS.SSO.key, "true");
    notifySubscribers();

    expect(onChange).not.toHaveBeenCalled();
  });

  it("subscribeToBoolFlag deve notificar com boolean", () => {
    const { mock, setFlag, notifySubscribers } = createFlagsMock({
      [FLAGS.HEARTBEAT.key]: "false",
    });

    const onChange = vi.fn();
    mock.subscribeToBoolFlag(FLAGS.HEARTBEAT.key, onChange);

    setFlag(FLAGS.HEARTBEAT.key, "true");
    notifySubscribers();

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("setFlags deve substituir todas as flags", () => {
    const { mock, setFlags } = createFlagsMock({
      [FLAGS.HEARTBEAT.key]: "true",
      [FLAGS.SSO.key]: "true",
    });

    setFlags({ [FLAGS.CONNECTORS.key]: "true" });

    const state = mock.useFlagsStore.getState();
    expect(state.isEnabled(FLAGS.HEARTBEAT.key)).toBe(false); // removida → usa default
    expect(state.isEnabled(FLAGS.CONNECTORS.key)).toBe(true);
  });
});
