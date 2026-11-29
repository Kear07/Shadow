"use client";

import {
  Loader2,
  HelpCircle,
  AlertCircle,
  Clock,
} from "lucide-react";
import { StatusDot } from "@/design-system";

/**
 * 5-level session status indicator:
 * 1. 🔄 Busy (thinking/streaming) — spinning loader, primary color
 * 2. ❌ Error — red alert circle, pulse animation
 * 3. ❓ Question — yellow help circle, awaiting user input
 * 4. 🟢 Active — green dot, current session
 * 5. 🕐 Idle — muted clock, no activity
 */
export function SessionStatusIcon({
  isBusy,
  hasError,
  hasQuestion,
  isActive,
}: Readonly<{
  isBusy: boolean;
  hasError: boolean;
  hasQuestion: boolean;
  isActive: boolean;
}>) {
  if (isBusy) {
    return (
      <div className="h-3 w-3 shrink-0 sidebar-spinner">
        <Loader2 className="h-3 w-3 text-primary" />
      </div>
    );
  }
  if (hasError) {
    return <AlertCircle className="h-3 w-3 shrink-0 text-destructive animate-pulse" />;
  }
  if (hasQuestion) {
    return <HelpCircle className="h-3 w-3 shrink-0 text-warning" />;
  }
  if (isActive) {
    return (
      <div className="h-3 w-3 shrink-0 flex items-center justify-center">
        <div className="h-1.5 w-1.5 rounded-full bg-primary/70" />
      </div>
    );
  }
  return <Clock className="h-3 w-3 shrink-0 text-muted-foreground/40" />;
}
