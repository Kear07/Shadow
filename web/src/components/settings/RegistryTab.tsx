"use client";

import { type ReactNode, useState } from "react";
import {
  Badge,
  Button,
  EmptyState,
  SettingsPageLayout,
  Spinner,
} from "@/design-system";
import { Globe, Package, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// ── Public types ──────────────────────────────────────────────────────

export interface RegistryTabConfig {
  /** "Skills" or "Plugins" — used in header, search placeholder, empty states */
  label: string;
  /** Singular form used in empty states ("skill" / "plugin") */
  labelSingular: string;
  /** Feminine label? Controls "instalada" vs "instalado", "nenhuma" vs "nenhum" */
  feminine: boolean;
  /** Icon for the empty state on installed tab */
  emptyIcon: LucideIcon;
  /** Footer content slot */
  footer?: ReactNode;
}

export interface RegistryTabProps {
  config: RegistryTabConfig;

  // ── Header ──
  /** Extra action buttons rendered before Recarregar (GitHub, Create, Install ZIP, etc.) */
  headerActions?: ReactNode;
  /** Called when Recarregar is clicked */
  onRefresh: () => void;
  /** Shows spinner on Recarregar */
  isRefreshing: boolean;

  // ── Error ──
  error?: string | null;
  onDismissError?: () => void;

  // ── Counts (for tab badges) ──
  installedCount: number;
  availableCount: number;
  updatesCount: number;

  // ── Subtitle (rendered under header title) ──
  subtitle?: string;

  // ── Installed content ──
  isLoadingInstalled?: boolean;
  installedEmpty: boolean;
  /** The installed cards — fully controlled by parent */
  installedContent: ReactNode;
  /** Empty state description override for installed tab */
  installedEmptyDescription?: string;

  // ── Available content ──
  isLoadingAvailable?: boolean;
  availableEmpty: boolean;
  /** The available/registry cards — fully controlled by parent */
  availableContent: ReactNode;

  // ── Search ──
  searchQuery: string;
  onSearchChange: (query: string) => void;

  // ── Modals slot ──
  modals?: ReactNode;
}

/** Loading state shown while fetching items */
function LoadingPlaceholder({ label }: Readonly<{ label: string }>) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <Spinner size={24} className="mb-3" />
      <p className="text-xs text-muted-foreground">
        Carregando {label.toLowerCase()}...
      </p>
    </div>
  );
}

/**
 * RegistryTab — Shared layout shell for Skills and Plugins settings tabs.
 *
 * Provides: header, error banner, search, installed/available tabs, empty/loading states, footer.
 * Does NOT contain any business logic — all data and actions come from the parent.
 */
export function RegistryTab({
  config,
  headerActions,
  onRefresh,
  isRefreshing,
  error,
  onDismissError,
  installedCount,
  availableCount,
  updatesCount,
  subtitle,
  isLoadingInstalled,
  installedEmpty,
  installedContent,
  installedEmptyDescription,
  isLoadingAvailable,
  availableEmpty,
  availableContent,
  searchQuery,
  onSearchChange,
  modals,
}: Readonly<RegistryTabProps>) {
  const [activeTab, setActiveTab] = useState<"installed" | "available">(
    "installed"
  );
  const { label, labelSingular, feminine, emptyIcon, footer } = config;

  const genderSuffix = feminine ? "a" : "o";
  const nenhum = feminine ? "Nenhuma" : "Nenhum";

  function renderInstalledTab() {
    if (isLoadingInstalled && installedEmpty) return <LoadingPlaceholder label={label} />;
    if (installedEmpty) {
      return (
        <EmptyState
          icon={emptyIcon}
          title={
            searchQuery
              ? `${nenhum} ${labelSingular} encontrad${genderSuffix}`
              : `${nenhum} ${labelSingular} instalad${genderSuffix}`
          }
          description={
            searchQuery
              ? `Nenhum resultado para "${searchQuery}"`
              : installedEmptyDescription ?? `Instale via "Disponíveis" para começar`
          }
        />
      );
    }
    return <div className="space-y-2">{installedContent}</div>;
  }

  function renderAvailableTab() {
    if (isLoadingAvailable && availableEmpty) return <LoadingPlaceholder label={label} />;
    if (availableEmpty) {
      return (
        <EmptyState
          icon={Globe}
          title={
            searchQuery
              ? `${nenhum} ${labelSingular} encontrad${genderSuffix}`
              : `${nenhum} ${labelSingular} disponível no momento`
          }
          description={
            searchQuery
              ? `Nenhum resultado para "${searchQuery}"`
              : `${label} publicad${genderSuffix}s aparecerão aqui`
          }
        />
      );
    }
    return <div className="space-y-2">{availableContent}</div>;
  }

  return (
    <SettingsPageLayout
      maxWidth="2xl"
      title={label}
      subtitle={subtitle}
      error={error}
      onDismissError={onDismissError}
      searchQuery={searchQuery}
      onSearchChange={(v) => onSearchChange(v)}
      onSearchClear={() => onSearchChange("")}
      searchPlaceholder={`Buscar ${label.toLowerCase()}...`}
      headerActions={
        <>
          {headerActions}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onRefresh();
            }}
            disabled={isRefreshing}
            className="gap-1.5"
          >
            <RefreshCw
              className={isRefreshing ? "h-3 w-3 animate-spin" : "h-3 w-3"}
            />
            Recarregar
          </Button>
        </>
      }
      tabs={[
        {
          id: "installed",
          label: feminine ? "Instaladas" : "Instalados",
          icon: <Package className="h-3 w-3" />,
          badge: (
            <>
              {installedCount > 0 && (
                <Badge variant="muted" className="text-xs">
                  {installedCount}
                </Badge>
              )}
              {updatesCount > 0 && (
                <Badge variant="default" className="text-xs">
                  {updatesCount} {updatesCount === 1 ? "update" : "updates"}
                </Badge>
              )}
            </>
          ),
        },
        {
          id: "available",
          label: "Disponíveis",
          icon: <Globe className="h-3 w-3" />,
          badge:
            availableCount > 0 ? (
              <Badge variant="default" className="text-xs">
                {availableCount}
              </Badge>
            ) : undefined,
        },
      ]}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as "installed" | "available")}
    >
      {/* Tab content */}
      {activeTab === "installed" ? (
        renderInstalledTab()
      ) : (
        renderAvailableTab()
      )}

      {/* Footer */}
      {footer && (
        <div className="mt-6 pt-3 border-t border-border">{footer}</div>
      )}

      {/* Modals slot */}
      {modals}
    </SettingsPageLayout>
  );
}

// ── Shared helpers ──────────────────────────────────────────────────

/** Toggle an id in a Set (immutable). Used by both SkillsTab and PluginsTab. */
export function toggleSetItem(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function formatSize(bytes: number): string {
  if (bytes < 0) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}
