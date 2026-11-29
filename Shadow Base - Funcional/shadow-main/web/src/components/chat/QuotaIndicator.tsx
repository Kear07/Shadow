"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { useSettingsStore } from "@/store/settingsStore";
import { Gauge } from "lucide-react";
import { GHOST_URL } from "@/lib/ghost-url";

/**
 * QuotaIndicator — compact pill showing the remaining Copilot quota.
 *
 * Visible only when the active provider is `copilot-sdk` and `quotaUsage`
 * is available. Shows remaining percentage with adaptive colors.
 * Fetches quota via REST on mount and on session change.
 */
export function QuotaIndicator() {
  const quotaUsage = useChatStore((s) => s.quotaUsage);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const setQuotaUsage = useChatStore((s) => s.setQuotaUsage);
  const selectedModel = useSettingsStore((s) => s.selectedModel);
  const fetchedRef = useRef<string | null>(null);

  const isCopilotSDK = selectedModel?.startsWith("copilot-sdk/") ?? false;

  // Fetch quota from SDK on session change (only once per session, only for copilot-sdk)
  useEffect(() => {
    if (!isCopilotSDK || !activeSessionId || fetchedRef.current === activeSessionId) return;
    fetchedRef.current = activeSessionId;

    const controller = new AbortController();
    fetch(`${GHOST_URL}/sdk/quota`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!data || controller.signal.aborted) return;

        // Backend returns { snapshots: { "premium_requests": { ... }, ... } }.
        // Prefer "premium_requests", then "default", then first available.
        const snapshots = data.snapshots;
        if (!snapshots || typeof snapshots !== "object") return;

        const snap =
          snapshots["premium_requests"] ??
          snapshots["default"] ??
          Object.values(snapshots)[0];
        if (!snap) return;

        setQuotaUsage({
          usedRequests: snap.usedRequests ?? 0,
          remainingPct: snap.remainingPct ?? 100,
          resetDate: snap.resetDate ?? "",
          isUnlimited: false,
        });
      })
      .catch(() => {
        // SDK not available — silently ignore
      });

    return () => controller.abort();
  }, [activeSessionId, setQuotaUsage, isCopilotSDK]);

  if (!quotaUsage || quotaUsage.isUnlimited) return null;

  const remainingPct = Math.round(quotaUsage.remainingPct);

  const getColor = () => {
    if (remainingPct <= 10) return "text-destructive";
    if (remainingPct <= 25) return "text-warning";
    return "text-muted-foreground";
  };

  const formatResetDate = (iso: string) => {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    } catch {
      return iso;
    }
  };

  const resetLabel = quotaUsage.resetDate ? ` · reseta ${formatResetDate(quotaUsage.resetDate)}` : "";

  return (
    <span
      className={cn(
        "flex items-center gap-1 text-xs tabular-nums",
        "px-1 py-0.5 rounded-sm",
        getColor(),
      )}
      title={`Quota: ${remainingPct}% restante (${quotaUsage.usedRequests} requests usados${resetLabel})`}
    >
      <Gauge className="h-3 w-3 shrink-0" />
      <span className="font-medium">{remainingPct}%</span>
    </span>
  );
}
