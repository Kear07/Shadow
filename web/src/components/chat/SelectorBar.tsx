"use client";

import { memo } from "react";
import { ModelSelector } from "./ModelSelector";
import { ThinkingSelector } from "./ThinkingSelector";
import { McpSelector } from "./McpSelector";
import { SkillSelector } from "./SkillSelector";
import { DirectorySelector } from "./DirectorySelector";

interface SelectorBarProps {
  isConnectorsEnabled: boolean;
  isModelTiersEnabled: boolean;
  hasTierConfig: boolean;
}

export const SelectorBar = memo(function SelectorBar({
  isConnectorsEnabled,
}: SelectorBarProps) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
      {!isConnectorsEnabled && <McpSelector />}
      <SkillSelector />
      <DirectorySelector />

      <div className="flex-1 min-w-[2rem]" />

      <div className="flex items-center gap-1.5">
        <ThinkingSelector />
        <ModelSelector />
      </div>
    </div>
  );
});
