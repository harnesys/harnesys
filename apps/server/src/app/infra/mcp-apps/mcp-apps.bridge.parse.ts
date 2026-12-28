import type {
  McpAppChatMessageParams,
  McpAppContextParams,
  McpAppInboundMessage,
  McpAppInitializeParams,
  McpAppRpcId,
  McpAppSizeParams,
  McpAppToolCallParams,
} from './mcp-apps.bridge.types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRpcId(value: unknown): value is McpAppRpcId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function readNonEmptyString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseInitializeParams(params: unknown): McpAppInitializeParams | null {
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

function parseToolCallParams(params: unknown): McpAppToolCallParams | null {
  if (!isRecord(params)) {
    return null;
  }
  const name = readNonEmptyString(params, 'name');
  if (name === null || name.length > 256) {
    return null;
  }
  if (params.arguments !== undefined && !isRecord(params.arguments)) {
    return null;
  }
  return {
    name,
    arguments: isRecord(params.arguments) ? params.arguments : {},
  };
}

function parseContextParams(params: unknown): McpAppContextParams | null {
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

function parseChatMessageParams(params: unknown): McpAppChatMessageParams | null {
  if (!isRecord(params)) {
    return null;
  }
  const role = params.role === 'assistant' ? 'assistant' : 'user';
  let text: string | null = null;
  if (typeof params.content === 'string') {
    text = params.content;
  } else if (isRecord(params.content) && typeof params.content.text === 'string') {
    text = params.content.text;
  }
  if (text === null) {
    return null;
  }
  return { role, text };
}

function parseOpenLinkParams(params: unknown): { url: string } | null {
  if (!isRecord(params)) {
    return null;
  }
  const raw = readNonEmptyString(params, 'url');
  if (raw === null || raw.length > 2048) {
    return null;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username !== '' || url.password !== '') {
      return null;
    }
    return { url: url.toString() };
  } catch {
    return null;
  }
}

function parseSizeParams(params: unknown): McpAppSizeParams | null {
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

type RequestMethod =
  | 'ui/initialize'
  | 'tools/call'
  | 'resources/read'
  | 'ui/update-model-context'
  | 'ui/message'
  | 'ui/open-link'
  | 'ping';

type RequestParser = (id: McpAppRpcId, params: unknown) => McpAppInboundMessage | null;

const REQUEST_PARSERS: Record<RequestMethod, RequestParser> = {
  'ui/initialize': (id, params) => {
    const parsed = parseInitializeParams(params);
    return parsed === null
      ? null
      : { kind: 'request', id, method: 'ui/initialize', params: parsed };
  },
  'tools/call': (id, params) => {
    const parsed = parseToolCallParams(params);
    return parsed === null ? null : { kind: 'request', id, method: 'tools/call', params: parsed };
  },
  'resources/read': (id, params) => {
    if (!isRecord(params)) {
      return null;
    }
    const uri = readNonEmptyString(params, 'uri');
    return uri === null || uri.length > 2048
      ? null
      : { kind: 'request', id, method: 'resources/read', params: { uri } };
  },
  'ui/update-model-context': (id, params) => {
    const parsed = parseContextParams(params);
    return parsed === null
      ? null
      : { kind: 'request', id, method: 'ui/update-model-context', params: parsed };
  },
  'ui/message': (id, params) => {
    const parsed = parseChatMessageParams(params);
    return parsed === null ? null : { kind: 'request', id, method: 'ui/message', params: parsed };
  },
  'ui/open-link': (id, params) => {
    const parsed = parseOpenLinkParams(params);
    return parsed === null ? null : { kind: 'request', id, method: 'ui/open-link', params: parsed };
  },
  ping: (id) => ({ kind: 'request', id, method: 'ping', params: {} }),
};

function parseRequest(record: Record<string, unknown>): McpAppInboundMessage | null {
  const id = record.id;
  const method = record.method;
  if (!isRpcId(id) || typeof method !== 'string' || !Object.hasOwn(REQUEST_PARSERS, method)) {
    return null;
  }
  return REQUEST_PARSERS[method as RequestMethod](id, record.params);
}

function parseNotification(record: Record<string, unknown>): McpAppInboundMessage | null {
  const method = record.method;
  if (method === 'ui/notifications/initialized') {
    return { kind: 'notification', method, params: undefined };
  }
  if (method === 'ui/notifications/size-changed') {
    const params = parseSizeParams(record.params);
    return params === null ? null : { kind: 'notification', method, params };
  }
  if (method === 'notifications/message') {
    if (!isRecord(record.params)) {
      return null;
    }
    const level = typeof record.params.level === 'string' ? record.params.level : 'info';
    return {
      kind: 'notification',
      method,
      params: { level, data: record.params.data },
    };
  }
  return null;
}

function parseResponse(record: Record<string, unknown>): McpAppInboundMessage | null {
  const id = record.id;
  if (!isRpcId(id)) {
    return null;
  }
  if (isRecord(record.error)) {
    const code = record.error.code;
    const message = record.error.message;
    if (typeof code !== 'number' || typeof message !== 'string') {
      return null;
    }
    return {
      kind: 'response',
      id,
      ok: false,
      error: {
        code,
        message,
        ...(record.error.data === undefined ? {} : { data: record.error.data }),
      },
    };
  }
  if ('result' in record) {
    return { kind: 'response', id, ok: true, result: record.result ?? null };
  }
  return null;
}

/**
 * Parses and validates an MCP Apps JSON-RPC postMessage payload from an
 * iframe. Unknown methods, malformed params and wrong JSON-RPC versions return
 * null so hosts can ignore them without trusting their shape.
 */
export function parseMcpAppBridgeMessage(data: unknown): McpAppInboundMessage | null {
  if (!isRecord(data) || data.jsonrpc !== '2.0') {
    return null;
  }
  if (typeof data.method === 'string') {
    if (data.id !== undefined) {
      return parseRequest(data);
    }
    return parseNotification(data);
  }
  if (data.id !== undefined) {
    return parseResponse(data);
  }
  return null;
}
