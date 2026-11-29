/**
 * Mapa role → avatar image path dos agentes.
 * Imagens em /public/images/agents/ (robot avatars).
 */

const AGENT_AVATARS: Record<string, string> = {
  "Desenvolvedor Full Stack": "/images/agents/17-fullstack-developer.png",
  "Arquiteto de Software": "/images/agents/18-software-architect.png",
  "Engenheiro DevOps": "/images/agents/01-devops-engineer.png",
  "Desenvolvedor Backend": "/images/agents/02-backend-developer.png",
  "Desenvolvedor Frontend": "/images/agents/03-frontend-developer.png",
  "Engenheiro de Dados": "/images/agents/04-data-engineer.png",
  "Engenheiro de Segurança": "/images/agents/05-security-engineer.png",
  "SRE": "/images/agents/06-sre.png",
  "Product Manager": "/images/agents/07-product-manager.png",
  "QA / Tester": "/images/agents/08-qa-tester.png",
  "Growth Marketing": "/images/agents/09-growth-marketing.png",
  "Redator / Copywriter": "/images/agents/10-copywriter.png",
  "Pesquisador": "/images/agents/11-researcher.png",
  "Jurídico": "/images/agents/12-legal.png",
  "RH / People": "/images/agents/13-hr-people.png",
  "Designer": "/images/agents/14-designer.png",
  "Financeiro": "/images/agents/15-finance.png",
  "Assistente Geral": "/images/agents/16-general-assistant.png",
};

/** Default avatar for agents without a mapped role */
const DEFAULT_AGENT_AVATAR = "/images/agents/16-general-assistant.png";

/**
 * Pool of 144 extra avatars for custom agents.
 * These are robot pixel-art avatars named by profession (kebab-case).
 */
const AVATAR_POOL: string[] = [
  "/images/agents/aml-analyst.png",
  "/images/agents/android-developer.png",
  "/images/agents/api-engineer.png",
  "/images/agents/apothecary.png",
  "/images/agents/arcade-gamer.png",
  "/images/agents/archivist.png",
  "/images/agents/aristocrat-writer.png",
  "/images/agents/astrologer.png",
  "/images/agents/athlete.png",
  "/images/agents/backend-infrastructure.png",
  "/images/agents/ballerina.png",
  "/images/agents/banking-security.png",
  "/images/agents/barista.png",
  "/images/agents/beach-casual.png",
  "/images/agents/beekeeper.png",
  "/images/agents/bi-analyst.png",
  "/images/agents/blacksmith.png",
  "/images/agents/blockchain-developer.png",
  "/images/agents/board-member.png",
  "/images/agents/botanist.png",
  "/images/agents/bricklayer.png",
  "/images/agents/candy-maker.png",
  "/images/agents/cartographer.png",
  "/images/agents/casino-dealer.png",
  "/images/agents/ceo.png",
  "/images/agents/ceramicist.png",
  "/images/agents/cfo.png",
  "/images/agents/chess-grandmaster.png",
  "/images/agents/chief-of-staff.png",
  "/images/agents/chocolatier.png",
  "/images/agents/cloud-architect.png",
  "/images/agents/clown.png",
  "/images/agents/cmo.png",
  "/images/agents/compliance-officer.png",
  "/images/agents/construction-foreman.png",
  "/images/agents/content-creator.png",
  "/images/agents/coo.png",
  "/images/agents/cowboy.png",
  "/images/agents/credit-risk-modeler.png",
  "/images/agents/cto.png",
  "/images/agents/customer-success.png",
  "/images/agents/cyberpunk.png",
  "/images/agents/cybersecurity-analyst.png",
  "/images/agents/data-analytics-engineer.png",
  "/images/agents/data-engineer.png",
  "/images/agents/data-scientist.png",
  "/images/agents/deep-sea-diver.png",
  "/images/agents/design-system-engineer.png",
  "/images/agents/detective.png",
  "/images/agents/developer-advocate.png",
  "/images/agents/developer-experience.png",
  "/images/agents/devops-engineer.png",
  "/images/agents/digital-wallet-engineer.png",
  "/images/agents/dj.png",
  "/images/agents/drummer.png",
  "/images/agents/electrician.png",
  "/images/agents/engineering-manager.png",
  "/images/agents/farmer.png",
  "/images/agents/figure-skater.png",
  "/images/agents/firefighter.png",
  "/images/agents/florist-delivery.png",
  "/images/agents/florist.png",
  "/images/agents/fortune-teller.png",
  "/images/agents/founder.png",
  "/images/agents/fraud-analyst.png",
  "/images/agents/fullstack-developer.png",
  "/images/agents/geologist.png",
  "/images/agents/glassblower.png",
  "/images/agents/graffiti-artist.png",
  "/images/agents/growth-hacker.png",
  "/images/agents/head-of-engineering.png",
  "/images/agents/ice-cream-vendor.png",
  "/images/agents/indie-hacker.png",
  "/images/agents/infra-cost-optimizer.png",
  "/images/agents/ios-developer.png",
  "/images/agents/jewelry-maker.png",
  "/images/agents/kindergarten-teacher-2.png",
  "/images/agents/kindergarten-teacher.png",
  "/images/agents/librarian.png",
  "/images/agents/lifeguard.png",
  "/images/agents/lighthouse-keeper.png",
  "/images/agents/lucha-wrestler.png",
  "/images/agents/magician.png",
  "/images/agents/marketing-automation.png",
  "/images/agents/mechanic.png",
  "/images/agents/mermaid.png",
  "/images/agents/minimalist-office.png",
  "/images/agents/ml-engineer.png",
  "/images/agents/mobile-developer.png",
  "/images/agents/motocross-rider.png",
  "/images/agents/mushroom-forager.png",
  "/images/agents/neobank-designer.png",
  "/images/agents/nurse.png",
  "/images/agents/observability-engineer.png",
  "/images/agents/onboarding-engineer.png",
  "/images/agents/open-banking-developer.png",
  "/images/agents/opera-singer.png",
  "/images/agents/park-ranger.png",
  "/images/agents/parkour-runner.png",
  "/images/agents/payment-gateway-engineer.png",
  "/images/agents/payments-engineer.png",
  "/images/agents/payments-reconciliation.png",
  "/images/agents/people-ops.png",
  "/images/agents/pirate-captain.png",
  "/images/agents/platform-engineer.png",
  "/images/agents/pop-star.png",
  "/images/agents/product-designer.png",
  "/images/agents/product-manager.png",
  "/images/agents/professor.png",
  "/images/agents/qa-automation.png",
  "/images/agents/quantum-physicist.png",
  "/images/agents/race-driver.png",
  "/images/agents/regtech-specialist.png",
  "/images/agents/risk-management.png",
  "/images/agents/samurai.png",
  "/images/agents/scrum-master.png",
  "/images/agents/skateboarder.png",
  "/images/agents/solutions-architect.png",
  "/images/agents/sre-engineer.png",
  "/images/agents/staff-engineer.png",
  "/images/agents/startup-founder.png",
  "/images/agents/street-food-vendor.png",
  "/images/agents/street-musician.png",
  "/images/agents/stunt-pilot.png",
  "/images/agents/submarine-captain.png",
  "/images/agents/surfer.png",
  "/images/agents/surgeon.png",
  "/images/agents/tailor.png",
  "/images/agents/tattoo-artist.png",
  "/images/agents/tech-recruiter.png",
  "/images/agents/technical-pm.png",
  "/images/agents/technical-writer.png",
  "/images/agents/tracker-scout.png",
  "/images/agents/traffic-cop.png",
  "/images/agents/train-conductor.png",
  "/images/agents/treasury-analyst.png",
  "/images/agents/venture-capitalist.png",
  "/images/agents/victorian-noble.png",
  "/images/agents/vp-engineering.png",
  "/images/agents/war-correspondent.png",
  "/images/agents/watchmaker.png",
  "/images/agents/winter-photographer.png",
  "/images/agents/woodworker.png",
  "/images/agents/yoga-instructor.png",
];

/**
 * Get the avatar image path for an agent role.
 * Falls back to the general assistant avatar if the role isn't mapped.
 */
export function getAgentAvatar(role: string): string {
  return AGENT_AVATARS[role] || DEFAULT_AGENT_AVATAR;
}

/**
 * Get avatar from a CustomAgent — uses `avatar` field if present,
 * otherwise resolves from role.
 */
export function getAgentAvatarFromAgent(agent: {
  avatar?: string;
  role?: string;
}): string {
  if (agent.avatar) return agent.avatar;
  if (agent.role) return getAgentAvatar(agent.role);
  return DEFAULT_AGENT_AVATAR;
}

/**
 * Map of avatar keywords → full image paths for O(1) lookup.
 * Built once at module load from originals + pool.
 */
const AVATAR_KEYWORD_MAP = new Map<string, string>();
for (const p of Object.values(AGENT_AVATARS)) {
  const key = p.split("/").pop()!.replace(/^\d+-/, "").replace(".png", "");
  AVATAR_KEYWORD_MAP.set(key, p);
}
for (const p of AVATAR_POOL) {
  const key = p.split("/").pop()!.replace(".png", "");
  if (!AVATAR_KEYWORD_MAP.has(key)) AVATAR_KEYWORD_MAP.set(key, p);
}

/**
 * Resolve an avatar keyword (e.g. "fraud-analyst") to a full image path.
 *
 * Lookup order:
 * 1. Empty/falsy keyword → DEFAULT_AGENT_AVATAR (deterministic)
 * 2. Already a full path → return normalized
 * 3. Exact match in keyword map (originals + pool) → resolved path
 * 4. Unknown keyword → random avatar from the pool
 */
export function resolveAvatarKeyword(keyword: string): string {
  if (!keyword) return DEFAULT_AGENT_AVATAR;

  const k = keyword.trim().toLowerCase().replace(/\.png$/, "");

  // Already a full path
  if (k.startsWith("/images/agents/")) {
    return k.endsWith(".png") ? k : `${k}.png`;
  }

  // O(1) lookup in keyword map
  const match = AVATAR_KEYWORD_MAP.get(k);
  if (match) return match;

  // Unknown keyword → random from pool
  return getRandomAvatar();
}

/**
 * Get a random avatar from the pool.
 * Useful for custom agents without a mapped role.
 */
export function getRandomAvatar(): string {
  return AVATAR_POOL[crypto.getRandomValues(new Uint32Array(1))[0] % AVATAR_POOL.length];
}

export { AGENT_AVATARS, DEFAULT_AGENT_AVATAR, AVATAR_POOL };
