import type { ConnectorDefinition, ConnectorMCPConfig } from "../types/connectors";

/**
 * Inline Atlassian logo SVG — simplified, monochrome.
 * Source: Atlassian brand guidelines (adapted for inline use).
 */
const ATLASSIAN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path d="M8.54 11.24a.5.5 0 0 0-.84.08L4.06 19a.48.48 0 0 0 .42.72h5.22a.5.5 0 0 0 .44-.28 12.75 12.75 0 0 0-1.6-8.2z" fill="#2684FF"/>
  <path d="M11.34 4.32a15.2 15.2 0 0 0-.16 14.4.5.5 0 0 0 .44.28h5.22a.48.48 0 0 0 .42-.72L11.92 4.4a.5.5 0 0 0-.58-.08z" fill="#2684FF"/>
</svg>`;

/**
 * Web Browser icon — monochrome globe.
 * Uses fill="currentColor" to inherit theme color (muted in dark mode).
 */
const BROWSER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="12" cy="12" r="10"/>
  <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/>
  <path d="M2 12h20"/>
</svg>`;

const GMAIL_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" x="0px" y="0px" width="100" height="100" viewBox="0 0 48 48">
<path fill="#4caf50" d="M45,16.2l-5,2.75l-5,4.75L35,40h7c1.657,0,3-1.343,3-3V16.2z"></path><path fill="#1e88e5" d="M3,16.2l3.614,1.71L13,23.7V40H6c-1.657,0-3-1.343-3-3V16.2z"></path><polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17"></polygon><path fill="#c62828" d="M3,12.298V16.2l10,7.5V11.2L9.876,8.859C9.132,8.301,8.228,8,7.298,8h0C4.924,8,3,9.924,3,12.298z"></path><path fill="#fbc02d" d="M45,12.298V16.2l-10,7.5V11.2l3.124-2.341C38.868,8.301,39.772,8,40.702,8h0 C43.076,8,45,9.924,45,12.298z"></path>
</svg>`;

const GOOGLE_DRIVE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" x="0px" y="0px" width="100" height="100" viewBox="0 0 48 48">
<path fill="#FFC107" d="M17 6L31 6 45 30 31 30z"></path><path fill="#1976D2" d="M9.875 42L16.938 30 45 30 38 42z"></path><path fill="#4CAF50" d="M3 30.125L9.875 42 24 18 17 6z"></path>
</svg>`;

const GOOGLE_CALENDAR_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" x="0px" y="0px" width="100" height="100" viewBox="0 0 48 48">
<rect width="22" height="22" x="13" y="13" fill="#fff"></rect><polygon fill="#1e88e5" points="25.68,20.92 26.688,22.36 28.272,21.208 28.272,29.56 30,29.56 30,18.616 28.56,18.616"></polygon><path fill="#1e88e5" d="M22.943,23.745c0.625-0.574,1.013-1.37,1.013-2.249c0-1.747-1.533-3.168-3.417-3.168 c-1.602,0-2.972,1.009-3.33,2.453l1.657,0.421c0.165-0.664,0.868-1.146,1.673-1.146c0.942,0,1.709,0.646,1.709,1.44 c0,0.794-0.767,1.44-1.709,1.44h-0.997v1.728h0.997c1.081,0,1.993,0.751,1.993,1.64c0,0.904-0.866,1.64-1.931,1.64 c-0.962,0-1.784-0.61-1.914-1.418L17,26.802c0.262,1.636,1.81,2.87,3.6,2.87c2.007,0,3.64-1.511,3.64-3.368 C24.24,25.281,23.736,24.363,22.943,23.745z"></path><polygon fill="#fbc02d" points="34,42 14,42 13,38 14,34 34,34 35,38"></polygon><polygon fill="#4caf50" points="38,35 42,34 42,14 38,13 34,14 34,34"></polygon><path fill="#1e88e5" d="M34,14l1-4l-1-4H9C7.343,6,6,7.343,6,9v25l4,1l4-1V14H34z"></path><polygon fill="#e53935" points="34,34 34,42 42,34"></polygon><path fill="#1565c0" d="M39,6h-5v8h8V9C42,7.343,40.657,6,39,6z"></path><path fill="#1565c0" d="M9,42h5v-8H6v5C6,40.657,7.343,42,9,42z"></path>
</svg>`;

/**
 * Map of SVG icons by connector ID.
 * Icons live in the frontend (too heavy for the Houston flag).
 * The remote catalog references by `id`, and the frontend resolves the icon here.
 */
export const CONNECTOR_ICONS: Record<string, string> = {
  atlassian: ATLASSIAN_ICON_SVG,
  playwright: BROWSER_ICON_SVG,
  gmail: GMAIL_ICON_SVG,
  "google-drive": GOOGLE_DRIVE_ICON_SVG,
  "google-calendar": GOOGLE_CALENDAR_ICON_SVG,
};

/**
 * Generic SVG icon — used when the connector ID has no icon in the map.
 * Grid/blocks with stroke="currentColor" to inherit theme color.
 */
export const DEFAULT_CONNECTOR_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2" y="2" width="9" height="9" rx="1.5"/>
  <rect x="13" y="2" width="9" height="9" rx="1.5"/>
  <rect x="2" y="13" width="9" height="9" rx="1.5"/>
  <rect x="13" y="13" width="9" height="9" rx="1.5"/>
</svg>`;

/**
 * Type for a remote catalog entry (Houston flag JSON).
 * Lightweight subset of ConnectorDefinition — no iconSvg or tier.
 * May include mcpConfig for auto-provisioning on first connect.
 */
export interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  mcpServerKey: string;
  category: "service" | "tool";
  authType: "oauth2" | "pat" | "none";
  /** Embedded MCP config — enables provisioning on first connect */
  mcpConfig?: ConnectorMCPConfig;
}

/**
 * Converts a CatalogEntry (from Houston JSON) to a full ConnectorDefinition.
 * Resolves SVG icon via CONNECTOR_ICONS (falls back to generic icon).
 * Passes through mcpConfig when present to enable auto-provisioning.
 */
export function catalogEntryToDefinition(entry: CatalogEntry): ConnectorDefinition {
  const def: ConnectorDefinition = {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    iconSvg: CONNECTOR_ICONS[entry.id] ?? DEFAULT_CONNECTOR_ICON,
    tier: "official",
    mcpServerKey: entry.mcpServerKey,
    category: entry.category,
    auth: { type: entry.authType },
  };
  if (entry.mcpConfig) def.mcpConfig = entry.mcpConfig;
  return def;
}

/**
 * Validates the mcpConfig field of a CatalogEntry.
 * Requires type + url (remote) or type + command (stdio).
 * Also validates that args is a string[], env/headers are Record<string, string>.
 */
function isValidMCPConfig(cfg: unknown): cfg is ConnectorMCPConfig {
  if (typeof cfg !== "object" || cfg === null) return false;
  const c = cfg as Record<string, unknown>;

  // Validate optional fields when present
  if (c.args !== undefined && (!Array.isArray(c.args) || !c.args.every((a: unknown) => typeof a === "string"))) return false;
  if (c.env !== undefined && !isStringRecord(c.env)) return false;
  if (c.headers !== undefined && !isStringRecord(c.headers)) return false;

  if (c.type === "remote") return typeof c.url === "string" && c.url.length > 0;
  if (c.type === "stdio") return typeof c.command === "string" && c.command.length > 0;
  return false;
}

/** Checks if a value is a Record<string, string>. */
function isStringRecord(val: unknown): val is Record<string, string> {
  if (typeof val !== "object" || val === null || Array.isArray(val)) return false;
  return Object.values(val as Record<string, unknown>).every((v) => typeof v === "string");
}

/**
 * Validates at runtime whether an unknown object is a valid CatalogEntry.
 * Protects against malformed JSON from Houston (missing fields, wrong types).
 * mcpConfig is optional — if present, must be valid.
 */
function isValidCatalogEntry(e: unknown): e is CatalogEntry {
  if (typeof e !== "object" || e === null) return false;
  const obj = e as Record<string, unknown>;
  const baseValid =
    typeof obj.id === "string" && obj.id.length > 0 &&
    typeof obj.name === "string" &&
    typeof obj.mcpServerKey === "string" && obj.mcpServerKey.length > 0 &&
    typeof obj.description === "string" &&
    (obj.category === "service" || obj.category === "tool") &&
    (obj.authType === "oauth2" || obj.authType === "pat" || obj.authType === "none");
  if (!baseValid) return false;
  // mcpConfig is optional — but if present, must be valid
  return obj.mcpConfig === undefined || isValidMCPConfig(obj.mcpConfig);
}

/**
 * Parses the Houston catalog JSON and converts to ConnectorDefinition[].
 * Filters out malformed entries (missing fields/wrong types) without breaking the catalog.
 * Returns null if the JSON is invalid or ALL entries are malformed.
 */
export function parseCatalogJson(json: string): ConnectorDefinition[] | null {
  try {
    const raw: unknown[] = JSON.parse(json);
    if (!Array.isArray(raw)) return null;
    const valid = raw.filter(isValidCatalogEntry);
    // All invalid → fallback (probably the entire JSON is wrong)
    if (valid.length === 0 && raw.length > 0) return null;
    return valid.map(catalogEntryToDefinition);
  } catch {
    return null;
  }
}

/**
 * Hardcoded catalog — used ONLY as local fallback.
 * The source of truth is the Houston flag `shadow_connectors_catalog`.
 *
 * NOTE: The backend (ghost-server/defaults/opencode.json) ships with an empty
 * "mcp" section — no pre-configured servers. Provisioning is done on-demand
 * by the frontend via provisionFromCatalog(). Keep this fallback aligned
 * with the remote Houston catalog.
 */
export const FALLBACK_CONNECTORS: ConnectorDefinition[] = [
  // ── Services ──────────────────────────────────────────
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Acesse Jira e Confluence diretamente do Shadow.",
    iconSvg: ATLASSIAN_ICON_SVG,
    tier: "official",
    mcpServerKey: "atlassian",
    category: "service",
    auth: { type: "oauth2" },
    mcpConfig: {
      type: "remote",
      url: "https://mcp.atlassian.com/v1/mcp",
    },
  },

  // ── Tools ───────────────────────────────────────
  {
    id: "playwright",
    name: "Navegador Web",
    description:
      "Permite ao agent navegar páginas, preencher formulários, tirar screenshots e interagir com sites.",
    iconSvg: BROWSER_ICON_SVG,
    tier: "official",
    mcpServerKey: "playwright",
    category: "tool",
    auth: { type: "none" },
    mcpConfig: {
      type: "stdio",
      command: "npx",
      args: ["--yes", "@playwright/mcp@0.0.68"],
    },
  },
];

/**
 * @deprecated Use FALLBACK_CONNECTORS. Kept for backward compatibility while
 * tests and components migrate to the catalog via Houston flag.
 */
export const OFFICIAL_CONNECTORS = FALLBACK_CONNECTORS;
