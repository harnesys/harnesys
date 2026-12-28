import type {
  McpAppContainerDimensions,
  McpAppHostContext,
  McpAppInitializeResult,
  McpAppNotificationMessage,
  McpAppResponseError,
  McpAppResponseSuccess,
  McpAppRpcId,
} from './mcp-apps.bridge.types.ts';
import { MCP_APP_PROTOCOL_VERSION } from './mcp-apps.schema.ts';

export { parseMcpAppBridgeMessage } from './mcp-apps.bridge.parse.ts';
export type * from './mcp-apps.bridge.types.ts';
export { MCP_APP_RPC_ERRORS } from './mcp-apps.bridge.types.ts';

export function mcpAppRpcResult(id: McpAppRpcId, result: unknown): McpAppResponseSuccess {
  return { jsonrpc: '2.0', id, result };
}

export function mcpAppRpcError(
  id: McpAppRpcId,
  code: number,
  message: string,
  data?: unknown,
): McpAppResponseError {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

export function mcpAppNotification(method: string, params?: unknown): McpAppNotificationMessage {
  return {
    jsonrpc: '2.0',
    method,
    ...(params === undefined ? {} : { params }),
  };
}

function cleanContainerDimensions(
  dimensions: McpAppContainerDimensions,
): McpAppContainerDimensions {
  const out: McpAppContainerDimensions = {};
  if (typeof dimensions.width === 'number' && Number.isFinite(dimensions.width)) {
    out.width = dimensions.width;
  }
  if (typeof dimensions.maxWidth === 'number' && Number.isFinite(dimensions.maxWidth)) {
    out.maxWidth = dimensions.maxWidth;
  }
  if (typeof dimensions.height === 'number' && Number.isFinite(dimensions.height)) {
    out.height = dimensions.height;
  }
  if (typeof dimensions.maxHeight === 'number' && Number.isFinite(dimensions.maxHeight)) {
    out.maxHeight = dimensions.maxHeight;
  }
  return out;
}

export function mcpAppInitializeResult(input: {
  theme?: 'light' | 'dark';
  locale?: string;
  containerDimensions?: McpAppContainerDimensions;
  hostInfo?: { name: string; version: string };
}): McpAppInitializeResult {
  const hostContext: McpAppHostContext = {
    displayMode: 'inline',
    availableDisplayModes: ['inline'],
    ...(input.theme === undefined ? {} : { theme: input.theme }),
    ...(input.locale === undefined ? {} : { locale: input.locale }),
    ...(input.containerDimensions === undefined
      ? {}
      : { containerDimensions: cleanContainerDimensions(input.containerDimensions) }),
  };
  return {
    protocolVersion: MCP_APP_PROTOCOL_VERSION,
    hostCapabilities: {
      serverTools: {},
      serverResources: {},
      logging: {},
      openLinks: {},
    },
    hostInfo: input.hostInfo ?? { name: 'harnesys', version: '1.0.0' },
    hostContext,
  };
}

export function mcpAppToolInputNotification(
  args: Record<string, unknown>,
): McpAppNotificationMessage {
  return mcpAppNotification('ui/notifications/tool-input', { arguments: args });
}

export function mcpAppToolResultNotification(result: unknown): McpAppNotificationMessage {
  return mcpAppNotification('ui/notifications/tool-result', result);
}

export function mcpAppHostContextNotification(
  context: Partial<McpAppHostContext>,
): McpAppNotificationMessage {
  return mcpAppNotification('ui/notifications/host-context-changed', context);
}

/**
 * Validates the origin of an incoming postMessage. `expectedOrigin` defaults to
 * `'null'`, which is the opaque origin of a sandboxed `srcdoc` iframe without
 * `allow-same-origin`. Wildcards are never accepted.
 */
export function isTrustedMcpAppOrigin(origin: string, expectedOrigin?: string | null): boolean {
  const expected =
    expectedOrigin === undefined || expectedOrigin === null ? 'null' : expectedOrigin;
  if (expected === '*' || expected.length === 0) {
    return false;
  }
  return origin === expected;
}

export interface McpAppMessageEventLike {
  origin: string;
  source: unknown;
}

/** Validates both the sending window identity and its origin. */
export function isTrustedMcpAppEvent(
  event: McpAppMessageEventLike,
  frameWindow: unknown,
  expectedOrigin?: string | null,
): boolean {
  if (frameWindow === null || frameWindow === undefined || event.source !== frameWindow) {
    return false;
  }
  return isTrustedMcpAppOrigin(event.origin, expectedOrigin);
}

/**
 * Target origin for messages sent into the app frame. Sandboxed `srcdoc`
 * documents have an opaque origin, so `'*'` is the only deliverable target;
 * the frame's contentWindow identity still pins the recipient and payloads
 * must never contain secrets.
 */
export function mcpAppPostTargetOrigin(expectedOrigin?: string | null): string {
  if (
    expectedOrigin === undefined ||
    expectedOrigin === null ||
    expectedOrigin === 'null' ||
    expectedOrigin === '*'
  ) {
    return '*';
  }
  return expectedOrigin;
}

export interface McpAppPostTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export function postMcpAppMessage(
  target: McpAppPostTarget | null,
  message: unknown,
  expectedOrigin?: string | null,
): boolean {
  if (target === null) {
    return false;
  }
  try {
    target.postMessage(message, mcpAppPostTargetOrigin(expectedOrigin));
    return true;
  } catch {
    return false;
  }
}
