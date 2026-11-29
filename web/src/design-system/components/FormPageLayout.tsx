import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface FormPageLayoutProps {
  /** Page content */
  children: ReactNode;
  /** Max width class. Default: "max-w-2xl" */
  maxWidth?: string;
  className?: string;
  /** data-testid for testing */
  testId?: string;
}

/**
 * FormPageLayout — centered scrollable container for full-page forms.
 *
 * Provides consistent padding, max-width, vertical scroll, and entry animation.
 * Used for agent creation, wizard screens, and setup flows.
 *
 * @example
 * <FormPageLayout testId="agent-creation-form">
 *   <StepIndicator step={1} label="Identidade" />
 *   <Card>...</Card>
 *   <Button>Criar</Button>
 * </FormPageLayout>
 */
export function FormPageLayout({
  children,
  maxWidth = "max-w-2xl",
  className,
  testId,
}: Readonly<FormPageLayoutProps>) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex flex-col items-center h-full px-6 py-8 overflow-y-auto animate-chat-area-enter",
        className,
      )}
    >
      <div className={cn("w-full space-y-6", maxWidth)}>{children}</div>
    </div>
  );
}
