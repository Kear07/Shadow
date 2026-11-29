import { cn } from "@/lib/utils";
import { memo } from "react";

interface LevelStepperProps {
  /** Current value */
  value: number;
  /** Change handler */
  onChange: (value: number) => void;
  /** Minimum value (default 1) */
  min?: number;
  /** Maximum value (default 5) */
  max?: number;
  /** Whether the current value differs from neutral/default */
  highlighted?: boolean;
  /** Size variant */
  size?: "sm" | "md";
  /** Title/tooltip generator for each level button */
  levelTitle?: (level: number) => string;
  /** Disabled state */
  disabled?: boolean;
  className?: string;
}

const sizeStyles = {
  sm: "w-6 h-6 text-[10px]",
  md: "w-7 h-7 text-xs",
} as const;

/**
 * Discrete level picker — a row of numbered buttons for selecting a value
 * from a small integer range (e.g. 1–5).
 *
 * Use for personality sliders, confidence levels, priority selectors,
 * or any compact ordinal scale.
 *
 * @example
 * <LevelStepper value={3} onChange={setValue} highlighted={value !== 3} />
 * <LevelStepper value={priority} onChange={setPriority} min={1} max={3} size="md" />
 */
export const LevelStepper = memo(function LevelStepper({
  value,
  onChange,
  min = 1,
  max = 5,
  highlighted = false,
  size = "sm",
  levelTitle,
  disabled = false,
  className,
}: Readonly<LevelStepperProps>) {
  const levels = Array.from({ length: max - min + 1 }, (_, i) => min + i);

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-md bg-muted/30 p-0.5",
        disabled && "opacity-50 pointer-events-none",
        className,
      )}
    >
      {levels.map((level) => {
        const isActive = level === value;
        const activeStyle = highlighted
          ? "bg-primary text-primary-foreground shadow-sm"
          : "bg-background text-foreground shadow-sm";
        const inactiveStyle = "text-muted-foreground/40 hover:text-muted-foreground/70";

        return (
          <button
            key={level}
            type="button"
            onClick={() => onChange(level)}
            disabled={disabled}
            aria-pressed={isActive}
            title={levelTitle?.(level)}
            className={cn(
              "rounded font-medium",
              "transition-all duration-150",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              "disabled:pointer-events-none",
              sizeStyles[size],
              isActive ? activeStyle : inactiveStyle,
            )}
          >
            {level}
          </button>
        );
      })}
    </div>
  );
});
