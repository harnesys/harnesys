import type { McpTokenScopes } from './scoped-token.ts';
import type { McpHostToolResult } from './tool-host.types.ts';

export const MCP_DEFAULT_PROTOCOL_VERSION = '2025-06-18';
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2026-07-28'] as const;
export const MCP_LOG_LEVELS = [
  'debug',
  'info',
  'notice',
  'warning',
  'error',
  'critical',
  'alert',
  'emergency',
] as const;

export const McpErrorCodes = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  resourceNotFound: -32002,
  unauthorized: -32001,
} as const;

export type McpJsonRpcId = string | number | null;

export interface McpJsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface McpJsonRpcSuccess {
  jsonrpc: '2.0';
  id: McpJsonRpcId;
  result: unknown;
}

export interface McpJsonRpcFailure {
  jsonrpc: '2.0';
  id: McpJsonRpcId;
  error: McpJsonRpcError;
}

export type McpJsonRpcResponse = McpJsonRpcSuccess | McpJsonRpcFailure;

export interface McpJsonRpcRequest {
  jsonrpc: '2.0';
  id?: McpJsonRpcId;
  method: string;
  params?: unknown;
}

export interface McpServerInfo {
  name: string;
  version: string;
}

export class McpProtocolError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'McpProtocolError';
  }
}

export interface McpResourceDescriptor {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  _meta?: Record<string, unknown>;
}

export interface McpResourceContent {
  uri: string;
  mimeType?: string;
  text?: string;
  blob?: string;
  _meta?: Record<string, unknown>;
}

export interface McpResourceReadResult {
  contents: McpResourceContent[];
}

export interface McpPromptDescriptor {
  name: string;
  description?: string;
  arguments: Array<{ name: string; description?: string; required?: boolean }>;
}

export interface McpPromptMessage {
  role: 'user' | 'assistant';
  content: { type: 'text'; text: string };
}

export interface McpPromptGetResult {
  description?: string;
  messages: McpPromptMessage[];
}

export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpToolCallWireResult {
  content: McpTextContent[];
  structuredContent?: Record<string, unknown>;
  isError: boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isJsonRpcId(value: unknown): value is McpJsonRpcId {
  return (
    value === null ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

export function jsonRpcSuccess(id: McpJsonRpcId, result: unknown): McpJsonRpcSuccess {
  return { jsonrpc: '2.0', id, result };
}

export function jsonRpcFailure(
  id: McpJsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): McpJsonRpcFailure {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

export function isToolAllowedByScopes(scopes: McpTokenScopes, name: string): boolean {
  if (scopes.denyTools?.includes(name) === true) {
    return false;
  }
  if (scopes.allowTools !== undefined && scopes.allowTools.length > 0) {
    return scopes.allowTools.includes(name);
  }
  return true;
}

export function toolErrorResult(message: string): McpToolCallWireResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined) {
    return '';
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function formatHostToolResult(result: McpHostToolResult): McpToolCallWireResult {
  const value = result.result;
  if (isRecord(value)) {
    return {
      content: [{ type: 'text', text: stringifyValue(value) }],
      structuredContent: value,
      isError: result.isError,
    };
  }
  return {
    content: [{ type: 'text', text: stringifyValue(value) }],
    isError: result.isError,
  };
}
