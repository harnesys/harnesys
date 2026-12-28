import { describe, expect, test } from 'bun:test';
import type { MCPClient } from '@ai-sdk/mcp';
import { createMcpResourceTools } from '../../application/mcp/create-mcp-resource-tools.ts';
import { createMcpTool } from '../../application/mcp/create-mcp-tool.ts';
import type { McpConnection } from '../../application/mcp/mcp-connector.port.ts';
import type { McpServerConfig } from '../../domain/mcp.ts';
import { AiSdkMcpConnection } from './ai-sdk-mcp-connection.ts';
import { AiSdkMcpConnector } from './ai-sdk-mcp-connector.ts';

const STDIO_CONFIG: McpServerConfig = {
  serverId: 'slow-mcp',
  transport: { type: 'stdio', command: 'echo' },
};

describe('AiSdkMcpConnector timeouts and transport cleanup', () => {
  test('closes hung transport when connect times out', async () => {
    let transportClosed = 0;
    let receivedSignal: AbortSignal | undefined;
    let receivedTimeout: number | undefined;
    const connector = new AiSdkMcpConnector({
      timeouts: { connectMs: 30 },
      buildTransport: () =>
        ({
          start: async () => {},
          send: async () => {},
          close: async () => {
            transportClosed += 1;
          },
        }) as never,
      createClient: ((config: {
        initializationOptions?: { signal?: AbortSignal; timeout?: number };
      }) => {
        receivedSignal = config.initializationOptions?.signal;
        receivedTimeout = config.initializationOptions?.timeout;
        return new Promise<MCPClient>(() => {
          // Intentionally never resolves to simulate a hung stdio child.
        });
      }) as never,
    });

    await expect(connector.connect(STDIO_CONFIG)).rejects.toThrow();
    expect(transportClosed).toBe(1);
    expect(receivedTimeout).toBe(30);
    expect(receivedSignal?.aborted).toBe(true);
  });

  test('cancels connect immediately when caller signal aborts and closes transport', async () => {
    let transportClosed = 0;
    const controller = new AbortController();
    const connector = new AiSdkMcpConnector({
      timeouts: { connectMs: 10_000 },
      buildTransport: () =>
        ({
          start: async () => {},
          send: async () => {},
          close: async () => {
            transportClosed += 1;
          },
        }) as never,
      createClient: (() => new Promise<MCPClient>(() => {})) as never,
    });

    const pending = connector.connect(STDIO_CONFIG, { signal: controller.signal });
    controller.abort(new Error('shutdown'));
    await expect(pending).rejects.toThrow('shutdown');
    expect(transportClosed).toBe(1);
  });
});

describe('AiSdkMcpConnection timeouts and AbortSignal forwarding', () => {
  function hungClient() {
    let capturedSignal: AbortSignal | undefined;
    const client: MCPClient = {
      listTools: (opts?: { options?: { signal?: AbortSignal } }) => {
        capturedSignal = opts?.options?.signal;
        return new Promise(() => {});
      },
      callTool: (args: { options?: { signal?: AbortSignal } }) => {
        capturedSignal = args.options?.signal;
        return new Promise(() => {});
      },
      listResources: (opts?: { options?: { signal?: AbortSignal } }) => {
        capturedSignal = opts?.options?.signal;
        return new Promise(() => {});
      },
      readResource: (args: { options?: { signal?: AbortSignal } }) => {
        capturedSignal = args.options?.signal;
        return new Promise(() => {});
      },
      close: async () => {},
    } as never;
    return { client, getSignal: () => capturedSignal };
  }

  test('listTools times out when server hangs', async () => {
    const { client, getSignal } = hungClient();
    const conn = new AiSdkMcpConnection('srv', client, { listToolsMs: 25 });
    await expect(conn.listTools()).rejects.toThrow();
    expect(getSignal()?.aborted).toBe(true);
  });

  test('callTool aborts on caller AbortSignal', async () => {
    const { client, getSignal } = hungClient();
    const conn = new AiSdkMcpConnection('srv', client, { callToolMs: 10_000 });
    const ac = new AbortController();
    const pending = conn.callTool('search', { q: 'x' }, { signal: ac.signal });
    ac.abort(new Error('run cancelled'));
    await expect(pending).rejects.toThrow('run cancelled');
    expect(getSignal()?.aborted).toBe(true);
  });

  test('listResources and readResource enforce timeouts', async () => {
    const { client } = hungClient();
    const conn = new AiSdkMcpConnection('srv', client, { resourceMs: 25 });
    await expect(conn.listResources()).rejects.toThrow();
    await expect(conn.readResource('file:///a')).rejects.toThrow();
  });

  test('createMcpTool and createMcpResourceTools forward ctx.signal', async () => {
    const seenSignals: Array<AbortSignal | undefined> = [];
    const conn: McpConnection = {
      serverId: 'srv',
      listTools: async () => [],
      callTool: async (_name, _input, options) => {
        seenSignals.push(options?.signal);
        return { ok: true };
      },
      listResources: async (_cursor, options) => {
        seenSignals.push(options?.signal);
        return { resources: [] };
      },
      readResource: async (_uri, options) => {
        seenSignals.push(options?.signal);
        return { contents: [] };
      },
      close: async () => {},
    };
    const ac = new AbortController();
    const ctx = { cwd: '/tmp', paths: { allow: [] }, signal: ac.signal };

    const mcpTool = createMcpTool({
      serverId: 'srv',
      prefix: 'srv__',
      raw: { name: 'ping', description: 'ping', inputSchema: { type: 'object' } },
      conn,
    });
    await mcpTool.execute({}, ctx);

    const [listTool, readTool] = createMcpResourceTools({
      serverId: 'srv',
      prefix: 'srv__',
      conn,
    });
    await listTool?.execute({}, ctx);
    await readTool?.execute({ uri: 'res://1' }, ctx);

    expect(seenSignals).toEqual([ac.signal, ac.signal, ac.signal]);
  });
});
