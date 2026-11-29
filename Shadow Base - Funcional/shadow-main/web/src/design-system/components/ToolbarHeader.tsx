import { cn } from "@/lib/utils";
import { Children, type ReactNode } from "react";

type ToolbarHeaderSize = "default" | "compact" | "titleBar";

interface ToolbarHeaderProps {
  /** Left slot — back buttons, icons, identity */
  leading?: ReactNode;
  /** Center slot — title, tabs, breadcrumbs (rendered as flex-1) */
  children?: ReactNode;
  /** Right slot — action buttons, indicators */
  trailing?: ReactNode;
  /** Size variant:
   * - `default`: h-[37px] — standard toolbar (ChannelHeader, sidebar, panels)
   * - `compact`: h-[30px] — sub-bars (tab bars, iteration bars)
   * - `titleBar`: h-[38px] — electron title bar (macOS traffic lights alignment)
   */
  size?: ToolbarHeaderSize;
  /** Show bottom border (default: true) */
  border?: boolean;
  /** Enable electron-drag region (default: false) */
  drag?: boolean;
  /** Background variant:
   * - `opaque`: bg-background (default)
   * - `translucent`: bg-background/95
   * - `none`: no background
   */
  bg?: "opaque" | "translucent" | "none";
  /** Additional className */
  className?: string;
  /** data-testid */
  testId?: string;
}

const SIZE_CLASSES: Record<ToolbarHeaderSize, string> = {
  default: "h-[37px] px-4",
  compact: "h-[30px] px-3",
  titleBar: "h-[38px] px-4",
};

const BG_CLASSES: Record<NonNullable<ToolbarHeaderProps["bg"]>, string> = {
  opaque: "bg-background",
  translucent: "bg-background/95",
  none: "",
};

/**
 * ToolbarHeader — unified header bar for all app sections.
 *
 * Replaces the ~25 ad-hoc `<div className="flex items-center ... border-b ...">` headers
 * scattered across chat, workflows, settings, sidebar, and overlays.
 *
 * Layout: [leading] [children (flex-1)] [trailing]
 *
 * @example
 * // Standard toolbar
 * <ToolbarHeader
 *   leading={<IconButton onClick={onBack}><ArrowLeft /></IconButton>}
 *   trailing={<Button>Save</Button>}
 * >
 *   <h2 className="text-sm font-semibold">Page Title</h2>
 * </ToolbarHeader>
 *
 * // Title bar (electron)
 * <ToolbarHeader size="titleBar" drag>
 *   <Logo />
 * </ToolbarHeader>
 *
 * // Compact sub-bar
 * <ToolbarHeader size="compact">
 *   <Tabs ... />
 * </ToolbarHeader>
 */
export function ToolbarHeader({
  leading,
  children,
  trailing,
  size = "default",
  border = true,
  drag = false,
  bg = "opaque",
  className,
  testId,
}: Readonly<ToolbarHeaderProps>) {
  const hasChildren = Children.toArray(children).length > 0;

  return (
    <div
      className={cn(
        "flex items-center gap-3 shrink-0",
        SIZE_CLASSES[size],
        BG_CLASSES[bg],
        border && "border-b border-border",
        drag && "electron-drag",
        className,
      )}
      data-testid={testId}
    >
      {leading && (
        <div className={cn("flex items-center gap-2 shrink-0", drag && "electron-no-drag")}>
          {leading}
        </div>
      )}

      {hasChildren && (
        <div className={cn("flex-1 min-w-0 flex items-center", drag && "electron-no-drag")}>
          {children}
        </div>
      )}

      {!hasChildren && !trailing && <div className="flex-1 min-w-0" />}

      {trailing && (
        <div className={cn("flex items-center gap-2 shrink-0 ml-auto", drag && "electron-no-drag")}>
          {trailing}
        </div>
      )}
    </div>
  );
}
