import { cn } from "@/lib/utils";
import { Info } from "lucide-react";
import type { ReactNode } from "react";

interface InfoHintProps {
  /** Hint content — string or rich ReactNode */
  children: ReactNode;
  /** Visual variant. Default: "info" */
  variant?: "info" | "warning" | "muted";
  className?: string;
}

const variantStyles = {
  info: "bg-info/5 border-info/10",
  warning: "bg-warning/5 border-warning/10",
  muted: "bg-muted/30 border-border/30",
} as const;

const iconStyles = {
  info: "text-info",
  warning: "text-warning",
  muted: "text-muted-foreground/50",
} as const;

/**
 * InfoHint — contextual hint box with icon.
 *
 * Use for onboarding hints, contextual tips, and inline help messages
 * that appear conditionally (e.g. when a section is empty).
 *
 * @example
 * <InfoHint>
 *   Preencha pelo menos o objetivo — os outros são opcionais.
 * </InfoHint>
 *
 * <InfoHint variant="warning">
 *   Essa ação não pode ser desfeita.
 * </InfoHint>
 */
export function InfoHint({
  children,
  variant = "info",
  className,
}: Readonly<InfoHintProps>) {
  return (
    <div
      className={cn(
        "flex gap-2.5 p-2.5 rounded-lg border",
        variantStyles[variant],
        className,
      )}
    >
      <Info
        className={cn("h-3.5 w-3.5 shrink-0 mt-0.5", iconStyles[variant])}
      />
      <div className="text-sm text-muted-foreground leading-relaxed">
        {children}
      </div>
    </div>
  );
}
