import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateAgentFromDescription } from "../agentCreator";
import type { GenerateAgentResponse, BehaviorSliders } from "@shadow/shared";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Build a minimal successful response from the backend */
const okResponse = (body: Partial<GenerateAgentResponse> = {}): Response =>
  new Response(
    JSON.stringify({
      name: "Test Agent",
      role: "SRE",
      emoji: "🚀",
      avatar: "/images/agents/06-sre.png",
      summary: "Monitors things",
      behavior: "Be vigilant",
      tone: "equilibrado",
      ...body,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );

const errorResponse = (status: number, body: string): Response =>
  new Response(body, { status, headers: { "Content-Type": "text/plain" } });

// ─── Setup / Teardown ────────────────────────────────────────────────────────

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Happy path ──────────────────────────────────────────────────────────────

describe("generateAgentFromDescription", () => {
  it("returns structured agent from successful response", async () => {
    fetchSpy.mockResolvedValueOnce(okResponse());

    const agent = await generateAgentFromDescription("An SRE agent");

    expect(agent).toEqual({
      name: "Test Agent",
      role: "SRE",
      emoji: "🚀",
      avatar: "/images/agents/06-sre.png",
      summary: "Monitors things",
      behavior: "Be vigilant",
      sliders: undefined,
    });
  });

  it("sends description in request body", async () => {
    fetchSpy.mockResolvedValueOnce(okResponse());

    await generateAgentFromDescription("Build me a DevOps agent");

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.description).toBe("Build me a DevOps agent");
  });

  it("sends providerID and modelID when model is provided", async () => {
    fetchSpy.mockResolvedValueOnce(okResponse());

    await generateAgentFromDescription("An agent", undefined, {
      providerID: "anthropic",
      modelID: "claude-sonnet-4-20250514",
    });

    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.providerID).toBe("anthropic");
    expect(body.modelID).toBe("claude-sonnet-4-20250514");
  });

  it("omits providerID/modelID when model is not provided", async () => {
    fetchSpy.mockResolvedValueOnce(okResponse());

    await generateAgentFromDescription("An agent");

    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("providerID");
    expect(body).not.toHaveProperty("modelID");
  });

  it("passes AbortSignal to fetch", async () => {
    fetchSpy.mockResolvedValueOnce(okResponse());
    const controller = new AbortController();

    await generateAgentFromDescription("test", controller.signal);

    expect(fetchSpy.mock.calls[0][1].signal).toBe(controller.signal);
  });

  // ─── Defaults for missing fields ────────────────────────────────────────

  it("fills defaults when response fields are empty", async () => {
    fetchSpy.mockResolvedValueOnce(
      okResponse({
        name: "",
        role: "",
        emoji: "",
        avatar: "",
        summary: "",
        behavior: "",
      }),
    );

    const agent = await generateAgentFromDescription("Minimal");

    expect(agent.name).toBe("Novo Agente");
    expect(agent.role).toBe("Assistente Geral");
    expect(agent.emoji).toBe("🤖");
    expect(agent.avatar).toBe("/images/agents/16-general-assistant.png");
    expect(agent.summary).toBe("");
    expect(agent.behavior).toBe("");
  });

  it("preserves sliders when present", async () => {
    const sliders: Partial<BehaviorSliders> = { critical_rigor: 4, frankness: 1 };
    fetchSpy.mockResolvedValueOnce(okResponse({ sliders }));

    const agent = await generateAgentFromDescription("Opinionated agent");
    expect(agent.sliders).toEqual(sliders);
  });

  // ─── Raw fallback (LLM returned text with embedded JSON) ────────────────

  it("extracts JSON from raw when error+raw fields are set", async () => {
    const rawResponse: GenerateAgentResponse = {
      name: "",
      role: "",
      emoji: "",
      avatar: "",
      summary: "",
      behavior: "",
      tone: "equilibrado",
      error: "parse error",
      raw: 'Here is the config: {"name":"Extracted","role":"QA","emoji":"🧪","avatar":"/a.png","summary":"s","behavior":"b"}',
    };
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify(rawResponse), { status: 200 }),
    );

    const agent = await generateAgentFromDescription("QA agent");

    expect(agent.name).toBe("Extracted");
    expect(agent.role).toBe("QA");
    expect(agent.emoji).toBe("🧪");
  });

  it("throws when raw contains no extractable JSON", async () => {
    const rawResponse: GenerateAgentResponse = {
      name: "",
      role: "",
      emoji: "",
      avatar: "",
      summary: "",
      behavior: "",
      tone: "equilibrado",
      error: "parse error",
      raw: "Sorry, I cannot help with that.",
    };
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify(rawResponse), { status: 200 }),
    );

    await expect(
      generateAgentFromDescription("Bad agent"),
    ).rejects.toThrow("LLM returned unparseable response");
  });

  it("throws when raw JSON is malformed", async () => {
    const rawResponse: GenerateAgentResponse = {
      name: "",
      role: "",
      emoji: "",
      avatar: "",
      summary: "",
      behavior: "",
      tone: "equilibrado",
      error: "parse error",
      raw: 'Almost valid: {"name": "broken',
    };
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify(rawResponse), { status: 200 }),
    );

    await expect(
      generateAgentFromDescription("Broken"),
    ).rejects.toThrow("LLM returned unparseable response");
  });

  // ─── HTTP errors ────────────────────────────────────────────────────────

  it("throws on non-ok HTTP status", async () => {
    fetchSpy.mockResolvedValueOnce(errorResponse(500, "Internal Server Error"));

    await expect(
      generateAgentFromDescription("Fail agent"),
    ).rejects.toThrow("Agent generation failed: Internal Server Error");
  });

  it("throws on 400 with error message", async () => {
    fetchSpy.mockResolvedValueOnce(
      errorResponse(400, "description is required"),
    );

    await expect(
      generateAgentFromDescription(""),
    ).rejects.toThrow("description is required");
  });
});
