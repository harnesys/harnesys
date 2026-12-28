import { describe, expect, test } from 'bun:test';
import { type ToolDefinition, tool } from 'harnesys';
import { createHarnesysMcpAppsResourceProvider } from './mcp-apps-resources.ts';
import {
  createMcpProtocolHandler,
  MCP_DEFAULT_PROTOCOL_VERSION,
  McpErrorCodes,
  type McpJsonRpcResponse,
  type McpProtocolHandler,
  type McpResourceProvider,
} from './mcp-protocol.ts';
import type { McpTokenPrincipal } from './scoped-token.ts';
import { InMemoryMcpToolHost } from './tool-host.ts';

const principal: McpTokenPrincipal = {
  tokenId: 'tok-1',
  orgId: 'org-1',
  agentId: 'agent-1',
  label: null,
  scopes: {},
};

async function rpcSingle(
  handler: McpProtocolHandler,
  method: string,
  params?: unknown,
): Promise<McpJsonRpcResponse> {
  const response = await handler.handle(principal, {
    jsonrpc: '2.0',
    id: 1,
    method,
    ...(params === undefined ? {} : { params }),
  });
  if (response === null || Array.isArray(response)) {
    throw new Error('expected a single response');
  }
  return response;
}

function successResult(response: McpJsonRpcResponse): Record<string, unknown> {
  if ('error' in response) {
    throw new Error(response.error.message);
  }
  return response.result as Record<string, unknown>;
}

function errorCode(response: McpJsonRpcResponse): number {
  if (!('error' in response)) {
    throw new Error('expected an error response');
  }
  return response.error.code;
}

function makeHandler(): McpProtocolHandler {
  const base = tool('meta_tool', {
    description: 'Tool with UI metadata',
    input: { type: 'object', properties: {} },
    sideEffect: 'read',
    execute: () => ({ ok: true }),
  });
  const metaTool = Object.assign({}, base, {
    _meta: { ui: { resourceUri: 'ui://harnesys/apps/approval-ask' } },
  }) as ToolDefinition;
  const provider: McpResourceProvider = {
    list: () => [
      {
        uri: 'harnesys://custom/meta',
        name: 'meta-resource',
        mimeType: 'text/plain',
        _meta: { custom: { flag: true } },
      },
    ],
    read: (_scope, uri) =>
      uri === 'harnesys://custom/meta'
        ? {
            contents: [
              {
                uri,
                mimeType: 'text/plain',
                text: 'meta',
                _meta: { custom: { flag: true } },
              },
            ],
          }
        : null,
  };
  return createMcpProtocolHandler({
    host: new InMemoryMcpToolHost({ tools: [metaTool] }),
    resources: [provider, createHarnesysMcpAppsResourceProvider()],
  });
}

describe('MCP protocol completeness', () => {
  test('negotiates supported protocol versions and clamps unsupported requests', async () => {
    const handler = makeHandler();
    const supported = successResult(
      await rpcSingle(handler, 'initialize', { protocolVersion: '2026-07-28' }),
    );
    expect(supported.protocolVersion).toBe('2026-07-28');
    const unsupported = successResult(
      await rpcSingle(handler, 'initialize', { protocolVersion: '2024-11-05' }),
    );
    expect(unsupported.protocolVersion).toBe(MCP_DEFAULT_PROTOCOL_VERSION);
    const missing = successResult(await rpcSingle(handler, 'initialize', {}));
    expect(missing.protocolVersion).toBe(MCP_DEFAULT_PROTOCOL_VERSION);
    const invalid = successResult(await rpcSingle(handler, 'initialize', { protocolVersion: 42 }));
    expect(invalid.protocolVersion).toBe(MCP_DEFAULT_PROTOCOL_VERSION);
    expect(invalid.capabilities).toEqual({
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
      prompts: { listChanged: false },
      logging: {},
    });
    expect(typeof invalid.instructions).toBe('string');
  });

  test('accepts logging/setLevel and exposes deterministic resource templates', async () => {
    const handler = makeHandler();
    expect(successResult(await rpcSingle(handler, 'logging/setLevel', { level: 'debug' }))).toEqual(
      {},
    );
    expect(
      successResult(await rpcSingle(handler, 'logging/setLevel', { level: 'emergency' })),
    ).toEqual({});
    expect(errorCode(await rpcSingle(handler, 'logging/setLevel', { level: 'nope' }))).toBe(
      McpErrorCodes.invalidParams,
    );
    expect(errorCode(await rpcSingle(handler, 'logging/setLevel', {}))).toBe(
      McpErrorCodes.invalidParams,
    );
    const templates = successResult(await rpcSingle(handler, 'resources/templates/list'));
    expect(templates.resourceTemplates).toEqual([
      {
        uriTemplate: 'harnesys://skills/{skillId}/{path}',
        name: 'skill-file',
        title: 'Skill file',
        description:
          'Read a file inside a skill folder. Use resources/list to discover skill ids; path is relative to the skill root.',
        mimeType: 'text/markdown',
      },
    ]);
  });

  test('preserves tool, resource descriptor and resource content _meta on the wire', async () => {
    const handler = makeHandler();
    const tools = successResult(await rpcSingle(handler, 'tools/list'));
    expect(tools.tools).toMatchObject([
      { name: 'meta_tool', _meta: { ui: { resourceUri: 'ui://harnesys/apps/approval-ask' } } },
    ]);

    const resources = successResult(await rpcSingle(handler, 'resources/list'));
    expect(resources.resources).toContainEqual({
      uri: 'harnesys://custom/meta',
      name: 'meta-resource',
      mimeType: 'text/plain',
      _meta: { custom: { flag: true } },
    });
    expect(resources.resources).toContainEqual(
      expect.objectContaining({
        uri: 'ui://harnesys/apps/approval-ask',
        mimeType: 'text/html;profile=mcp-app',
        _meta: { ui: { csp: {}, prefersBorder: false } },
      }),
    );

    const customRead = successResult(
      await rpcSingle(handler, 'resources/read', { uri: 'harnesys://custom/meta' }),
    );
    expect(customRead.contents).toEqual([
      {
        uri: 'harnesys://custom/meta',
        mimeType: 'text/plain',
        text: 'meta',
        _meta: { custom: { flag: true } },
      },
    ]);
    const appRead = successResult(
      await rpcSingle(handler, 'resources/read', { uri: 'ui://harnesys/apps/approval-ask' }),
    );
    expect(appRead.contents).toMatchObject([
      {
        uri: 'ui://harnesys/apps/approval-ask',
        mimeType: 'text/html;profile=mcp-app',
        _meta: { ui: { csp: {}, prefersBorder: false } },
      },
    ]);
  });
});
