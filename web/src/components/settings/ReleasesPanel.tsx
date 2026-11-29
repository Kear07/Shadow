"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  SegmentedControl,
  Spinner,
} from "@/design-system";
import { MarkdownLazy } from "@/components/MarkdownLazy";
import type { ElectronWindow } from "@/store/settingsStore";
import type { ReleaseVersion, ReleasesData } from "@shadow/shared";
import {
  Package,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Shield,
  Download,
  FileText,
  ExternalLink,
  Check,
  Clock,
  X,
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────

type ChannelFilter = "all" | "stable" | "alpha";

interface ReleasesPanelProps {
  open: boolean;
  onClose: () => void;
  currentVersion: string;
  isAlphaChannel: boolean;
}

// ─── S3 URL helper ───────────────────────────────────────────────────

const GITHUB_RELEASES_BASE = "https://github.com/Kear07/shadow/releases/download";

function getDownloadUrl(relativePath: string | null | undefined, _isAlpha: boolean): string | null {
  if (!relativePath) return null;
  // relativePath is expected to be "version/filename" (e.g. "v0.0.14/Shadow-0.0.14-arm64.dmg")
  return `${GITHUB_RELEASES_BASE}/${relativePath}`;
}

// ─── Helpers ─────────────────────────────────────────────────────────

/** Formata data "2026-03-09" para "9 mar 2026" */
function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return dateStr;
  }
}

/** Detecta a plataforma atual */
function getCurrentPlatformKey(): string {
  const api = typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null;
  const platform = api?.platform || "darwin";
  const arch = api?.arch || "arm64";
  if (platform === "win32") return arch === "arm64" ? "win-arm64" : "win-x64";
  // macOS — usar arch do Electron se disponível, senão fallback via user agent
  if (arch === "x64") return "mac-x64";
  if (typeof navigator !== "undefined" && /Intel/.test(navigator.userAgent)) return "mac-x64";
  return "mac-arm64";
}

// ─── Main Component ──────────────────────────────────────────────────

export function ReleasesPanel({ open, onClose, currentVersion, isAlphaChannel }: Readonly<ReleasesPanelProps>) {
  const [releases, setReleases] = useState<ReleaseVersion[]>([]);
  const [latestStable, setLatestStable] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChannelFilter>("all");
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const [loadingNotes, setLoadingNotes] = useState<string | null>(null);
  const [notesCache, setNotesCache] = useState<Record<string, string | null>>({});
  const fetchedRef = useRef(false);

  const api = typeof window !== "undefined"
    ? (window as ElectronWindow).electronAPI
    : null;

  const platformKey = useMemo(() => getCurrentPlatformKey(), []);

  // ─── Fetch releases on open ───────────────────────────────────────

  const fetchReleases = useCallback(async () => {
    if (!api?.fetchReleases) {
      setError("API de releases não disponível");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await api.fetchReleases() as ReleasesData;
      setReleases(data.versions || []);
      setLatestStable(data.latest || "");
    } catch (err) {
      setError("Falha ao buscar releases");
      console.error("[ReleasesPanel]", err);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (open && !fetchedRef.current) {
      fetchedRef.current = true;
      void fetchReleases();
    }
    if (!open) {
      fetchedRef.current = false;
    }
  }, [open, fetchReleases]);

  // ─── Filter releases ──────────────────────────────────────────────

  const filteredReleases = useMemo(() => {
    if (filter === "all") return releases;
    if (filter === "alpha") return releases.filter((r) => r.isAlpha || r.version.includes("-alpha"));
    return releases.filter((r) => !r.isAlpha && !r.version.includes("-alpha"));
  }, [releases, filter]);

  // ─── Expand/collapse release notes ────────────────────────────────

  const handleToggleExpand = useCallback(async (version: string) => {
    if (expandedVersion === version) {
      setExpandedVersion(null);
      return;
    }

    setExpandedVersion(version);

    // Fetch release notes if not cached
    if (!(version in notesCache) && api?.fetchReleaseNotesForVersion) {
      setLoadingNotes(version);
      try {
        const notes = await api.fetchReleaseNotesForVersion(version);
        setNotesCache((prev) => ({ ...prev, [version]: notes }));
      } catch {
        setNotesCache((prev) => ({ ...prev, [version]: null }));
      } finally {
        setLoadingNotes(null);
      }
    }
  }, [expandedVersion, notesCache, api]);

  // ─── Download handler ─────────────────────────────────────────────

  const handleDownload = useCallback((release: ReleaseVersion) => {
    const isAlpha = release.isAlpha || release.version.includes("-alpha");
    const files = release.files[platformKey as keyof typeof release.files];
    if (!files) return;

    // Prefer dmg on Mac, exe on Windows
    const file = platformKey.startsWith("mac")
      ? (files.dmg || files.zip)
      : files.exe;

    const url = getDownloadUrl(file, isAlpha);
    if (url) {
      window.open(url, "_blank");
    }
  }, [platformKey]);

  // ─── Stats ────────────────────────────────────────────────────────

  const stableCount = useMemo(() => releases.filter((r) => !r.isAlpha && !r.version.includes("-alpha")).length, [releases]);
  const alphaCount = useMemo(() => releases.filter((r) => r.isAlpha || r.version.includes("-alpha")).length, [releases]);

  // ─── Render ───────────────────────────────────────────────────────

  return (
    <Dialog open={open} onClose={onClose} title="Versões disponíveis" size="lg" fullBody>
      <div className="flex flex-col max-h-[70vh]">
        {/* Header with stats + filters */}
        <div className="px-4 py-3 border-b border-border/50 space-y-3">
          {/* Current version badge */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Versão instalada:</span>
            <Badge
              variant={currentVersion.includes("-alpha") ? "warning" : "success"}
              className="gap-1 font-semibold"
            >
              {currentVersion.includes("-alpha") ? (
                <FlaskConical className="h-3 w-3" />
              ) : (
                <Shield className="h-3 w-3" />
              )}
              v{currentVersion}
            </Badge>
            {isAlphaChannel && !currentVersion.includes("-alpha") && (
              <Badge variant="warning" className="text-xs">Canal alpha ativo</Badge>
            )}
          </div>

          {/* Filter tabs */}
          <SegmentedControl
            size="sm"
            value={filter}
            onChange={(v) => setFilter(v as ChannelFilter)}
            options={[
              { value: "all", label: "Todas", badge: <span className="opacity-60">{releases.length}</span> },
              { value: "stable", label: "Stable", badge: <span className="opacity-60">{stableCount}</span> },
              { value: "alpha", label: "Alpha", badge: <span className="opacity-60">{alphaCount}</span> },
            ]}
          />
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
              <Spinner size={16} />
              <span className="text-xs">Carregando releases...</span>
            </div>
          )}
          {!loading && error && (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
              <X className="h-5 w-5 text-destructive" />
              <span className="text-xs">{error}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchReleases}
                className="text-info"
              >
                Tentar novamente
              </Button>
            </div>
          )}
          {!loading && !error && (
            <ReleasesList
              releases={filteredReleases}
              currentVersion={currentVersion}
              latestStable={latestStable}
              expandedVersion={expandedVersion}
              notesCache={notesCache}
              loadingNotes={loadingNotes}
              platformKey={platformKey}
              onToggleExpand={handleToggleExpand}
              onDownload={handleDownload}
            />
          )}
        </div>
      </div>
    </Dialog>
  );
}

// ─── Extracted list component ────────────────────────────────────────

function ReleasesList({ releases, currentVersion, latestStable, expandedVersion, notesCache, loadingNotes, platformKey, onToggleExpand, onDownload }: Readonly<{
  releases: ReleaseVersion[];
  currentVersion: string; latestStable: string;
  expandedVersion: string | null; notesCache: Record<string, string | null>;
  loadingNotes: string | null; platformKey: string;
  onToggleExpand: (v: string) => void; onDownload: (r: ReleaseVersion) => void;
}>) {
  if (releases.length === 0) {
    return <EmptyState icon={Package} title="Nenhuma versão encontrada" />;
  }

  return (
    <div className="divide-y divide-border/30">
      {releases.map((release) => {
        const isAlpha = release.isAlpha || release.version.includes("-alpha");
        const isCurrent = release.version === currentVersion;
        const isLatestStable = release.version === latestStable;
        const isExpanded = expandedVersion === release.version;
        const notes = notesCache[release.version];
        const isLoadingNotes = loadingNotes === release.version;
        const files = release.files[platformKey as keyof typeof release.files];
        const hasDownload = files && (files.dmg || files.zip || files.exe);

        return (
          <div key={release.version} className={cn(
            "transition-colors duration-fast",
            isCurrent && "bg-foreground/[0.03]",
          )}>
            {/* Release row */}
            <div className="flex items-center gap-3 px-4 py-2.5">
              <IconButton
                size="xs"
                variant="muted"
                onClick={() => onToggleExpand(release.version)}
                aria-label={isExpanded ? "Recolher" : "Expandir"}
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </IconButton>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    "inline-flex items-center gap-1 text-xs font-semibold",
                    isCurrent ? "text-foreground" : "text-foreground/80",
                  )}>
                    <Package className="h-3.5 w-3.5" />
                    v{release.version}
                  </span>
                  {isCurrent && (
                    <Badge variant="info" className="text-xs gap-0.5">
                      <Check className="h-2.5 w-2.5" />
                      Instalada
                    </Badge>
                  )}
                  {isLatestStable && !isAlpha && (
                    <Badge variant="success" className="text-xs">Latest</Badge>
                  )}
                  {isAlpha && (
                    <Badge variant="warning" className="text-xs gap-0.5">
                      <FlaskConical className="h-2.5 w-2.5" />
                      Alpha
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <Clock className="h-2.5 w-2.5 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">{formatDate(release.date)}</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasDownload && !isCurrent && (
                  <Button variant="secondary" size="sm" onClick={() => onDownload(release)} className="gap-1" title="Baixar instalador">
                    <Download className="h-3 w-3" />
                    Download
                  </Button>
                )}
              </div>
            </div>

            {isExpanded && (
              <div className="px-4 pb-3 pl-10">
                <div className="rounded-lg bg-muted/10 border border-border/40 p-3">
                  <ReleaseNotesContent loading={isLoadingNotes} notes={notes} />
                  {files && (
                    <div className="flex items-center gap-3 mt-3 pt-3 border-t border-border/30">
                      <span className="text-xs text-muted-foreground">Downloads:</span>
                      {files.dmg && (
                        <a href={getDownloadUrl(files.dmg, isAlpha) || "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-info hover:underline">
                          <ExternalLink className="h-2.5 w-2.5" />.dmg
                        </a>
                      )}
                      {files.zip && (
                        <a href={getDownloadUrl(files.zip, isAlpha) || "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-info hover:underline">
                          <ExternalLink className="h-2.5 w-2.5" />.zip
                        </a>
                      )}
                      {files.exe && (
                        <a href={getDownloadUrl(files.exe, isAlpha) || "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-info hover:underline">
                          <ExternalLink className="h-2.5 w-2.5" />.exe
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Release notes content — loading/content/empty */
function ReleaseNotesContent({ loading, notes }: Readonly<{ loading: boolean; notes: string | null | undefined }>) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 py-4 text-muted-foreground justify-center">
        <Spinner size={14} />
        <span className="text-xs">Carregando changelog...</span>
      </div>
    );
  }
  if (notes) {
    return (
      <div className="prose-sm max-w-none">
        <MarkdownLazy content={notes} className="text-xs" />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 py-4 text-muted-foreground justify-center">
      <FileText className="h-3.5 w-3.5" />
      <span className="text-xs">Changelog não disponível para esta versão</span>
    </div>
  );
}
