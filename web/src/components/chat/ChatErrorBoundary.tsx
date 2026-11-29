"use client";

import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { trackErrorBoundary } from "@/lib/telemetry";
import { Button } from "@/design-system";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface Props {
  children: ReactNode;
  /** Optional: context for telemetry (e.g. message ID, component name) */
  context?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Chat-level Error Boundary.
 *
 * Wraps chat message rendering to prevent a single malformed message
 * (bad markdown, broken code block, invalid image) from killing the
 * entire conversation. Catches, reports to telemetry, and shows inline
 * recovery UI.
 *
 * Usage:
 *   <ChatErrorBoundary context="message-abc123">
 *     <MessageBubble ... />
 *   </ChatErrorBoundary>
 */
export class ChatErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("[Shadow] Chat error boundary caught:", error, errorInfo);

    trackErrorBoundary("chat", error, this.props.context);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): React.JSX.Element {
    if (!this.state.hasError) {
      return <>{this.props.children}</>;
    }

    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-destructive/5 border border-destructive/20 text-xs text-muted-foreground my-1">
        <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
        <span className="flex-1 truncate">
          Erro ao renderizar{this.props.context ? ` (${this.props.context})` : ""}: {this.state.error?.message || "erro desconhecido"}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={this.handleRetry}
          className="gap-1 text-xs h-auto px-2 py-0.5 shrink-0"
        >
          <RefreshCw className="h-2.5 w-2.5" />
          Tentar
        </Button>
      </div>
    );
  }
}
