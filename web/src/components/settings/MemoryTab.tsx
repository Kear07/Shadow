"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  Trash2,
  Calendar,
  RefreshCw,
  Database,
  Lightbulb,
  Heart,
  Eye,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
} from "lucide-react";
import { GHOST_URL } from "@/lib/ghost-url";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  IconButton,
  SearchInput,
  SettingsPageLayout,
  Spinner,
  Divider,
  Tooltip,
} from "@/design-system";

// ─── Tipos locais (espelham o modelo do ghost-server) ─────────────────

/** Tipos de memória suportados pelo ghost-server */
type WolfMemoryType = "fact" | "decision" | "preference" | "observation";

/** Memória retornada pela API do ghost-server */
interface WolfMemory {
  id: string;
  type: WolfMemoryType;
  content: string;
  /** Tags separadas por vírgula (string, não array) */
  tags: string;
  /** ID da sessão de origem (opcional) */
  sessionID?: string;
  /** Timestamp Unix em milissegundos */
  createdAt: number;
}

/** Resposta paginada da API */
interface MemoryPage {
  items: WolfMemory[];
  total: number;
  offset: number;
  limit: number;
}

/** Contagem de memórias por tipo */
type TypeCounts = Record<string, number> & { total: number };

/** Formato de exportação */
interface MemoryExport {
  version: number;
  exportedAt: string;
  count: number;
  memories: WolfMemory[];
}

// ─── Config de tipos para UI ─────────────────────────────────────────

const TYPE_CONFIG: Record<
  WolfMemoryType,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  fact: { label: "Fato", icon: CheckCircle2, color: "text-primary" },
  decision: { label: "Decisão", icon: Lightbulb, color: "text-warning" },
  preference: { label: "Preferência", icon: Heart, color: "text-accent" },
  observation: { label: "Observação", icon: Eye, color: "text-info" },
};

const PAGE_SIZE = 15;

// ─── Funções auxiliares ──────────────────────────────────────────────

function formatDate(unixMs: number): string {
  const date = new Date(unixMs);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "agora";
  if (diffMins < 60) return `${diffMins}min atrás`;
  if (diffHours < 24) return `${diffHours}h atrás`;
  if (diffDays < 7) return `${diffDays}d atrás`;
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

/** Parseia tags de string separada por vírgula para array */
function parseTags(tags: string): string[] {
  if (!tags) return [];
  return tags.split(",").map((t) => t.trim()).filter(Boolean);
}

// ─── API client para ghost-server /memory ─────────────────────────────

async function fetchMemoriesPage(
  type?: WolfMemoryType,
  limit = PAGE_SIZE,
  offset = 0,
): Promise<MemoryPage> {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  const res = await fetch(`${GHOST_URL}/memory?${params}`);
  if (!res.ok) throw new Error(`GET /memory falhou: ${res.status}`);
  return res.json();
}

async function searchMemoriesPage(
  query: string,
  type?: WolfMemoryType,
  limit = PAGE_SIZE,
  offset = 0,
): Promise<MemoryPage> {
  const params = new URLSearchParams({ q: query });
  if (type) params.set("type", type);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  const res = await fetch(`${GHOST_URL}/memory/search?${params}`);
  if (!res.ok) throw new Error(`GET /memory/search falhou: ${res.status}`);
  return res.json();
}

async function fetchTypeCounts(): Promise<TypeCounts> {
  const res = await fetch(`${GHOST_URL}/memory/types`);
  if (!res.ok) throw new Error(`GET /memory/types falhou: ${res.status}`);
  const data = (await res.json()) as { types: Record<string, number>; total: number };
  return { ...data.types, total: data.total };
}

async function deleteMemoryApi(id: string): Promise<boolean> {
  const res = await fetch(`${GHOST_URL}/memory/${id}`, { method: "DELETE" });
  return res.ok;
}

async function deleteAllMemoriesApi(): Promise<boolean> {
  const res = await fetch(`${GHOST_URL}/memory`, { method: "DELETE" });
  return res.ok;
}

async function exportMemoriesApi(): Promise<MemoryExport> {
  const res = await fetch(`${GHOST_URL}/memory/export`);
  if (!res.ok) throw new Error(`GET /memory/export falhou: ${res.status}`);
  return res.json();
}

async function importMemoriesApi(memories: WolfMemory[]): Promise<{ imported: number; total: number }> {
  const res = await fetch(`${GHOST_URL}/memory/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memories }),
  });
  if (!res.ok) throw new Error(`POST /memory/import falhou: ${res.status}`);
  return res.json();
}

// ─── Componente principal ────────────────────────────────────────────

/**
 * Tab Memórias — Consulta, exclusão, exportação e importação de memórias.
 *
 * O ghost-server gerencia a criação de memórias automaticamente via LLM tools.
 * Este componente lista, busca, pagina, exporta, importa e remove memórias.
 */
export function MemoryTab() {
  const [memories, setMemories] = useState<WolfMemory[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [typeCounts, setTypeCounts] = useState<TypeCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<WolfMemoryType | "all">("all");
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Limpar timers no unmount
  useEffect(() => {
    return () => {
      if (importTimerRef.current) clearTimeout(importTimerRef.current);
    };
  }, []);

  // Busca memórias (com ou sem query de busca)
  const loadMemories = useCallback(async (query: string, type?: WolfMemoryType, page = 0) => {
    setLoading(true);
    setError(null);
    try {
      const offset = page * PAGE_SIZE;
      const [pageData, counts] = await Promise.all([
        query
          ? searchMemoriesPage(query, type, PAGE_SIZE, offset)
          : fetchMemoriesPage(type, PAGE_SIZE, offset),
        fetchTypeCounts(),
      ]);
      setMemories(pageData.items ?? []);
      setTotal(pageData.total);
      setTypeCounts(counts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao carregar memórias";
      setError(msg);
      setMemories([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, []);

  // Carrega na montagem
  useEffect(() => {
    void loadMemories("");
  }, [loadMemories]);

  // Debounce para busca por texto — reseta pra página 0
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const type = filterType === "all" ? undefined : filterType;
      setCurrentPage(0);
      void loadMemories(searchQuery, type, 0);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchQuery, filterType, loadMemories]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 0 || newPage >= totalPages) return;
    setCurrentPage(newPage);
    const type = filterType === "all" ? undefined : filterType;
    void loadMemories(searchQuery, type, newPage);
  };

  const handleDelete = async (id: string) => {
    const ok = await deleteMemoryApi(id);
    if (ok) {
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setTotal((prev) => {
        const newTotal = Math.max(0, prev - 1);
        // Ajustar página se estiver além do novo total
        const newTotalPages = Math.max(1, Math.ceil(newTotal / PAGE_SIZE));
        if (currentPage >= newTotalPages) {
          const validPage = Math.max(0, newTotalPages - 1);
          setCurrentPage(validPage);
          const type = filterType === "all" ? undefined : filterType;
          void loadMemories(searchQuery, type, validPage);
        }
        return newTotal;
      });
      // Atualizar contagens
      void fetchTypeCounts().then(setTypeCounts).catch(() => {});
    }
  };

  const handleClearAll = async () => {
    const ok = await deleteAllMemoriesApi();
    if (ok) {
      setMemories([]);
      setTotal(0);
      setCurrentPage(0);
      setTypeCounts(null);
      setConfirmClearAll(false);
    }
  };

  const handleExport = async () => {
    try {
      const data = await exportMemoriesApi();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const date = new Date().toISOString().slice(0, 10);
      a.download = `shadow-memories-${date}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Erro ao exportar memórias");
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text) as MemoryExport;

      if (!data.memories || !Array.isArray(data.memories)) {
        setError("Arquivo inválido: campo 'memories' não encontrado");
        return;
      }

      setImportStatus(`Importando ${data.memories.length} memórias...`);
      const result = await importMemoriesApi(data.memories);
      setImportStatus(`${result.imported} memórias importadas de ${result.total}`);

      // Recarregar dados
      const type = filterType === "all" ? undefined : filterType;
      setCurrentPage(0);
      void loadMemories(searchQuery, type, 0);

      // Limpar status após 3s (com cleanup no unmount)
      if (importTimerRef.current) clearTimeout(importTimerRef.current);
      importTimerRef.current = setTimeout(() => setImportStatus(null), 3000);
    } catch {
      setError("Erro ao importar: arquivo JSON inválido");
    } finally {
      // Resetar input pra permitir reimportação do mesmo arquivo
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const totalCount = typeCounts?.total ?? total;

  return (
    <SettingsPageLayout
      title="Memórias"
      subtitle={`Shadow — ${totalCount} ${totalCount === 1 ? "memória" : "memórias"}`}
      error={error}
      onDismissError={() => setError(null)}
      headerActions={
        <div className="flex items-center gap-1">
          <Tooltip content="Exportar memórias">
            <IconButton size="sm" variant="ghost" onClick={handleExport}>
              <Download className="h-3 w-3" />
            </IconButton>
          </Tooltip>
          <Tooltip content="Importar memórias">
            <IconButton size="sm" variant="ghost" onClick={handleImportClick}>
              <Upload className="h-3 w-3" />
            </IconButton>
          </Tooltip>
          {/* ds-guardrail-ignore — hidden file input */}
          <input ref={fileInputRef} type="file" accept=".json" onChange={(e) => void handleImportFile(e)} className="hidden" />
          <Tooltip content="Atualizar">
            <IconButton size="sm" variant="ghost" onClick={() => { const type = filterType === "all" ? undefined : filterType; void loadMemories(searchQuery, type, currentPage); }}>
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            </IconButton>
          </Tooltip>
        </div>
      }
    >

      {/* Nota informativa */}
      <p className="text-xs text-muted-foreground/70">
        Memórias são criadas automaticamente pelo ghost-server durante conversas.
        Aqui você pode consultar, exportar, importar e excluir memórias.
      </p>

      {/* Status de importação */}
      {importStatus && (
        <div className="px-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/10 border border-primary/20">
            <Upload className="h-3.5 w-3.5 text-primary shrink-0" />
            <p className="text-xs text-primary">{importStatus}</p>
          </div>
        </div>
      )}

      {/* Erro de conexão */}
      {error && (
        <div className="px-3">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {/* Busca */}
      <div className="px-3">
        <SearchInput
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          placeholder="Buscar memórias..."
        />
      </div>

      {/* Filtros por tipo */}
      <div className="px-3 flex flex-wrap gap-1">
        <Button
          size="sm"
          variant={filterType === "all" ? "default" : "ghost"}
          onClick={() => setFilterType("all")}
          className="text-xs h-6 px-2 rounded-full"
        >
          Todos ({typeCounts?.total ?? 0})
        </Button>
        {(Object.keys(TYPE_CONFIG) as WolfMemoryType[]).map((type) => {
          const cfg = TYPE_CONFIG[type];
          const count = typeCounts?.[type] ?? 0;
          return (
            <Button
              key={type}
              size="sm"
              variant={filterType === type ? "default" : "ghost"}
              onClick={() => setFilterType(type)}
              className="text-xs h-6 px-2 rounded-full"
            >
              {cfg.label} ({count})
            </Button>
          );
        })}
      </div>

      {/* Lista de memórias */}
      <div className="space-y-1.5 px-1">
        {/* Estado de carregamento inicial */}
        {loading && memories.length === 0 && !error && (
          <div className="flex items-center justify-center py-6 text-muted-foreground gap-2">
            <Spinner size={20} />
            <span className="text-xs">Carregando memórias...</span>
          </div>
        )}

        {/* Estado vazio */}
        {!loading && !error && memories.length === 0 && (
          <EmptyState
            icon={Calendar}
            title="Nenhuma memória encontrada"
            description={
              searchQuery
                ? "Tente outro termo de busca"
                : "Memórias serão criadas automaticamente durante conversas"
            }
          />
        )}

        {memories.map((memory) => {
          const cfg = TYPE_CONFIG[memory.type] ?? TYPE_CONFIG.observation;
          const Icon = cfg.icon;
          const tags = parseTags(memory.tags);

          return (
            <div
              key={memory.id}
              className="flex items-start gap-2.5 px-3 py-2 rounded-lg border bg-card/30 border-border/50 group"
            >
              <Icon className={cn("h-4 w-4 mt-0.5 shrink-0", cfg.color)} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs px-1 py-0 shrink-0">
                    {cfg.label}
                  </Badge>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatDate(memory.createdAt)}
                  </span>
                </div>
                <p className="text-xs text-foreground mt-0.5 line-clamp-3">
                  {memory.content}
                </p>
                {tags.length > 0 && (
                  <div className="flex gap-0.5 mt-1">
                    {tags.slice(0, 4).map((tag) => (
                      <Badge key={tag} variant="outline" className="text-xs px-1 py-0">
                        {tag}
                      </Badge>
                    ))}
                    {tags.length > 4 && (
                      <span className="text-xs text-muted-foreground">
                        +{tags.length - 4}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Botão de exclusão (visível no hover) */}
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-fast shrink-0">
                <Tooltip content="Remover permanentemente">
                  <IconButton
                    size="xs"
                    variant="destructive"
                    onClick={() => void handleDelete(memory.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </IconButton>
                </Tooltip>
              </div>
            </div>
          );
        })}
      </div>

      {/* Paginação */}
      {total > PAGE_SIZE && (
        <div className="px-3 flex items-center justify-center gap-2">
          <Tooltip content="Página anterior">
            <IconButton
              size="sm"
              variant="ghost"
              onClick={() => handlePageChange(currentPage - 1)}
              disabled={currentPage === 0}
            >
              <ChevronLeft className="h-4 w-4" />
            </IconButton>
          </Tooltip>
          <span className="text-xs text-muted-foreground tabular-nums">
            {currentPage + 1} / {totalPages}
          </span>
          <Tooltip content="Próxima página">
            <IconButton
              size="sm"
              variant="ghost"
              onClick={() => handlePageChange(currentPage + 1)}
              disabled={currentPage >= totalPages - 1}
            >
              <ChevronRight className="h-4 w-4" />
            </IconButton>
          </Tooltip>
        </div>
      )}

      {/* Rodapé com ação de limpar tudo */}
      {memories.length > 0 && (
        <>
          <Divider />
          <div className="px-3 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {memories.length} de {total}{" "}
              {total === 1 ? "memória" : "memórias"}
            </span>
            <div className="flex gap-2">
              {confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-destructive">Tem certeza?</span>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => void handleClearAll()}
                    className="text-xs h-6 px-2"
                  >
                    Sim, apagar tudo
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmClearAll(false)}
                    className="text-xs h-6 px-2"
                  >
                    Cancelar
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmClearAll(true)}
                  className="text-xs h-6 px-2 text-destructive hover:text-destructive"
                >
                  Limpar todas
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </SettingsPageLayout>
  );
}
