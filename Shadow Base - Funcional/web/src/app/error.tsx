"use client";

import { useEffect } from "react";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/design-system";
import { trackErrorBoundary } from "@/lib/telemetry";

/**
 * Route-level Error Boundary (Next.js App Router).
 * Catches runtime errors in child routes and shows a recovery UI.
 * Sends error telemetry via ghost-server.
 */
export default function ErrorPage({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    console.error("[Shadow] Route error boundary caught:", error);

    // Send to ghost-server telemetry endpoint (no-op in Shadow).
    trackErrorBoundary("route", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center h-screen gap-4 bg-background text-foreground px-6">
      <div className="h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center">
        <AlertTriangle className="h-6 w-6 text-destructive" />
      </div>
      <div className="text-center space-y-1 max-w-sm">
        <p className="text-sm font-medium text-foreground">Algo deu errado</p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {error.message || "Erro inesperado na aplicação."}
        </p>
        {error.digest && (
          <p className="text-[0.625rem] font-mono text-muted-foreground/50 mt-1">
            digest: {error.digest}
          </p>
        )}
      </div>
      <Button
        onClick={reset}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs"
      >
        <RefreshCw className="h-3 w-3" />
        Tentar novamente
      </Button>
    </div>
  );
}
