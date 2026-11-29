"use client";

import { cn } from "@/lib/utils";

interface ToggleProps {
  /** Estado atual */
  checked: boolean;
  /** Callback de mudança */
  onChange: (checked: boolean) => void;
  /** Desabilitar o toggle */
  disabled?: boolean;
  /** Cor quando ativo — padrão "primary" */
  color?: "primary" | "warning" | "success" | "destructive";
  /** Tamanho — padrão "sm" */
  size?: "sm" | "md";
  /** Label acessível (sr-only) */
  label?: string;
}

const colorMap = {
  primary: "peer-checked:bg-primary",
  warning: "peer-checked:bg-warning",
  success: "peer-checked:bg-success",
  destructive: "peer-checked:bg-destructive",
} as const;

/**
 * Toggle/Switch reutilizável.
 *
 * Usa `<label>` com `<input type="checkbox">` oculto para garantir
 * comportamento nativo confiável de clique/toggle.
 */
export function Toggle({
  checked,
  onChange,
  disabled = false,
  color = "primary",
  size = "sm",
  label,
}: Readonly<ToggleProps>) {
  const isSmall = size === "sm";

  return (
    <label
      className={cn(
        "relative inline-flex items-center cursor-pointer shrink-0",
        disabled && "opacity-50 cursor-not-allowed",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="sr-only peer"
        aria-label={label}
      />
      {/* Track */}
      <div
        className={cn(
          "rounded-full bg-muted-foreground/20 transition-colors duration-200",
          colorMap[color],
          isSmall ? "w-[34px] h-[18px]" : "w-[42px] h-[22px]",
        )}
      />
      {/* Thumb */}
      <div
        className={cn(
          "absolute bg-white rounded-full shadow-sm transition-transform duration-fast",
          "peer-checked:translate-x-[16px]",
          isSmall
            ? "top-[2px] left-[2px] h-[14px] w-[14px]"
            : "top-[2px] left-[2px] h-[18px] w-[18px] peer-checked:translate-x-[20px]",
        )}
      />
    </label>
  );
}

