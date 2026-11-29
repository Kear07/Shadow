"use client";

import { cn } from "@/lib/utils";
import { AttachmentImage } from "./AttachmentImage";
import { Badge } from "@/design-system";
import type { FileAttachment } from "@shadow/shared";

interface AttachmentGalleryProps {
  attachments: FileAttachment[];
  isUser: boolean;
}

export function AttachmentGallery({ attachments, isUser }: Readonly<AttachmentGalleryProps>) {
  if (attachments.length === 0) return null;

  return (
    <div className={cn(
      "flex flex-wrap gap-2 mb-2",
      isUser ? "justify-end" : "justify-start",
    )}>
      {attachments.map((att) => {
        if (att.type.startsWith("image/")) {
          return (
            <AttachmentImage
              key={att.id}
              att={att}
              className="max-w-[280px] max-h-[200px] rounded-xl border border-border/20 object-contain bg-muted/20"
            />
          );
        }
        return (
          <Badge key={att.id} variant="muted" className="rounded-lg py-1 text-foreground/80">
            {att.name}
          </Badge>
        );
      })}
    </div>
  );
}
