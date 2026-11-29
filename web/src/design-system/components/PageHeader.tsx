import { cn } from "@/lib/utils";
import { ArrowLeft } from "lucide-react";
import { IconButton } from "./IconButton";
import type { ReactNode } from "react";

interface PageHeaderProps {
  /** Title text */
  title: string;
  /** Subtitle / description */
  subtitle?: string;
  /** Back button handler. Omit to hide back button. */
  onBack?: () => void;
  /** Right-side action slot (buttons, badges) */
  trailing?: ReactNode;
  className?: string;
  /** data-testid */
  testId?: string;
}

/**
 * PageHeader — back button + title + subtitle, with optional trailing action.
 *
 * Standard header for sub-pages, dialogs, and form screens.
 *
 * @example
 * <PageHeader title="Novo Agente" subtitle="Configure identidade e comportamento" onBack={handleBack} />
 * <PageHeader title="Configurações" trailing={<Button size="sm">Salvar</Button>} />
 */
export function PageHeader({
  title,
  subtitle,
  onBack,
  trailing,
  className,
  testId,
}: Readonly<PageHeaderProps>) {
  return (
    <div className={cn("flex items-center gap-3", className)} data-testid={testId}>
      {onBack && (
        <IconButton
          onClick={onBack}
          size="md"
          variant="ghost"
          className="rounded-lg shrink-0"
          title="Voltar"
        >
          <ArrowLeft className="h-4 w-4" />
        </IconButton>
      )}
      <div className="flex-1 min-w-0">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {subtitle && (
          <p className="text-xs text-muted-foreground/60">{subtitle}</p>
        )}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}
