import { cn } from "@/lib/utils";

interface TextDividerProps {
  /** Text shown between the lines. Omit for a plain divider line. */
  children?: React.ReactNode;
  className?: string;
}

/**
 * TextDivider — horizontal rule with optional centered text.
 *
 * @example
 * <TextDivider>ou escolha um modelo pronto</TextDivider>
 * <TextDivider />
 */
export function TextDivider({ children, className }: Readonly<TextDividerProps>) {
  if (!children) {
    return <div className={cn("h-px bg-border", className)} />;
  }

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="flex-1 h-px bg-border/40" />
      <span className="text-xs text-muted-foreground/50 whitespace-nowrap">
        {children}
      </span>
      <div className="flex-1 h-px bg-border/40" />
    </div>
  );
}
