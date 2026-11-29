"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/design-system";
import { Hammer, ClipboardList } from "lucide-react";
import { trackMetric } from "@/lib/telemetry";

import { isMacOS } from "@/store/settingsStore";

const MOD_LABEL = typeof window !== "undefined" && isMacOS() ? "⌘" : "Ctrl+";

interface InputModeToggleProps {
  inputMode: "build" | "plan";
  onToggle: (mode: "build" | "plan") => void;
}

export const InputModeToggle = memo(function InputModeToggle({
  inputMode,
  onToggle,
}: InputModeToggleProps) {
  return (
    <Button
      data-testid="chat-mode-toggle"
      variant="ghost"
      size="icon"
      onClick={() => {
        const newMode = inputMode === "build" ? "plan" : "build";
        onToggle(newMode);
        trackMetric("chat.input_mode_toggled", "count", 1, { new_mode: newMode, trigger: "button" });
      }}
      className={cn(
        "shrink-0 h-7 w-7 rounded-lg",
        inputMode === "build"
          ? "text-warning bg-warning/10 hover:bg-warning/20"
          : "text-success bg-success/10 hover:bg-success/20",
      )}
      title={
        inputMode === "build"
          ? `Modo Build — executa diretamente (${MOD_LABEL}Shift+B para alternar)`
          : `Modo Plan — somente leitura, sem execução (${MOD_LABEL}Shift+B para alternar)`
      }
    >
      {inputMode === "build" ? (
        <Hammer className="h-3.5 w-3.5" />
      ) : (
        <ClipboardList className="h-3.5 w-3.5" />
      )}
    </Button>
  );
});
