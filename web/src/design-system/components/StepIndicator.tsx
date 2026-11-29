import { cn } from "@/lib/utils";

interface StepIndicatorProps {
  /** Step number */
  step: number;
  /** Label text */
  label: string;
  /** Subtitle text */
  subtitle?: string;
  className?: string;
}

/**
 * Step indicator — numbered circle + label + optional subtitle.
 *
 * Used in multi-section forms to indicate progress/sections.
 *
 * @example
 * <StepIndicator step={1} label="Identidade" subtitle="— como ele se apresenta" />
 * <StepIndicator step={2} label="Configuração" subtitle="— opcional" />
 */
export function StepIndicator({
  step,
  label,
  subtitle,
  className,
}: Readonly<StepIndicatorProps>) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
        <span className="text-xs font-bold text-primary">{step}</span>
      </div>
      <span className="text-sm font-medium text-foreground">{label}</span>
      {subtitle && (
        <span className="text-xs text-muted-foreground/50">{subtitle}</span>
      )}
    </div>
  );
}
