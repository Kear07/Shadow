"use client";

import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/design-system";
import { type ElectronWindow } from "@/store/settingsStore";
import type { FileAttachment } from "@shadow/shared";

export function AttachmentImage({ att, className }: Readonly<{ att: FileAttachment; className?: string }>) {
  const [src, setSrc] = useState<string | null>(att.previewUrl ?? null);
  const [loading, setLoading] = useState(!att.previewUrl);

  useEffect(() => {
    let cancelled = false;

    if (att.previewUrl) {
      setSrc(att.previewUrl);
      setLoading(false);
      return () => { cancelled = true; };
    }
    if (att.content && att.content.startsWith("data:")) {
      setSrc(att.content);
      setLoading(false);
      return () => { cancelled = true; };
    }
    if (att.content && !att.content.startsWith("data:") && !att.content.startsWith("http")) {
      const api = (typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null);
      if (api?.readImageAsDataUrl) {
        setLoading(true);
        api.readImageAsDataUrl(att.content)
          .then((dataUrl) => {
            if (cancelled) return;
            if (dataUrl) setSrc(dataUrl);
            setLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setLoading(false);
          });
      } else {
        setSrc(null);
        setLoading(false);
      }
    } else if (!att.previewUrl && !(att.content && att.content.startsWith("data:"))) {
      setLoading(false);
    }

    return () => { cancelled = true; };
  }, [att.previewUrl, att.content]);

  if (loading) {
    return (
      <Skeleton className={cn("rounded-xl border border-border/20 w-[200px] h-[140px]", className)} />
    );
  }

  if (!src) return null;

  return (
    <img
      src={src}
      alt={att.name}
      className={className}
    />
  );
}
