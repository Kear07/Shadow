/**
 * Connectors — types for the product layer that abstracts external integrations.
 *
 * ConnectorDefinition = static catalog (what can be connected)
 * ConnectorWithState = definition + runtime state (derived from mcpStore)
 */

/** Connector category — defines UX and behavior */
export type ConnectorCategory = "service" | "tool" | "custom";

/** Connector connection status (mirrors MCPServer.status with fallback) */
export type ConnectorStatus =
  | "connected"
  | "disconnected"
  | "connecting"
  | "error"
  | "auth_required";

/**
 * MCP config embedded in the catalog.
 * When present, the frontend auto-provisions the MCP server
 * on first connect (no prior backend config required).
 */
export interface ConnectorMCPConfig {
  /** Transport type: remote (HTTP/SSE) or stdio (local subprocess) */
  type: "remote" | "stdio";
  /** MCP server URL (required when type === "remote") */
  url?: string;
  /** Command to start the server (required when type === "stdio") */
  command?: string;
  /** Additional command arguments (stdio only) */
  args?: string[];
  /** Environment variables */
  env?: Record<string, string>;
  /** HTTP headers (remote only) */
  headers?: Record<string, string>;
}

/** Static definition of an official connector — lives in the hardcoded catalog */
export interface ConnectorDefinition {
  /** Unique identifier (e.g. "atlassian") */
  id: string;
  /** User-friendly service name (e.g. "Atlassian") */
  name: string;
  /** Short description in Portuguese */
  description: string;
  /** Inline SVG logo as string */
  iconSvg: string;
  /** Trust tier — official (registry catalog) or custom (user-added) */
  tier: "official" | "custom";
  /** MCP server key in opencode.json (e.g. "atlassian") */
  mcpServerKey: string;
  /**
   * Connector category:
   * - "service": external SaaS integration (OAuth, user data)
   * - "tool": local tool/capability (no auth, runs on machine)
   */
  category: ConnectorCategory;
  /** Connector authentication type */
  auth: {
    type: "oauth2" | "pat" | "none";
  };
  /**
   * MCP config embedded in the catalog (optional).
   * When present, enables auto-provisioning on first connect.
   * When absent, depends on backend already having the config.
   */
  mcpConfig?: ConnectorMCPConfig;
}

/** Connector with runtime state — merge of ConnectorDefinition + mcpStore state */
export interface ConnectorWithState extends ConnectorDefinition {
  /** Current connection status */
  status: ConnectorStatus;
  /** Number of available tools (when connected) */
  toolCount?: number;
  /** List of tool names (when connected) */
  tools?: string[];
  /** Error message (when status === 'error') */
  errorMessage?: string;
  /** OAuth authentication URL (when status === 'auth_required') */
  authUrl?: string;
  /** MCP transport type: remote (HTTP/SSE) or stdio (local subprocess) */
  serverType?: "remote" | "stdio";
  /** Remote MCP server URL (remote only) */
  serverUrl?: string;
  /** Local MCP server command (stdio only) */
  serverCommand?: string;
  /** Server name reported by the MCP server on init */
  serverName?: string;
  /** Server version reported by the MCP server */
  serverVersion?: string;
  /** Whether this is a user-added MCP (not in official catalog) */
  isCustom?: boolean;
}
