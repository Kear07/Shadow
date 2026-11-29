"use client";

import { useState, useMemo, useEffect, Suspense, lazy, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useChatStore } from "@/store/chatStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { GeneralTab } from "@/components/settings/GeneralTab";
import { ModelsProvidersTab } from "@/components/settings/ModelsProvidersTab";
import { MCPTab } from "@/components/settings/MCPTab";
import { ConnectorsTab } from "@/components/settings/ConnectorsTab";
import { SkillsTab } from "@/components/settings/SkillsTab";
import { SoulTab } from "@/components/settings/SoulTab";
import { MemoryTab } from "@/components/settings/MemoryTab";
import { AdvancedTab } from "@/components/settings/AdvancedTab";
import { PluginsTab } from "@/components/settings/PluginsTab";
import { RequirementsTab } from "@/components/settings/RequirementsTab";
import { AgentsTab } from "@/components/settings/AgentsTab";
import { ShortcutsTab } from "@/components/settings/ShortcutsTab";
import { QuickPromptsTab } from "@/components/settings/QuickPromptsTab";
import { HeartbeatTab } from "@/components/settings/HeartbeatTab";
import { BackupTab } from "@/components/settings/BackupTab";
import { useProviderStore } from "@/store/providerStore";
import {
  IconButton,
  SectionHeader,
  SettingsNavItem,
  Spinner,
} from "@/design-system";
import {
  Settings,
  Plug,
  Zap,
  Heart,
  Brain,
  Wrench,
  Shield,
  Lock,
  Cpu,
  Info,
  X,
  Puzzle,
  PackageCheck,
  Bot,
  Keyboard,
  MessageSquareQuote,
  Server,
  Activity,
  HardDrive,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  /** When provided, the dialog opens on this tab instead of "general". */
  initialTab?: string;
}

// ─── Tab structure: 4 categories, 8 tabs ─────────────────────

interface TabDef {
  id: string;
  label: string;
  Icon: LucideIcon;
}

interface CategoryDef {
  id: string;
  label: string;
  tabs: readonly TabDef[];
}

/**
 * New settings layout — 4 categories with section headers in the sidebar.
 *
 * APPEARANCE  → General (absorbed Sounds)
 * INTELLIGENCE → Models & Providers (fusion), Personality (ex-Soul), Memories
 * TOOLS → Skills, Plugins, MCP
 * SYSTEM → [dynamic provider tabs], Heartbeat, Requirements, Advanced
 */
const CATEGORIES: CategoryDef[] = [
  {
    id: "appearance",
    label: "Aparência",
    tabs: [
      { id: "general", label: "Geral", Icon: Settings },
      { id: "shortcuts", label: "Atalhos", Icon: Keyboard },
    ],
  },
  {
    id: "intelligence",
    label: "Inteligência",
    tabs: [
      { id: "models-providers", label: "Modelos & Providers", Icon: Cpu },
      { id: "personality", label: "Personalidade", Icon: Heart },
      { id: "memory", label: "Memórias", Icon: Brain },
      { id: "agents", label: "Agentes", Icon: Bot },
    ],
  },
  {
    id: "tools",
    label: "Ferramentas",
    tabs: [
      { id: "skills", label: "Skills", Icon: Zap },
      { id: "plugins", label: "Plugins", Icon: Puzzle },
      { id: "mcp", label: "MCP", Icon: Plug },
      { id: "connectors", label: "Conectores", Icon: Plug },
      { id: "quick-prompts", label: "Prompts", Icon: MessageSquareQuote },
    ],
  },
  {
    id: "system",
    label: "Sistema",
    tabs: [
      // Dynamic provider tabs are injected before these
      { id: "backup", label: "Backup", Icon: HardDrive },
      { id: "heartbeat", label: "Heartbeat", Icon: Activity },
      { id: "requirements", label: "Requisitos", Icon: PackageCheck },
      { id: "advanced", label: "Avançado", Icon: Wrench },
    ],
  },
];

/** Lucide icon map for dynamic provider tabs */
const ICON_MAP: Record<string, LucideIcon> = {
  Shield,
  Lock,
  Cpu,
  Info,
  Settings,
  Server,
  Wrench,
};

// ─── Tab → Component ────────────────────────────────────────────

/** Renders a fixed tab's content by id */
function FixedTabContent({ tabId, onClose }: Readonly<{ tabId: string; onClose?: () => void }>) {
  switch (tabId) {
    case "general":
      return <GeneralTab />;
    case "shortcuts":
      return <ShortcutsTab />;
    case "models-providers":
      return <ModelsProvidersTab />;
    case "personality":
      return <SoulTab />;
    case "memory":
      return <MemoryTab />;
    case "skills":
      return <SkillsTab />;
    case "plugins":
      return <PluginsTab />;
    case "mcp":
      return <MCPTab />;
    case "connectors":
      return <ConnectorsTab />;
    case "quick-prompts":
      return <QuickPromptsTab />;
    case "agents":
      return <AgentsTab onClose={onClose ?? (() => {})} />;
    case "backup":
      return <BackupTab />;
    case "heartbeat":
      return <HeartbeatTab />;
    case "requirements":
      return <RequirementsTab />;
    case "advanced":
      return <AdvancedTab />;
    default:
      return null;
  }
}

const FIXED_TAB_IDS = new Set(
  CATEGORIES.flatMap((c) => c.tabs.map((t) => t.id)),
);

/** Checks if a tab id is valid (fixed or in a list of dynamic provider tabs) */
export function isValidSettingsTab(
  tabId: string,
  providerTabIds: string[] = [],
): boolean {
  return FIXED_TAB_IDS.has(tabId) || providerTabIds.includes(tabId);
}

export { CATEGORIES, FIXED_TAB_IDS };

// ─── SettingsDialog ──────────────────────────────────────────────

/**
 * Shadow settings modal — Slack-style.
 *
 * Centered dialog with backdrop blur/dim, contained size.
 * Sidebar with 4 categories (section headers) and 8 fixed tabs.
 * Provider-specific tabs are injected into the SYSTEM category, before Requirements.
 */
export function SettingsDialog({ open, onClose, initialTab }: Readonly<SettingsDialogProps>) {
  const [activeTab, setActiveTab] = useState<string>(initialTab || "general");
  const settingsTab = useChatStore((s) => s.settingsTab);
  const bridge = useProviderStore((s) => s.bridge);

  // Feature flags — hide tabs for gradual rollout via Houston
  const showHeartbeat = useFlagsStore((s) => s.isEnabled(FLAGS.HEARTBEAT.key));
  const showConnectors = useFlagsStore((s) => s.isEnabled(FLAGS.CONNECTORS.key));
  const showBackup = useFlagsStore((s) => s.isEnabled(FLAGS.BACKUP.key));

  // Filter categories based on feature flags
  const filteredCategories = useMemo(() => {
    return CATEGORIES.map((cat) => ({
      ...cat,
      tabs: cat.tabs
        .filter((t) => showHeartbeat || t.id !== "heartbeat")
        .filter((t) => showBackup || t.id !== "backup")
        // When connectors active: hide MCP, show Connectors
        // When connectors inactive: hide Connectors, show MCP
        .filter((t) => showConnectors || t.id !== "connectors")
        .filter((t) => !showConnectors || t.id !== "mcp"),
    }));
  }, [showHeartbeat, showConnectors, showBackup]);

  // Sync activeTab when settingsTab changes (e.g. openSettings('agents'))
  useEffect(() => {
    if (open && settingsTab) {
      setActiveTab(settingsTab);
    }
  }, [open, settingsTab]);

  // Normalize activeTab based on connectors feature flag to keep gating consistent.
  // Prevents rendering ConnectorsTab when flag is off (e.g. via stale settingsTab/initialTab).
  useEffect(() => {
    if (!showConnectors && activeTab === "connectors") {
      setActiveTab("mcp");
    } else if (showConnectors && activeTab === "mcp") {
      setActiveTab("connectors");
    }
  }, [showConnectors, activeTab]);

  // Dynamic tabs from the active provider
  const providerTabs = useMemo(() => {
    if (!bridge) return [];
    return bridge.getSettingsTabs();
  }, [bridge]);

  // Lazy components for provider tabs
  const lazyProviderComponents = useMemo(() => {
    const map: Record<string, React.ComponentType> = {};
    for (const tab of providerTabs) {
      map[tab.id] = lazy(tab.component as () => Promise<{ default: React.ComponentType }>);
    }
    return map;
  }, [providerTabs]);

  useEscapeKey(onClose, open);

  // Sincroniza activeTab quando a prop initialTab muda (ex: aberto via auth error banner).
  useEffect(() => {
    if (initialTab && open) {
      setActiveTab(initialTab);
    }
  }, [initialTab, open]);

  // Fallback: if the active tab becomes invalid (e.g. provider tab removed), reset to "general"
  useEffect(() => {
    const isValid =
      FIXED_TAB_IDS.has(activeTab) ||
      providerTabs.some((t) => t.id === activeTab);
    if (!isValid) {
      setActiveTab("general");
    }
  }, [activeTab, providerTabs]);

  if (!open) return null;

  // Check if the active tab is a dynamic provider tab
  const isProviderTab = !FIXED_TAB_IDS.has(activeTab) && providerTabs.some((t) => t.id === activeTab);

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay animate-in fade-in duration-150"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      role="presentation"
    >
      {/* Modal container — fullscreen em telas pequenas, centralizado em telas grandes */}
      <div
        data-testid="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        className={cn(
          "relative flex flex-col bg-background border border-border shadow-2xl animate-in fade-in duration-150 overflow-hidden",
          // Tela pequena: fullscreen
          "w-full h-full rounded-none",
          // Tela grande: centralizado com tamanho contido
          "sm:w-[min(900px,92vw)] sm:h-[min(640px,85vh)] sm:rounded-xl",
        )}
      >
        {/* Header */}
        <div className="relative flex items-center justify-center px-4 h-9 border-b border-border shrink-0">
          <h2 id="settings-dialog-title" className="text-xs font-semibold text-foreground">Configurações</h2>
          <IconButton
            data-testid="settings-close-btn"
            size="sm"
            variant="ghost"
            onClick={onClose}
            aria-label="Fechar (Esc)"
            className="absolute right-3"
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        {/* Body: sidebar + content */}
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar navigation */}
          <nav className="w-44 border-r border-border py-2 flex flex-col gap-0.5 shrink-0 bg-muted/5 px-1.5 overflow-y-auto">
            {filteredCategories.map((category, catIdx) => (
              <div key={category.id} className={catIdx > 0 ? "mt-3" : ""}>
                <SectionHeader size="sm" className="px-2 mb-1">
                  {category.label}
                </SectionHeader>

                {category.tabs.map((tab) => {
                  const beforeTabs: ReactNode[] = [];
                  if (category.id === "system" && tab.id === "heartbeat") {
                    providerTabs.forEach((pt) => {
                      const PIcon = (pt.iconName ? ICON_MAP[pt.iconName] : null) ?? Shield;
                      beforeTabs.push(
                        <SettingsNavItem
                          key={pt.id}
                          label={pt.label}
                          icon={PIcon}
                          active={activeTab === pt.id}
                          onClick={() => setActiveTab(pt.id)}
                        />,
                      );
                    });
                  }

                  return (
                    <div key={tab.id}>
                      {beforeTabs}
                      <SettingsNavItem
                        data-testid={`settings-tab-${tab.id}`}
                        label={tab.label}
                        icon={tab.Icon}
                        active={activeTab === tab.id}
                        onClick={() => setActiveTab(tab.id)}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto py-4">
            <FixedTabContent tabId={activeTab} onClose={onClose} />

            {isProviderTab && (() => {
              const LazyComponent = lazyProviderComponents[activeTab];
              if (!LazyComponent) return null;
              return (
                <Suspense
                  fallback={
                    <div className="flex items-center justify-center h-32">
                      <Spinner size={20} />
                    </div>
                  }
                >
                  <LazyComponent />
                </Suspense>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
