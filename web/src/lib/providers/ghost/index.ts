/**
 * Wolf provider — re-exports públicos.
 */

export { GhostBridge } from './bridge';
export { GhostProvider } from '../ghost-provider';
export { WolfModelRegistry } from './models';
export { WolfSessionBridge } from './sessions';
export { WolfQuestionBridge } from './questions';
export { WolfDelegateBridge } from './delegates';
export { WolfMcpBridge } from './mcp';
export { WolfConfigBridge } from './config';
export { WolfAuthBridge } from './auth';
export { WolfPromptContributions } from './prompt';

// Internal modules (used by GhostProvider, exported for testing)
export { StreamingState } from './streaming-state';
export { convertMessages, convertToolPart } from './converters';
export { handleSSEEvent } from './event-handlers';
export { startSSEConnection } from './sse-connection';
export type { SSEEvent, GhostProviderConfig, MessageEntry, GlobalCallbacks, ModelRegistryLike } from './types';
export { DEFAULT_CONFIG } from './types';
