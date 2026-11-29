import { describe, it, expect } from "vitest";
import {
  getAgentAvatar,
  getAgentAvatarFromAgent,
  resolveAvatarKeyword,
  getRandomAvatar,
  AGENT_AVATARS,
  DEFAULT_AGENT_AVATAR,
  AVATAR_POOL,
} from "../agentAvatars";

describe("agentAvatars", () => {
  describe("getAgentAvatar", () => {
    it("deve retornar avatar correto para role mapeado", () => {
      expect(getAgentAvatar("Engenheiro DevOps")).toBe(
        "/images/agents/01-devops-engineer.png",
      );
      expect(getAgentAvatar("SRE")).toBe("/images/agents/06-sre.png");
      expect(getAgentAvatar("Designer")).toBe("/images/agents/14-designer.png");
    });

    it("deve retornar fallback pra role não mapeado", () => {
      expect(getAgentAvatar("role-que-nao-existe")).toBe(DEFAULT_AGENT_AVATAR);
      expect(getAgentAvatar("")).toBe(DEFAULT_AGENT_AVATAR);
    });

    it("deve ter 18 roles mapeados", () => {
      expect(Object.keys(AGENT_AVATARS)).toHaveLength(18);
    });

    it("todos os avatares devem apontar pra /images/agents/", () => {
      for (const path of Object.values(AGENT_AVATARS)) {
        expect(path).toMatch(/^\/images\/agents\/\d{2}-[\w-]+\.png$/);
      }
    });
  });

  describe("getAgentAvatarFromAgent", () => {
    it("deve priorizar agent.avatar quando presente", () => {
      const agent = {
        avatar: "/images/agents/custom.png",
        role: "SRE",
      };
      expect(getAgentAvatarFromAgent(agent)).toBe("/images/agents/custom.png");
    });

    it("deve resolver pelo role quando avatar ausente", () => {
      const agent = { role: "SRE" };
      expect(getAgentAvatarFromAgent(agent)).toBe("/images/agents/06-sre.png");
    });

    it("deve retornar default quando nenhum campo presente", () => {
      expect(getAgentAvatarFromAgent({})).toBe(DEFAULT_AGENT_AVATAR);
    });

    it("deve retornar default quando role não mapeado e sem avatar", () => {
      const agent = { role: "Alienígena Espacial" };
      expect(getAgentAvatarFromAgent(agent)).toBe(DEFAULT_AGENT_AVATAR);
    });

    it("deve ignorar avatar vazio e resolver pelo role", () => {
      const agent = { avatar: "", role: "Designer" };
      expect(getAgentAvatarFromAgent(agent)).toBe(
        "/images/agents/14-designer.png",
      );
    });
  });

  describe("resolveAvatarKeyword", () => {
    it("deve resolver keyword de avatar original (com prefixo numérico)", () => {
      expect(resolveAvatarKeyword("devops-engineer")).toBe(
        "/images/agents/01-devops-engineer.png",
      );
      expect(resolveAvatarKeyword("sre")).toBe("/images/agents/06-sre.png");
      expect(resolveAvatarKeyword("designer")).toBe(
        "/images/agents/14-designer.png",
      );
    });

    it("deve resolver keyword do pool", () => {
      expect(resolveAvatarKeyword("fraud-analyst")).toBe(
        "/images/agents/fraud-analyst.png",
      );
      expect(resolveAvatarKeyword("ceo")).toBe("/images/agents/ceo.png");
    });

    it("deve retornar DEFAULT_AGENT_AVATAR quando keyword é vazia", () => {
      expect(resolveAvatarKeyword("")).toBe(DEFAULT_AGENT_AVATAR);
    });

    it("deve retornar DEFAULT_AGENT_AVATAR quando keyword é falsy", () => {
      expect(resolveAvatarKeyword(undefined as unknown as string)).toBe(
        DEFAULT_AGENT_AVATAR,
      );
    });

    it("deve retornar avatar aleatório do pool pra keyword desconhecida", () => {
      const result = resolveAvatarKeyword("ninja-coder-xyz");
      expect(result).toMatch(/^\/images\/agents\/[\w-]+\.png$/);
      expect(AVATAR_POOL).toContain(result);
    });

    it("deve aceitar keyword com .png no final", () => {
      expect(resolveAvatarKeyword("ceo.png")).toBe("/images/agents/ceo.png");
    });

    it("deve aceitar keyword com espaços e uppercase", () => {
      expect(resolveAvatarKeyword("  CEO  ")).toBe("/images/agents/ceo.png");
      expect(resolveAvatarKeyword("Fraud-Analyst")).toBe(
        "/images/agents/fraud-analyst.png",
      );
    });

    it("deve retornar path quando já é path completo", () => {
      expect(resolveAvatarKeyword("/images/agents/ceo.png")).toBe(
        "/images/agents/ceo.png",
      );
    });
  });

  describe("getRandomAvatar", () => {
    it("deve retornar um avatar do pool", () => {
      const result = getRandomAvatar();
      expect(result).toMatch(/^\/images\/agents\/[\w-]+\.png$/);
      expect(AVATAR_POOL).toContain(result);
    });

    it("deve retornar avatares diferentes em múltiplas chamadas", () => {
      const results = new Set(Array.from({ length: 20 }, () => getRandomAvatar()));
      expect(results.size).toBeGreaterThan(1);
    });
  });

  describe("AVATAR_POOL", () => {
    it("deve ter 144 avatares no pool", () => {
      expect(AVATAR_POOL).toHaveLength(144);
    });

    it("todos os avatares do pool devem apontar pra /images/agents/", () => {
      for (const path of AVATAR_POOL) {
        expect(path).toMatch(/^\/images\/agents\/[\w-]+\.png$/);
      }
    });

    it("nenhum avatar do pool deve ter prefixo numérico", () => {
      for (const path of AVATAR_POOL) {
        const filename = path.split("/").pop()!;
        expect(filename).not.toMatch(/^\d+-/);
      }
    });
  });
});
