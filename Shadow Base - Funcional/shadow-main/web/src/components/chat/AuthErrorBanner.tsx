import { KeyRound, Settings, CheckCircle2, RotateCcw } from "lucide-react";
import { openSettings } from "@/lib/settings-events";
import { Button } from "@/design-system";

export type AuthBannerVariant = "expired" | "not_configured" | "resolved";

interface ErrorCopy {
  title: string;
  description: string;
  button: string;
}

const ERROR_COPY: Record<"expired" | "not_configured", ErrorCopy> = {
  expired: {
    title: "Token expirado ou inválido",
    description:
      "O token de autenticação não é mais válido. Atualize-o para continuar usando este provedor.",
    button: "Atualizar token",
  },
  not_configured: {
    title: "Token não configurado",
    description:
      "O provedor ainda não tem um token configurado. Adicione-o para começar a usar.",
    button: "Configurar token",
  },
};

/**
 * AuthErrorBanner — Banner inline exibido em bolhas de mensagem para erros de autenticação.
 *
 * Três variantes:
 * - `"expired"` / `"not_configured"` → banner vermelho com botão para abrir Settings
 * - `"resolved"` → banner verde de sucesso confirmando que o token foi configurado,
 *    com botão opcional de retry para reenviar a última mensagem do usuário.
 */
export function AuthErrorBanner({
  variant = "expired",
  onRetry,
}: Readonly<{
  variant?: AuthBannerVariant;
  onRetry?: () => void;
}>) {
  // ── Resolved (success) variant ──
  if (variant === "resolved") {
    return (
      <div className="flex items-start gap-3 mt-3 p-3 rounded-lg bg-success/8 border border-success/20">
        <div className="shrink-0 mt-0.5 p-1.5 rounded-md bg-success/15">
          <CheckCircle2 className="h-4 w-4 text-success" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-success">
            Token configurado com sucesso
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            O provedor já está pronto para uso. Envie sua mensagem novamente.
          </p>
          {onRetry && (
            <Button
              onClick={onRetry}
              size="sm"
              className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 text-xs font-medium rounded-md bg-success text-success-foreground hover:bg-success/90"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          )}
        </div>
      </div>
    );
  }

  // ── Error variants (expired / not_configured) ──
  const { title, description, button } = ERROR_COPY[variant];

  return (
    <div className="flex items-start gap-3 mt-3 p-3 rounded-lg bg-destructive/8 border border-destructive/20">
      <div className="shrink-0 mt-0.5 p-1.5 rounded-md bg-destructive/15">
        <KeyRound className="h-4 w-4 text-destructive" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-destructive">
          {title}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {description}
        </p>
        <Button
          onClick={() => openSettings("models-providers")}
          size="sm"
          className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Settings className="h-3.5 w-3.5" />
          {button}
        </Button>
      </div>
    </div>
  );
}
