import type {
  McpAppChatMessageParams,
  McpAppContainerDimensions,
  McpAppContextParams,
  McpAppHostContext,
  McpAppInboundMessage,
  McpAppInitializeParams,
  McpAppInitializeResult,
  McpAppRpcId,
  McpAppSizeParams,
  McpAppToolCallParams,
} from './mcp-app-bridge.types';
import { MCP_APP_PROTOCOL_VERSION } from './mcp-app-csp';

export type * from './mcp-app-bridge.types';
export { MCP_APP_RPC_ERRORS } from './mcp-app-bridge.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRpcId(value: unknown): value is McpAppRpcId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function nonEmptyString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseInitialize(params: unknown): McpAppInitializeParams | null {
  if (params === undefined) {
    return {};
  }
  if (!isRecord(params)) {
    return null;
  }
  const out: McpAppInitializeParams = {};
  if (typeof params.protocolVersion === 'string') {
    out.protocolVersion = params.protocolVersion;
  }
  if (isRecord(params.appCapabilities)) {
    out.appCapabilities = params.appCapabilities;
  }
  if (isRecord(params.clientInfo)) {
    const name = typeof params.clientInfo.name === 'string' ? params.clientInfo.name : undefined;
    const version =
      typeof params.clientInfo.version === 'string' ? params.clientInfo.version : undefined;
    out.clientInfo = {
      ...(name === undefined ? {} : { name }),
      ...(version === undefined ? {} : { version }),
    };
  }
  return out;
}

function parseToolCall(params: unknown): McpAppToolCallParams | null {
  if (!isRecord(params)) {
    return null;
  }
  const name = nonEmptyString(params, 'name');
  if (name === null || name.length > 256) {
    return null;
  }
  if (params.arguments !== undefined && !isRecord(params.arguments)) {
    return null;
  }
  return { name, arguments: isRecord(params.arguments) ? params.arguments : {} };
}

function parseContext(params: unknown): McpAppContextParams | null {
  if (!isRecord(params)) {
    return null;
  }
  if (params.content !== undefined && !Array.isArray(params.content)) {
    return null;
  }
  if (params.structuredContent !== undefined && !isRecord(params.structuredContent)) {
    return null;
  }
  return {
    ...(Array.isArray(params.content) ? { content: params.content } : {}),
    ...(isRecord(params.structuredContent) ? { structuredContent: params.structuredContent } : {}),
  };
}

function parseMessage(params: unknown): McpAppChatMessageParams | null {
  if (!isRecord(params)) {
    return null;
  }
  let text: string | null = null;
  if (typeof params.content === 'string') {
    text = params.content;
  } else if (isRecord(params.content) && typeof params.content.text === 'string') {
    text = params.content.text;
  }
  if (text === null) {
    return null;
  }
  return { role: params.role === 'assistant' ? 'assistant' : 'user', text };
}

export function isSafeExternalUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

function parseSize(params: unknown): McpAppSizeParams | null {
  if (!isRecord(params)) {
    return null;
  }
  const { width, height } = params;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 0 ||
    height < 0 ||
    width > 100_000 ||
    height > 100_000
  ) {
    return null;
  }
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

type SupportedRequestMethod =
  | 'ui/initialize'
  | 'tools/call'
  | 'resources/read'
  | 'ui/update-model-context'
  | 'ui/message'
  | 'ui/open-link'
  | 'ping';

const REQUEST_METHODS: ReadonlySet<string> = new Set<SupportedRequestMethod>([
  'ui/initialize',
  'tools/call',
  'resources/read',
  'ui/update-model-context',
  'ui/message',
  'ui/open-link',
  'ping',
]);

function parseRequest(
  id: McpAppRpcId,
  method: SupportedRequestMethod,
  params: unknown,
): McpAppInboundMessage | null {
  if (method === 'ui/initialize') {
    const parsed = parseInitialize(params);
    return parsed === null ? null : { kind: 'request', id, method, params: parsed };
  }
  if (method === 'tools/call') {
    const parsed = parseToolCall(params);
    return parsed === null ? null : { kind: 'request', id, method, params: parsed };
  }
  if (method === 'resources/read') {
    if (!isRecord(params)) {
      return null;
    }
    const uri = nonEmptyString(params, 'uri');
    return uri === null || uri.length > 2048
      ? null
      : { kind: 'request', id, method, params: { uri } };
  }
  if (method === 'ui/update-model-context') {
    const parsed = parseContext(params);
    return parsed === null ? null : { kind: 'request', id, method, params: parsed };
  }
  if (method === 'ui/message') {
    const parsed = parseMessage(params);
    return parsed === null ? null : { kind: 'request', id, method, params: parsed };
  }
  if (method === 'ui/open-link') {
    if (!isRecord(params)) {
      return null;
    }
    const url = nonEmptyString(params, 'url');
    return url === null || !isSafeExternalUrl(url)
      ? null
      : { kind: 'request', id, method, params: { url } };
  }
  return { kind: 'request', id, method, params: {} };
}

function parseNotification(record: Record<string, unknown>): McpAppInboundMessage | null {
  const method = record.method;
  if (method === 'ui/notifications/initialized') {
    return { kind: 'notification', method, params: undefined };
  }
  if (method === 'ui/notifications/size-changed') {
    const params = parseSize(record.params);
    return params === null ? null : { kind: 'notification', method, params };
  }
  if (method === 'notifications/message' && isRecord(record.params)) {
    const level = typeof record.params.level === 'string' ? record.params.level : 'info';
    return { kind: 'notification', method, params: { level, data: record.params.data } };
  }
  return null;
}

/** Parses JSON-RPC MCP Apps messages sent by the sandboxed view iframe. */
export function parseMcpAppBridgeMessage(data: unknown): McpAppInboundMessage | null {
  if (!isRecord(data) || data.jsonrpc !== '2.0' || typeof data.method !== 'string') {
    return null;
  }
  if (data.id !== undefined) {
    if (!isRpcId(data.id) || !REQUEST_METHODS.has(data.method)) {
      return null;
    }
    return parseRequest(data.id, data.method as SupportedRequestMethod, data.params);
  }
  return parseNotification(data);
}

/**
 * Validates incoming postMessage origin. Sandboxed `srcdoc` views have the
 * opaque `'null'` origin; wildcards are never accepted.
 */
export function isTrustedMcpAppOrigin(origin: string, expectedOrigin?: string | null): boolean {
  const expected =
    expectedOrigin === undefined || expectedOrigin === null ? 'null' : expectedOrigin;
  if (expected === '*' || expected.length === 0) {
    return false;
  }
  return origin === expected;
}

export function isTrustedMcpAppEvent(
  event: { origin: string; source: unknown },
  frameWindow: unknown,
  expectedOrigin?: string | null,
): boolean {
  if (frameWindow === null || frameWindow === undefined || event.source !== frameWindow) {
    return false;
  }
  return isTrustedMcpAppOrigin(event.origin, expectedOrigin);
}

/** Opaque-origin frames can only be addressed with `'*'`; contentWindow pins the recipient. */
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

export function mcpAppRpcResult(id: McpAppRpcId, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result };
}

export function mcpAppRpcError(
  id: McpAppRpcId,
  code: number,
  message: string,
  data?: unknown,
): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

export function mcpAppNotification(method: string, params?: unknown): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    method,
    ...(params === undefined ? {} : { params }),
  };
}

export function mcpAppInitializeResult(input: {
  theme: 'light' | 'dark';
  locale?: string;
  containerDimensions?: McpAppContainerDimensions;
}): McpAppInitializeResult {
  return {
    protocolVersion: MCP_APP_PROTOCOL_VERSION,
    hostCapabilities: {
      serverTools: {},
      serverResources: {},
      logging: {},
      openLinks: {},
    },
    hostInfo: { name: 'harnesys', version: '1.0.0' },
    hostContext: {
      theme: input.theme,
      displayMode: 'inline',
      availableDisplayModes: ['inline'],
      ...(input.locale === undefined ? {} : { locale: input.locale }),
      ...(input.containerDimensions === undefined
        ? {}
        : { containerDimensions: input.containerDimensions }),
    },
  };
}

export function mcpAppToolInputNotification(
  args: Record<string, unknown>,
): Record<string, unknown> {
  return mcpAppNotification('ui/notifications/tool-input', { arguments: args });
}

export function mcpAppToolResultNotification(result: unknown): Record<string, unknown> {
  return mcpAppNotification('ui/notifications/tool-result', result);
}

export function mcpAppHostContextNotification(
  context: Partial<McpAppHostContext>,
): Record<string, unknown> {
  return mcpAppNotification('ui/notifications/host-context-changed', context);
}
