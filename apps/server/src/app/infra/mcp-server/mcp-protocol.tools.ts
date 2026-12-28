import {
  formatHostToolResult,
  isRecord,
  isToolAllowedByScopes,
  McpErrorCodes,
  McpProtocolError,
  type McpToolCallWireResult,
  toolErrorResult,
} from './mcp-protocol.types.ts';
import type { McpTokenPrincipal } from './scoped-token.ts';
import type { McpElicitationFn, McpHostTool, McpToolHost } from './tool-host.types.ts';

export const DEFAULT_TOOLS_PAGE_SIZE = 100;

function parseCursor(value: unknown): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'invalid cursor');
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'invalid cursor');
  }
  return parsed;
}

function paramsRecordOf(params: unknown): Record<string, unknown> {
  if (params === undefined || params === null) {
    return {};
  }
  if (!isRecord(params)) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'params must be an object');
  }
  return params;
}

export async function handleToolsList(input: {
  host: McpToolHost;
  scope: McpTokenPrincipal;
  params: unknown;
  pageSize?: number;
}): Promise<{ tools: McpHostTool[]; nextCursor?: string }> {
  const params = paramsRecordOf(input.params);
  const offset = parseCursor(params.cursor);
  const pageSize = Math.max(1, Math.min(500, input.pageSize ?? DEFAULT_TOOLS_PAGE_SIZE));
  const all = (await input.host.listTools(input.scope)).filter((tool) =>
    isToolAllowedByScopes(input.scope.scopes, tool.name),
  );
  const page = all.slice(offset, offset + pageSize);
  const nextOffset = offset + page.length;
  return {
    tools: page,
    ...(nextOffset < all.length ? { nextCursor: String(nextOffset) } : {}),
  };
}

export async function handleToolsCall(input: {
  host: McpToolHost;
  scope: McpTokenPrincipal;
  params: unknown;
  signal?: AbortSignal;
  elicit?: McpElicitationFn;
}): Promise<McpToolCallWireResult> {
  const params = paramsRecordOf(input.params);
  const name = params.name;
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'tool name is required');
  }
  const rawArgs = params.arguments;
  if (rawArgs !== undefined && rawArgs !== null && !isRecord(rawArgs)) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'tool arguments must be an object');
  }
  const args = isRecord(rawArgs) ? rawArgs : {};
  if (!isToolAllowedByScopes(input.scope.scopes, name)) {
    return toolErrorResult(`tool "${name}" is not allowed by this token's scope`);
  }
  try {
    const result = await input.host.callTool(
      input.scope,
      name,
      args,
      input.signal,
      input.elicit === undefined ? undefined : { elicit: input.elicit },
    );
    return formatHostToolResult(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return toolErrorResult(message);
  }
}
