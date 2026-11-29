import { type ReactNode } from "react";
import { Badge } from './Badge'
import { IconButton } from './IconButton'
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronRight } from "lucide-react";

export interface RegistryAvailableCardProps {
  icon: ReactNode;
  title: string;
  description?: string;
  version?: string;
  /** Additional badges after version (installed, hasScripts, etc.) */
  badges?: ReactNode;
  /** Metadata row below description (author, size, date) */
  metadata?: ReactNode;
  /** Action slot on the right (Install/Update/Installed) */
  action: ReactNode;
  /** Progress bar + text below the main row */
  progress?: ReactNode;
  /** Expandable details section (full description, tags, changelog) */
  details?: ReactNode;
  /** Show expand chevron */
  expandable?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  className?: string;
}

/**
 * Generic available/registry item card — shared by Skills and Plugins tabs.
 *
 * Layout: icon | title row + description + metadata | action
 * Optional: expand chevron, progress bar, details section.
 */
export function RegistryAvailableCard({
  icon,
  title,
  description,
  version,
  badges,
  metadata,
  action,
  progress,
  details,
  expandable = false,
  expanded = false,
  onToggleExpand,
  className,
}: Readonly<RegistryAvailableCardProps>) {
  return (
    <div className={cn("border rounded-lg border-border bg-card", className)}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        {/* Expand chevron */}
        {expandable && (
          <IconButton
            variant="ghost"
            size="xs"
            onClick={onToggleExpand}
            title="Ver detalhes"
            aria-label={expanded ? "Recolher detalhes" : "Ver detalhes"}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </IconButton>
        )}

        {/* Icon */}
        <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
          {icon}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium truncate">{title}</span>
            {version && (
              <Badge variant="outline" className="border-0 bg-muted text-muted-foreground px-1.5 py-0.5 text-xs">
                v{version}
              </Badge>
            )}
            {badges}
          </div>
          {description && (
            <p className="text-xs text-muted-foreground line-clamp-2">
              {description}
            </p>
          )}
          {metadata && (
            <div className="flex items-center gap-3 mt-1">{metadata}</div>
          )}
        </div>

        {/* Action */}
        <div className="shrink-0">{action}</div>
      </div>

      {/* Progress */}
      {progress && <div className="px-3 pb-2.5">{progress}</div>}

      {/* Expandable details */}
      {expandable && expanded && details && (
        <div className="border-t border-border px-3 py-3 space-y-2">
          {details}
        </div>
      )}
    </div>
  );
}
