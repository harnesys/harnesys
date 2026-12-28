import { describe, expect, test } from 'bun:test';
import { type SkillDocument, type SkillRegistry, type SkillSummary, tool } from 'harnesys';
import {
  createMcpProtocolHandler,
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

class FakeSkills implements SkillRegistry {
  readonly documents: Record<string, SkillDocument> = {
    guide: {
      name: 'guide',
      description: 'How to do things',
      instructions: 'Follow the guide.',
      files: ['notes.md'],
    },
  };
  list(): SkillSummary[] {
    return [{ name: 'guide', description: 'How to do things', origin: 'org' }];
  }
  load(id: string): unknown {
    const doc = this.documents[id];
    if (doc === undefined) {
      throw new Error(`unknown skill: ${id}`);
    }
    return doc;
  }
  loadFile(id: string, relPath: string) {
    if (id !== 'guide' || relPath !== 'notes.md') {
      throw new Error(`unknown skill file: ${id}/${relPath}`);
    }
    return { path: relPath, content: '# notes' };
  }
  reload(): void {}
}

interface WireToolResult {
  content: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError: boolean;
}

async function rpcSingle(
  handler: McpProtocolHandler,
  method: string,
  params?: unknown,
  scope: McpTokenPrincipal = principal,
): Promise<McpJsonRpcResponse> {
  const response = await handler.handle(scope, {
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

function successResult(response: McpJsonRpcResponse): unknown {
  if ('error' in response) {
    throw new Error(response.error.message);
  }
  return response.result;
}

function errorOf(response: McpJsonRpcResponse): { code: number; message: string } {
  if (!('error' in response)) {
    throw new Error('expected an error response');
  }
  return response.error;
}

function toolCallResult(response: McpJsonRpcResponse): WireToolResult {
  return successResult(response) as WireToolResult;
}

function makeHandler(pageSize = 2): { handler: McpProtocolHandler; counters: { echo: number } } {
  const counters = { echo: 0 };
  const echo = tool('echo', {
    description: 'Echo text',
    input: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    sideEffect: 'read',
    execute: (input) => {
      counters.echo += 1;
      return { echoed: (input as { text: string }).text };
    },
  });
  const other = tool('other', {
    description: 'Other tool',
    input: { type: 'object', properties: {} },
    sideEffect: 'read',
    execute: () => 'other result',
  });
  const host = new InMemoryMcpToolHost({
    tools: [echo, other],
    skills: new FakeSkills(),
  });
  const customProvider: McpResourceProvider = {
    list: () => [{ uri: 'harnesys://custom/doc', name: 'custom-doc' }],
    read: (_scope, uri) =>
      uri === 'harnesys://custom/doc'
        ? { contents: [{ uri, mimeType: 'text/plain', text: 'custom text' }] }
        : null,
  };
  return {
    handler: createMcpProtocolHandler({
      host,
      pageSize,
      resources: [customProvider],
    }),
    counters,
  };
}

describe('MCP JSON-RPC protocol', () => {
  test('initializes with requested version, ignores notifications, and answers ping', async () => {
    const { handler } = makeHandler();
    const init = successResult(
      await rpcSingle(handler, 'initialize', {
        protocolVersion: '2026-07-28',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0' },
      }),
    ) as {
      protocolVersion: string;
      capabilities: { tools: object; resources: object; prompts: object };
      serverInfo: { name: string; version: string };
    };
    expect(init.protocolVersion).toBe('2026-07-28');
    const keys = Object.keys(init.capabilities).sort();
    expect(keys).toEqual(['logging', 'prompts', 'resources', 'tools']);
    expect(init.serverInfo.name).toBe('harnesys');
    const oldInit = await rpcSingle(handler, 'initialize', { protocolVersion: '2025-06-18' });
    expect(oldInit).toMatchObject({ result: { protocolVersion: '2025-06-18' } });
    expect(
      await handler.handle(principal, { jsonrpc: '2.0', method: 'notifications/initialized' }),
    ).toBeNull();
    expect(successResult(await rpcSingle(handler, 'ping'))).toEqual({});
  });

  test('lists tools with cursor pagination and token allow/deny scopes', async () => {
    const { handler } = makeHandler(1);
    const first = successResult(await rpcSingle(handler, 'tools/list')) as {
      tools: Array<{ name: string; inputSchema: unknown }>;
      nextCursor?: string;
    };
    expect(first.tools.map((entry) => entry.name)).toEqual(['echo']);
    expect(first.tools[0]?.inputSchema).toMatchObject({ type: 'object' });
    expect(first.nextCursor).toBe('1');

    const second = successResult(
      await rpcSingle(handler, 'tools/list', { cursor: first.nextCursor }),
    ) as { tools: Array<{ name: string }>; nextCursor?: string };
    expect(second.tools.map((entry) => entry.name)).toEqual(['other']);
    expect(second.nextCursor).toBeUndefined();

    const invalidCursor = await rpcSingle(handler, 'tools/list', { cursor: 'nope' });
    expect(errorOf(invalidCursor).code).toBe(McpErrorCodes.invalidParams);

    const allowScope = { ...principal, scopes: { allowTools: ['echo'] } };
    const allowed = successResult(
      await rpcSingle(handler, 'tools/list', undefined, allowScope),
    ) as { tools: Array<{ name: string }>; nextCursor?: string };
    expect(allowed.tools.map((entry) => entry.name)).toEqual(['echo']);
    expect(allowed.nextCursor).toBeUndefined();

    const denyScope = { ...principal, scopes: { denyTools: ['echo'] } };
    const denied = successResult(await rpcSingle(handler, 'tools/list', undefined, denyScope)) as {
      tools: Array<{ name: string }>;
    };
    expect(denied.tools.map((entry) => entry.name)).toEqual(['other']);
  });

  test('calls tools with structured results and reports tool errors as isError results', async () => {
    const { handler, counters } = makeHandler();
    const ok = toolCallResult(
      await rpcSingle(handler, 'tools/call', { name: 'echo', arguments: { text: 'hi' } }),
    );
    expect(ok.isError).toBe(false);
    expect(ok.structuredContent).toEqual({ echoed: 'hi' });
    expect(ok.content[0]?.text).toBe(JSON.stringify({ echoed: 'hi' }));
    expect(counters.echo).toBe(1);

    const unknown = toolCallResult(
      await rpcSingle(handler, 'tools/call', { name: 'missing', arguments: {} }),
    );
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toContain('not available');

    const invalid = await rpcSingle(handler, 'tools/call', {
      name: 'echo',
      arguments: { text: 1 },
    });
    const invalidResult = toolCallResult(invalid);
    expect(invalidResult.isError).toBe(true);

    const badArgs = await rpcSingle(handler, 'tools/call', { name: 'echo', arguments: [] });
    expect(errorOf(badArgs).code).toBe(McpErrorCodes.invalidParams);

    const denyScope = { ...principal, scopes: { allowTools: ['other'] } };
    const scopeDenied = toolCallResult(
      await rpcSingle(
        handler,
        'tools/call',
        { name: 'echo', arguments: { text: 'no' } },
        denyScope,
      ),
    );
    expect(scopeDenied.isError).toBe(true);
    expect(scopeDenied.content[0]?.text).toContain("token's scope");
    expect(counters.echo).toBe(1);
  });

  test('permission deny flows through protocol as an isError tool result', async () => {
    const echo = tool('echo', {
      description: 'Echo',
      input: { type: 'object', properties: { text: { type: 'string' } } },
      sideEffect: 'read',
      execute: () => 'executed',
    });
    const host = new InMemoryMcpToolHost({
      tools: [echo],
      permissions: { 'tool:echo': 'deny' },
    });
    const handler = createMcpProtocolHandler({ host });
    const denied = toolCallResult(
      await rpcSingle(handler, 'tools/call', { name: 'echo', arguments: { text: 'x' } }),
    );
    expect(denied.isError).toBe(true);
    expect(denied.content[0]?.text).toContain('permission denied');
  });

  test('lists/reads skill and pluggable resources and resolves skill prompts', async () => {
    const { handler } = makeHandler();
    const resources = successResult(await rpcSingle(handler, 'resources/list')) as {
      resources: Array<{ uri: string; name: string; mimeType?: string }>;
    };
    expect(resources.resources.map((entry) => entry.uri)).toEqual([
      'harnesys://custom/doc',
      'harnesys://skills/guide',
    ]);

    const skillRead = successResult(
      await rpcSingle(handler, 'resources/read', { uri: 'harnesys://skills/guide' }),
    ) as { contents: Array<{ uri: string; mimeType?: string; text?: string }> };
    expect(skillRead.contents[0]?.uri).toBe('harnesys://skills/guide');
    expect(skillRead.contents[0]?.mimeType).toBe('text/markdown');
    expect(skillRead.contents[0]?.text).toContain('Follow the guide.');

    const fileRead = successResult(
      await rpcSingle(handler, 'resources/read', { uri: 'harnesys://skills/guide/notes.md' }),
    ) as { contents: Array<{ text?: string }> };
    expect(fileRead.contents[0]?.text).toBe('# notes');

    const customRead = successResult(
      await rpcSingle(handler, 'resources/read', { uri: 'harnesys://custom/doc' }),
    ) as { contents: Array<{ text?: string }> };
    expect(customRead.contents[0]?.text).toBe('custom text');

    const missing = await rpcSingle(handler, 'resources/read', {
      uri: 'harnesys://skills/missing',
    });
    expect(errorOf(missing).code).toBe(McpErrorCodes.resourceNotFound);
    expect(errorOf(await rpcSingle(handler, 'resources/read', {})).code).toBe(
      McpErrorCodes.invalidParams,
    );

    const prompts = successResult(await rpcSingle(handler, 'prompts/list')) as {
      prompts: Array<{
        name: string;
        description?: string;
        arguments: Array<{ name: string; description?: string; required?: boolean }>;
      }>;
    };
    expect(prompts.prompts).toEqual([
      {
        name: 'skill:guide',
        description: 'How to do things',
        arguments: [
          {
            name: 'file',
            description: 'Optional relative file path inside the skill',
            required: false,
          },
        ],
      },
    ]);
    const prompt = successResult(
      await rpcSingle(handler, 'prompts/get', { name: 'skill:guide' }),
    ) as { description?: string; messages: Array<{ role: string; content: { text: string } }> };
    expect(prompt.description).toBe('How to do things');
    expect(prompt.messages[0]?.role).toBe('user');
    expect(prompt.messages[0]?.content.text).toContain('Follow the guide.');
    const promptFile = successResult(
      await rpcSingle(handler, 'prompts/get', {
        name: 'skill:guide',
        arguments: { file: 'notes.md' },
      }),
    ) as { messages: Array<{ content: { text: string } }> };
    expect(promptFile.messages[0]?.content.text).toBe('# notes');
    const unknownPrompt = await rpcSingle(handler, 'prompts/get', { name: 'skill:missing' });
    expect(errorOf(unknownPrompt).code).toBe(McpErrorCodes.invalidParams);
  });

  test('handles batches, invalid requests, and unknown methods', async () => {
    const { handler } = makeHandler();
    const batch = await handler.handle(principal, [
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'two', method: 'ping' },
    ]);
    expect(Array.isArray(batch)).toBe(true);
    if (Array.isArray(batch)) {
      expect(batch.map((response) => response.id)).toEqual([1, 'two']);
    }
    expect(
      await handler.handle(principal, { jsonrpc: '2.0', method: 'notifications/initialized' }),
    ).toBeNull();
    const empty = await handler.handle(principal, []);
    expect(empty).not.toBeNull();
    if (!Array.isArray(empty) && empty !== null) {
      expect(errorOf(empty).code).toBe(McpErrorCodes.invalidRequest);
    }
    const unknown = await rpcSingle(handler, 'does/not/exist');
    expect(errorOf(unknown).code).toBe(McpErrorCodes.methodNotFound);
    const malformed = await handler.handle(principal, { jsonrpc: '1.0', id: 1, method: 'ping' });
    expect(malformed).not.toBeNull();
    if (!Array.isArray(malformed) && malformed !== null) {
      expect(errorOf(malformed).code).toBe(McpErrorCodes.invalidRequest);
    }
  });
});
