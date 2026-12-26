import { describe, expect, test } from 'bun:test';
import type { McpConnection, McpConnector } from '../application/mcp/mcp-connector.port.ts';
import { NOOP_LOGGER } from '../ports/logger.ts';
import { McpRegistry } from './mcp-registry.ts';

function liveConnection(serverId: string): McpConnection {
  return {
    serverId,
    listTools: async () => [],
    callTool: async () => ({}),
    listResources: async () => ({ resources: [] }),
    readResource: async () => ({ contents: [] }),
    close: async () => {},
  };
}

describe('McpRegistry start failures', () => {
  test('loadJson records the caught connect error per server and reload clears it on success', async () => {
    let fail = true;
    const connector: McpConnector = {
      connect: () =>
        fail
          ? Promise.reject(new Error('spawn npx ENOENT'))
          : Promise.resolve(liveConnection('files')),
    };
    const registry = new McpRegistry(connector, NOOP_LOGGER);
    await registry.loadJson({ mcpServers: { files: { command: 'npx' } } });
    expect(await registry.list()).toEqual([]);
    expect(registry.lastStartFailures()).toEqual({ files: 'spawn npx ENOENT' });
    fail = false;
    await registry.reload('files');
    expect(registry.lastStartFailures()).toEqual({});
    expect((await registry.list()).map((row) => row.serverId)).toEqual(['files']);
    await registry.closeAll();
  });

  test('non-error throws are stringified and forget drops the recorded failure', async () => {
    const connector: McpConnector = { connect: () => Promise.reject('HTTP 401 Unauthorized') };
    const registry = new McpRegistry(connector, NOOP_LOGGER);
    await registry.loadJson({ mcpServers: { api: { url: 'https://mcp.example.com/mcp' } } });
    expect(registry.lastStartFailures()).toEqual({ api: 'HTTP 401 Unauthorized' });
    await registry.forget('api');
    expect(registry.lastStartFailures()).toEqual({});
  });

  test('disabled entries start nothing and record no failure', async () => {
    let connects = 0;
    const connector: McpConnector = {
      connect: () => {
        connects += 1;
        return Promise.resolve(liveConnection('off'));
      },
    };
    const registry = new McpRegistry(connector, NOOP_LOGGER);
    await registry.loadJson({ mcpServers: { off: { command: 'npx', enabled: false } } });
    expect(connects).toBe(0);
    expect(registry.lastStartFailures()).toEqual({});
  });

  test('serializes concurrent apply, enable, reload, and closeAll without double connects or leaks', async () => {
    let connects = 0;
    let closes = 0;
    let gate: Promise<void> | undefined;
    let releaseGate: (() => void) | undefined;
    const connector: McpConnector = {
      async connect() {
        connects += 1;
        if (gate !== undefined) {
          await gate;
        }
        const conn = liveConnection('a');
        return {
          ...conn,
          listTools: async () => [],
          listResources: async () => ({ resources: [] }),
          readResource: async () => ({ contents: [] }),
          close: async () => {
            closes += 1;
          },
        };
      },
    };
    const registry = new McpRegistry(connector, NOOP_LOGGER);
    await Promise.all([
      registry.applyServer('a', { command: 'one' }),
      registry.applyServer('a', { command: 'one' }),
    ]);
    expect(connects).toBe(1);
    await Promise.all([
      registry.applyServer('a', { command: 'two' }),
      registry.applyServer('a', { command: 'two' }),
    ]);
    expect(connects).toBe(2);
    expect(closes).toBe(1);

    gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const applying = registry.applyServer('a', { command: 'three' });
    const closing = registry.closeAll();
    releaseGate?.();
    gate = undefined;
    await Promise.all([applying, closing]);
    expect(await registry.list()).toEqual([]);
    expect(connects).toBe(3);
    expect(closes).toBe(3);
  });
});
