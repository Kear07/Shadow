import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface StatusCircleProps {
  /** Icon or text inside the circle */
  children: ReactNode;
  /** Color variant */
  variant?: "primary" | "success" | "warning" | "destructive" | "muted";
  /** Size preset. Default: "md" */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const variantStyles = {
  primary: "bg-primary/15 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  destructive: "bg-destructive/15 text-destructive",
  muted: "bg-muted text-muted-foreground",
} as const;

const sizeStyles = {
  sm: "w-5 h-5 text-xs",
  md: "w-6 h-6 text-xs",
  lg: "w-8 h-8 text-sm",
} as const;

/**
 * StatusCircle — colored circle with icon or text content.
 *
 * Used for step numbers, status indicators, requirement checks,
 * and avatar placeholders.
 *
 * @example
 * <StatusCircle variant="success"><Check className="h-3 w-3" /></StatusCircle>
 * <StatusCircle variant="primary">1</StatusCircle>
 * <StatusCircle variant="destructive" size="sm"><X className="h-3 w-3" /></StatusCircle>
 */
export function StatusCircle({
  children,
  variant = "primary",
  size = "md",
  className,
}: Readonly<StatusCircleProps>) {
  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center font-semibold shrink-0",
        variantStyles[variant],
        sizeStyles[size],
        className,
      )}
    >
      {children}
    </div>
  );
}
