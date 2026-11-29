"use client";

import { memo, useMemo } from "react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  SectionHeader,
  IconButton,
} from "@/design-system";
import { AGENT_AVATARS, AVATAR_POOL } from "@/lib/agentAvatars";

// ── Static data — hoisted outside component ──

interface AvatarEntry {
  role: string;
  path: string;
}

const ROLE_ENTRIES: AvatarEntry[] = Object.entries(AGENT_AVATARS).map(
  ([role, path]) => ({ role, path }),
);

// ── Props ──

interface AgentAvatarPickerProps {
  value: string;
  onChange: (path: string) => void;
  name?: string;
}

/**
 * Avatar picker — Popover DS with role avatars + full pool.
 */
export const AgentAvatarPicker = memo(function AgentAvatarPicker({
  value,
  onChange,
  name,
}: AgentAvatarPickerProps) {
  return (
    <Popover placement="bottom-start" offset={8}>
      {({ setOpen }) => (
        <>
          <PopoverTrigger asChild>
            <IconButton
              className={cn(
                "relative w-16 h-16 rounded-full overflow-hidden shrink-0",
                "ring-2 ring-border/40 hover:ring-primary/40 transition-shadow",
                "group",
              )}
              title="Trocar avatar"
            >
              <img
                src={value}
                alt={name ?? "avatar"}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-overlay opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <span className="text-primary-foreground text-xs font-medium">
                  Trocar
                </span>
              </div>
            </IconButton>
          </PopoverTrigger>

          <PopoverContent width="lg" maxHeight="max-h-80" className="p-3">
            <AvatarGrid
              entries={ROLE_ENTRIES}
              pool={AVATAR_POOL}
              selected={value}
              onSelect={(path) => {
                onChange(path);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </>
      )}
    </Popover>
  );
});

// ── Inner grid ──

interface AvatarGridProps {
  entries: AvatarEntry[];
  pool: readonly string[];
  selected: string;
  onSelect: (path: string) => void;
}

const AvatarGrid = memo(function AvatarGrid({
  entries,
  pool,
  selected,
  onSelect,
}: AvatarGridProps) {
  const rolePaths = useMemo(
    () => new Set(entries.map((e) => e.path)),
    [entries],
  );
  const extraPool = useMemo(
    () => pool.filter((p) => !rolePaths.has(p)),
    [pool, rolePaths],
  );

  return (
    <div className="space-y-3">
      <SectionHeader size="sm">Roles</SectionHeader>
      <div className="grid grid-cols-6 gap-2">
        {entries.map((entry) => (
          <IconButton
            key={entry.path}
            onClick={() => onSelect(entry.path)}
            className={cn(
              "w-full aspect-square rounded-lg overflow-hidden border-2 transition-[border-color,box-shadow] h-auto",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              selected === entry.path
                ? "border-primary ring-1 ring-primary/30"
                : "border-transparent hover:border-muted-foreground/30",
            )}
            title={entry.role}
          >
            <img
              src={entry.path}
              alt={entry.role}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          </IconButton>
        ))}
      </div>

      {extraPool.length > 0 && (
        <>
          <div className="border-t border-border/40 pt-3">
            <SectionHeader size="sm">Todos os avatares</SectionHeader>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {extraPool.map((path) => {
              const label =
                path
                  .split("/")
                  .pop()
                  ?.replace(".png", "")
                  .replaceAll("-", " ") ?? "";
              return (
                <IconButton
                  key={path}
                  onClick={() => onSelect(path)}
                  className={cn(
                    "w-full aspect-square rounded-lg overflow-hidden border-2 transition-[border-color,box-shadow] h-auto",
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    selected === path
                      ? "border-primary ring-1 ring-primary/30"
                      : "border-transparent hover:border-muted-foreground/30",
                  )}
                  title={label}
                >
                  <img
                    src={path}
                    alt={label}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </IconButton>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
});
