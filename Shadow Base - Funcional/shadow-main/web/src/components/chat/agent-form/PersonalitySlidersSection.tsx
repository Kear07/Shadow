"use client";

import { memo, useCallback, useState } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
import { Button, LevelStepper } from "@/design-system";
import { cn } from "@/lib/utils";
import type { BehaviorSliders, SliderKey } from "@shadow/shared";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";
import {
  SLIDER_CATEGORIES,
  getSlidersByCategory,
  getLevelLabel,
  getLevelDescription,
  hasNonDefaultSliders,
} from "@/lib/behaviorSliders";

interface PersonalitySlidersSectionProps {
  sliders: BehaviorSliders;
  onChange: (sliders: BehaviorSliders) => void;
}

export const PersonalitySlidersSection = memo(
  function PersonalitySlidersSection({
    sliders,
    onChange,
  }: PersonalitySlidersSectionProps) {
    const isCustomized = hasNonDefaultSliders(sliders);
    const [expandedCategory, setExpandedCategory] = useState<string | null>(
      null,
    );

    const handleChange = useCallback(
      (key: SliderKey, value: number) => {
        onChange({ ...sliders, [key]: value });
      },
      [sliders, onChange],
    );

    const handleReset = useCallback(() => {
      onChange({ ...DEFAULT_BEHAVIOR_SLIDERS });
      setExpandedCategory(null);
    }, [onChange]);

    const toggleCategory = useCallback((key: string) => {
      setExpandedCategory((prev) => (prev === key ? null : key));
    }, []);

    return (
      <div className="space-y-3">
        {/* Intro + Reset */}
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Clique numa categoria para ajustar.{" "}
            <span className="text-muted-foreground/50">Nível 3 = neutro.</span>
          </p>
          {isCustomized && (
            <Button
              variant="ghost"
              onClick={handleReset}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0 h-auto px-1.5 py-0.5"
              title="Resetar todos para padrão"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </Button>
          )}
        </div>

        {/* Category cards */}
        {SLIDER_CATEGORIES.map((cat) => {
          const catSliders = getSlidersByCategory(cat.key);
          const isExpanded = expandedCategory === cat.key;
          const catCustomCount = catSliders.filter(
            (d) => sliders[d.key] !== 3,
          ).length;

          return (
            <div
              key={cat.key}
              className={cn(
                "rounded-lg border overflow-hidden transition-colors duration-150",
                isExpanded
                  ? "border-primary/30 bg-primary/[0.02]"
                  : "border-border/40 hover:border-border/60",
              )}
            >
              {/* Compact header */}
              <Button
                variant="ghost"
                onClick={() => toggleCategory(cat.key)}
                className={cn(
                  "flex items-center gap-3 w-full px-3 py-2.5 text-left h-auto rounded-none font-normal",
                  !isExpanded && "hover:bg-muted/20",
                )}
              >
                <ChevronRight
                  className={cn(
                    "h-3.5 w-3.5 text-muted-foreground/50 shrink-0 transition-transform duration-150",
                    isExpanded && "rotate-90",
                  )}
                />

                <span className="text-base shrink-0">{cat.emoji}</span>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-foreground">
                    {cat.label}
                  </span>
                  {!isExpanded && (
                    <p className="text-xs text-muted-foreground/50 truncate">
                      {cat.description}
                    </p>
                  )}
                </div>

                {/* Dot fingerprint + custom count */}
                <div className="flex items-center gap-2 shrink-0">
                  {catCustomCount > 0 && (
                    <span className="text-xs text-primary font-medium">
                      {catCustomCount} alterado{catCustomCount > 1 ? "s" : ""}
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    {catSliders.map((def) => {
                      const val = sliders[def.key];
                      const isDefault = val === 3;
                      return (
                        <div
                          key={def.key}
                          title={`${def.name}: ${getLevelLabel(def.key, val)}`}
                          className={cn(
                            "rounded-full transition-all duration-150",
                            isDefault
                              ? "w-1.5 h-1.5 bg-muted-foreground/20"
                              : "w-2.5 h-2.5 bg-primary",
                          )}
                        />
                      );
                    })}
                  </div>
                </div>
              </Button>

              {/* Expanded content */}
              <div
                className={cn(
                  "grid transition-[grid-template-rows] duration-200 ease-out",
                  isExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                )}
              >
                <div className="overflow-hidden">
                  <div className="border-t border-border/30">
                    <p className="text-xs text-muted-foreground/50 px-3 pt-2 pb-1">
                      {cat.description}
                    </p>
                    <div className="divide-y divide-border/20">
                      {catSliders.map((def) => (
                        <DimensionRow
                          key={def.key}
                          sliderKey={def.key}
                          name={def.shortName ?? def.name}
                          value={sliders[def.key]}
                          onChange={handleChange}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  },
);

// ── Single dimension row ──

interface DimensionRowProps {
  sliderKey: SliderKey;
  name: string;
  value: number;
  onChange: (key: SliderKey, value: number) => void;
}

const DimensionRow = memo(function DimensionRow({
  sliderKey,
  name,
  value,
  onChange,
}: DimensionRowProps) {
  const currentLabel = getLevelLabel(sliderKey, value);
  const isNonDefault = value !== 3;

  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <div className="flex-1 min-w-0 flex items-center gap-2">
        <span className="text-sm text-foreground/70 truncate">{name}</span>
        {isNonDefault && (
          <span className="text-xs font-medium text-primary shrink-0">
            {currentLabel}
          </span>
        )}
      </div>

      <LevelStepper
        value={value}
        onChange={(v) => onChange(sliderKey, v)}
        min={1}
        max={5}
        highlighted={isNonDefault}
        size="md"
        levelTitle={(level) =>
          `${getLevelLabel(sliderKey, level)}: ${getLevelDescription(sliderKey, level)}`
        }
      />
    </div>
  );
});
