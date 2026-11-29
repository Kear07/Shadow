"use client";

import { useEffect } from "react";
import { trackErrorBoundary } from "@/lib/telemetry";

/**
 * Global Error Boundary — catches errors in the ROOT layout.
 *
 * This is the last line of defense. Without this, a crash in layout.tsx
 * or any root-level component results in a completely white screen
 * with zero feedback to the user.
 *
 * Next.js App Router requires global-error to define its own <html>/<body>
 * since the root layout itself may have crashed.
 */
export default function GlobalError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    console.error("[Shadow] Global error boundary caught:", error);

    // Send to ghost-server telemetry endpoint (no-op in Shadow).
    trackErrorBoundary("global", error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100vh",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          backgroundColor: "#0a0a0a",
          color: "#e5e5e5",
        }}
      >
        <div style={{ textAlign: "center", maxWidth: 420, padding: "0 24px" }}>
          <div
            style={{
              width: 56,
              height: 56,
              margin: "0 auto 16px",
              borderRadius: "50%",
              backgroundColor: "rgba(239, 68, 68, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
            }}
          >
            💥
          </div>

          <h2
            style={{
              fontSize: 16,
              fontWeight: 600,
              margin: "0 0 8px",
            }}
          >
            Algo deu muito errado
          </h2>

          <p
            style={{
              fontSize: 13,
              color: "#a3a3a3",
              lineHeight: 1.5,
              margin: "0 0 4px",
            }}
          >
            {error.message || "Erro crítico na aplicação."}
          </p>

          {error.digest && (
            <p
              style={{
                fontSize: 10,
                fontFamily: "monospace",
                color: "#525252",
                margin: "0 0 20px",
              }}
            >
              digest: {error.digest}
            </p>
          )}

          <button // ds-guardrail-ignore
            onClick={reset}
            style={{
              padding: "8px 20px",
              fontSize: 13,
              fontWeight: 500,
              color: "#fff",
              backgroundColor: "#2563eb",
              border: "none",
              borderRadius: 8,
              cursor: "pointer",
              transition: "background-color 0.15s",
            }}
            onMouseOver={(e) =>
              ((e.target as HTMLButtonElement).style.backgroundColor =
                "#1d4ed8")
            }
            onMouseOut={(e) =>
              ((e.target as HTMLButtonElement).style.backgroundColor =
                "#2563eb")
            }
            onFocus={(e) =>
              ((e.target as HTMLButtonElement).style.backgroundColor =
                "#1d4ed8")
            }
            onBlur={(e) =>
              ((e.target as HTMLButtonElement).style.backgroundColor =
                "#2563eb")
            }
          >
            Reiniciar aplicação
          </button>
        </div>
      </body>
    </html>
  );
}
