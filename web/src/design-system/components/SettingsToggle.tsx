"use client";

import { cn } from "@/lib/utils";
import { Toggle } from "./Toggle";

/**
 * Toggle switch reutilizável para configurações.
 * Row completa com ícone + label + description + Toggle primitivo.
 *
 * @deprecated Prefira usar SettingsRow com checked/onChange props.
 */
export function SettingsToggle({
  label,
  description,
  icon: Icon,
  checked,
  onChange,
}: Readonly<{
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  checked: boolean;
  onChange: () => void;
}>) {
  return (
    <button
      onClick={onChange}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="flex items-start gap-3 w-full px-3 py-2 rounded-lg hover:bg-muted/30 transition-colors text-left"
    >
      <Icon className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-xs text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {description}
        </p>
      </div>
      <div className="shrink-0 mt-0.5 pointer-events-none">
        <Toggle checked={checked} onChange={() => {}} />
      </div>
    </button>
  );
}
