"use client";

import { memo, useCallback, useState } from "react";
import { Textarea, Button, InfoHint } from "@/design-system";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import {
  BEHAVIOR_SECTIONS,
  type BehaviorSections,
} from "@/lib/agentBehavior";

interface BehaviorDomainSectionProps {
  sections: BehaviorSections;
  onChange: (sections: BehaviorSections) => void;
}

export const BehaviorDomainSection = memo(function BehaviorDomainSection({
  sections,
  onChange,
}: Readonly<BehaviorDomainSectionProps>) {
  const handleFieldChange = useCallback(
    (key: string, value: string) => {
      onChange({ ...sections, [key]: value });
    },
    [sections, onChange],
  );

  const allEmpty = BEHAVIOR_SECTIONS.every(
    (s) => !sections[s.key as keyof BehaviorSections]?.trim(),
  );

  return (
    <div className="space-y-3">
      {allEmpty && (
        <InfoHint>
          Defina{" "}
          <span className="text-foreground font-medium">o que</span> o agente
          sabe fazer. Preencha pelo menos o objetivo — os outros são opcionais.
        </InfoHint>
      )}

      {BEHAVIOR_SECTIONS.map((section) => {
        const value = sections[section.key as keyof BehaviorSections];
        return (
          <DomainPanel
            key={section.key}
            label={section.label}
            description={section.description}
            placeholder={section.placeholder}
            rows={section.rows}
            value={value}
            onChange={(val) => handleFieldChange(section.key, val)}
          />
        );
      })}
    </div>
  );
});

// ── Individual collapsible panel per field ──

interface DomainPanelProps {
  label: string;
  description?: string;
  placeholder?: string;
  rows: number;
  value: string;
  onChange: (value: string) => void;
}

function DomainPanel({
  label,
  description,
  placeholder,
  rows,
  value,
  onChange,
}: Readonly<DomainPanelProps>) {
  const [open, setOpen] = useState(() => !!value?.trim());
  const hasContent = !!value?.trim();

  return (
    <div
      className={cn(
        "rounded-lg border overflow-hidden transition-colors duration-150",
        open ? "border-primary/20" : "border-border/40 hover:border-border/60",
      )}
    >
      {/* Header — always visible */}
      <Button
        variant="ghost"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex items-center gap-2 w-full px-3 py-2.5 text-left h-auto rounded-none font-normal",
          !open && "hover:bg-muted/20",
        )}
      >
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-muted-foreground/50 shrink-0 transition-transform duration-150",
            !open && "-rotate-90",
          )}
        />
        <span className="text-sm font-medium text-foreground flex-1 text-left">
          {label}
        </span>

        {/* Filled indicator */}
        {hasContent && !open && (
          <span className="text-xs text-muted-foreground/40 truncate max-w-[200px]">
            {value.split("\n")[0]}
          </span>
        )}
        {hasContent && (
          <div className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
        )}
      </Button>

      {/* Collapsible content */}
      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="px-3 pb-3 pt-0 space-y-1.5">
            {description && (
              <p className="text-xs text-muted-foreground/50">{description}</p>
            )}
            <Textarea
              autoResize
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              rows={rows}
              className={cn(
                "w-full px-3 py-2 rounded-lg",
                "border-border/50 bg-muted/15",
                "placeholder:text-muted-foreground/30",
                "focus:ring-2 focus:ring-primary/20 focus:border-primary/40",
                "leading-relaxed",
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
