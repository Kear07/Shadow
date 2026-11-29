import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { Badge, IconButton, Tooltip, Spinner } from "@/design-system";
import { PluginButtons } from "@/components/plugins/PluginButtons";
import { WifiOff, Search } from "lucide-react";

interface ChatHeaderProps {
  onToggleSearch: () => void;
}

/**
 * App title bar — logo, connection status, search + plugin shortcuts.
 *
 * DS contract:
 * - Height: h-[38px]
 * - Background: bg-background, border-b border-border
 * - Icons: h-3.5 w-3.5 (14px), strokeWidth 1.75
 */
export function ChatHeader({ onToggleSearch }: Readonly<ChatHeaderProps>) {
  const providerReady = useChatStore((s) => s.providerReady);
  const providerError = useChatStore((s) => s.providerError);

  return (
    <div
      className={cn(
        "flex items-center justify-between h-[38px]",
        "border-b border-border bg-background",
        "shrink-0 relative z-50 px-4",
      )}
    >
      {/* ─── Left: logo ─── */}
      <div className="flex items-center h-full">
        <img
          src="/shadow-logo.svg"
          alt="Shadow"
          className="h-3.5 opacity-60 hover:opacity-80 transition-opacity duration-fast"
          draggable={false}
        />
      </div>

      {/* ─── Center: connection status ─── */}
      <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 h-full">
        {!providerReady && providerError && (
          <Badge
            variant={
              providerError.startsWith("Aguardando") ? "warning" : "destructive"
            }
            className="text-xs gap-1"
          >
            {providerError.startsWith("Aguardando") ||
            providerError.startsWith("Conectando") ? (
              <Spinner size={10} />
            ) : (
              <WifiOff className="h-2.5 w-2.5" />
            )}
            {providerError.startsWith("Aguardando") ||
            providerError.startsWith("Conectando")
              ? "Conectando..."
              : "Offline"}
          </Badge>
        )}
      </div>

      {/* ─── Right: actions ─── */}
      <div className="flex items-center gap-0.5 h-full">
        <Tooltip content="Buscar (Ctrl+F)" side="bottom">
          <IconButton onClick={onToggleSearch} size="sm" aria-label="Buscar">
            <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
          </IconButton>
        </Tooltip>

        <PluginButtons />
      </div>
    </div>
  );
}
