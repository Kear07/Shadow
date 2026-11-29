// telemetry — stub no-op para Shadow (telemetria corporativa removida)
export const posthog = {
  capture: () => {},
  identify: () => {},
  reset: () => {},
  init: () => {},
};
export function trackEvent(_name: string, ..._args: unknown[]): void {}
export function trackMetric(_name: string, ..._args: unknown[]): void {}
export function trackLog(_message: string, ..._args: unknown[]): void {}
export function trackErrorBoundary(_error: Error | string, ..._args: unknown[]): void {}
export function trackConnectionEvent(_event: string, ..._args: unknown[]): void {}
