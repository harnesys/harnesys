import { describe, expect, test } from 'bun:test';
import type { McpConnection, McpServerConfig } from 'harnesys';
import { FakeConnector, GatedConnector, ORG, packOf, setup } from './capability-host.fixtures.ts';

describe('CapabilityHost live reconciliation', () => {
  test('skill changes are visible immediately through the live registry and reuse the base registry object', async () => {
    const { plugins, hosts } = setup();
    const first = await hosts.current(ORG);
    expect(await first.plugin.skills.list()).toMatchObject([{ name: 'skill0' }]);

    plugins.invalidateSkills(ORG);
    const second = await hosts.current(ORG);

    expect(second.revision).toBeGreaterThan(first.revision);
    expect(await second.plugin.skills.list()).toMatchObject([{ name: 'skill1' }]);
    // The old state keeps its immutable tool registry snapshot; steps reuse it unless tools change.
    expect(second.baseRegistry).toBe(first.baseRegistry);
    expect(second.packRegistrations).toBe(first.packRegistrations);
  });

  test('pack registry revisions swap the pack snapshot without touching MCP wiring', async () => {
    const { packs, connector, hosts } = setup();
    const first = await hosts.current(ORG);

    packs.register('demo.pack', packOf('demo.pack'));
    const second = await hosts.current(ORG);

    expect(second.revision).toBeGreaterThan(first.revision);
    expect(first.packRegistrations).toEqual([]);
    expect(second.packRegistrations.map((entry) => entry.pack.name)).toEqual(['demo.pack']);
    expect(second.baseRegistry).toBe(first.baseRegistry);
    expect(connector.connects).toEqual([]);
  });

  test('MCP servers connect once per config, swaps close old clients, and shutdown closes everything', async () => {
    const { plugins, connector, hosts } = setup();
    plugins.setMcp(ORG, {
      mcpServers: { alpha: { command: 'alpha-bin', args: ['--serve'] } },
    });

    const first = await hosts.current(ORG);
    expect(connector.connects).toHaveLength(1);
    expect([...first.baseRegistry.keys()]).toContain('alpha__echo');

    // A plugin version bump with the same server config reuses the pooled connection.
    plugins.invalidate(ORG);
    const same = await hosts.current(ORG);
    expect(connector.connects).toHaveLength(1);
    expect(same.revision).toBeGreaterThan(first.revision);

    // Replacing the config closes the old client and swaps in the new tools.
    plugins.setMcp(ORG, {
      mcpServers: { alpha: { command: 'alpha-bin', args: ['--v2'] } },
    });
    plugins.invalidate(ORG);
    const replaced = await hosts.current(ORG);
    expect(connector.connects).toHaveLength(2);
    expect(connector.closes).toEqual(['alpha']);
    expect([...replaced.baseRegistry.keys()]).toContain('alpha__echo');
    expect([...same.baseRegistry.keys()]).toContain('alpha__echo');

    // Removing the server closes its connection and the next snapshot loses its tools.
    plugins.setMcp(ORG, { mcpServers: {} });
    plugins.invalidate(ORG);
    const removed = await hosts.current(ORG);
    expect(connector.closes).toEqual(['alpha', 'alpha']);
    expect([...removed.baseRegistry.keys()]).not.toContain('alpha__echo');

    await hosts.closeAll();
    expect(connector.closes).toHaveLength(2);
  });

  test('listMcp exposes failed server start errors and clears them after a successful restart', async () => {
    let fail = true;
    class FlakyConnector extends FakeConnector {
      override async connect(config: McpServerConfig): Promise<McpConnection> {
        if (fail) {
          throw new Error('HTTP 401 Unauthorized');
        }
        return await super.connect(config);
      }
    }
    const { plugins, hosts } = setup(new FlakyConnector());
    plugins.setMcp(ORG, {
      mcpServers: { api: { url: 'https://mcp.example.com/sse', type: 'sse' } },
    });

    expect(await hosts.listMcp(ORG)).toEqual([
      {
        serverId: 'api',
        transport: 'sse',
        connected: false,
        tools: [],
        resources: [],
        error: 'HTTP 401 Unauthorized',
      },
    ]);

    fail = false;
    plugins.restartMcp(ORG);
    const ok = await hosts.listMcp(ORG);
    expect(ok).toMatchObject([{ serverId: 'api', connected: true }]);
    expect(ok[0]?.error).toBeUndefined();
  });

  test('restartMcp reconnects unchanged server configs without plugin invalidation', async () => {
    const { plugins, connector, hosts } = setup();
    plugins.setMcp(ORG, { mcpServers: { alpha: { command: 'alpha-bin' } } });
    await hosts.current(ORG);
    expect(connector.connects).toHaveLength(1);

    plugins.restartMcp(ORG);
    const reloaded = await hosts.current(ORG);
    expect(connector.connects).toHaveLength(2);
    expect(connector.closes).toEqual(['alpha']);
    expect([...reloaded.baseRegistry.keys()]).toContain('alpha__echo');
  });

  test('plugin invalidation plus restartMcp reconnects each server once', async () => {
    const { plugins, connector, hosts } = setup();
    plugins.setMcp(ORG, { mcpServers: { alpha: { command: 'alpha-bin' } } });
    await hosts.current(ORG);
    expect(connector.connects).toHaveLength(1);

    plugins.setMcp(ORG, {
      mcpServers: {
        alpha: { command: 'alpha-bin' },
        beta: { command: 'beta-bin' },
      },
    });
    plugins.invalidate(ORG);
    plugins.restartMcp(ORG);
    const state = await hosts.current(ORG);
    expect(connector.connects).toHaveLength(3);
    expect(connector.closes).toEqual(['alpha']);
    expect([...state.baseRegistry.keys()]).toEqual(
      expect.arrayContaining(['alpha__echo', 'beta__echo']),
    );
  });

  test('close waits for an in-flight MCP apply, closes the client, and rejects later reads', async () => {
    const connector = new GatedConnector();
    const { hosts } = setup(connector);
    const host = hosts.host(ORG);
    const adding = host.applyMcp('gated', { command: 'gated-bin' });
    await connector.started;
    const closing = host.close();
    const closingAgain = host.close();
    expect(closingAgain).toBe(closing);
    await Promise.resolve();
    connector.release();
    await adding;
    await closing;

    expect(connector.connects).toHaveLength(1);
    expect(connector.closes).toEqual(['gated']);
    await expect(host.current()).rejects.toThrow('closed');
  });

  test('a failed refresh rejects cleanly without breaking the next operation', async () => {
    const { plugins, hosts } = setup();
    plugins.failNextSnapshot = new Error('snapshot failed');
    await expect(hosts.current(ORG)).rejects.toThrow('snapshot failed');
    const state = await hosts.current(ORG);
    expect(state.revision).toBeGreaterThan(0);
  });

  test('direct MCP apply atomically swaps the live registry and closes removed clients', async () => {
    const { connector, hosts } = setup();
    const before = await hosts.current(ORG);
    expect(before.baseRegistry.size).toBe(0);

    await hosts.applyMcp(ORG, 'beta', { command: 'beta-bin' });
    const added = await hosts.current(ORG);
    expect(added.revision).toBeGreaterThan(before.revision);
    expect([...added.baseRegistry.keys()]).toContain('beta__echo');
    expect([...before.baseRegistry.keys()]).not.toContain('beta__echo');

    await hosts.applyMcp(ORG, 'beta', null);
    const removed = await hosts.current(ORG);
    expect([...removed.baseRegistry.keys()]).not.toContain('beta__echo');
    expect(connector.closes).toEqual(['beta']);
  });

  test('fast-paths current() without calling plugins.snapshot when versions and settings version match', async () => {
    const { plugins, settings, packs, hosts } = setup();
    let settingsVer = 1;
    settings.version = () => settingsVer;

    let snapshotCalls = 0;
    const originalSnapshot = plugins.snapshot.bind(plugins);
    plugins.snapshot = async (orgId: string) => {
      snapshotCalls += 1;
      return originalSnapshot(orgId);
    };

    const first = await hosts.current(ORG);
    expect(snapshotCalls).toBe(1);

    // Repeated current() calls hit the synchronous fast-path.
    const second = await hosts.current(ORG);
    const third = await hosts.current(ORG);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(snapshotCalls).toBe(1);

    // Settings version bump invalidates the fast-path and refreshes state.
    await settings.set(ORG, { timezone: 'America/New_York' });
    settingsVer += 1;
    const afterSettings = await hosts.current(ORG);
    expect(snapshotCalls).toBe(2);
    expect(afterSettings.revision).toBeGreaterThan(first.revision);
    expect(afterSettings.settings?.timezone).toBe('America/New_York');

    // Pack revision bump also invalidates the fast-path.
    packs.register('fast.pack', packOf('fast.pack'));
    const afterPack = await hosts.current(ORG);
    expect(snapshotCalls).toBe(3);
    expect(afterPack.revision).toBeGreaterThan(afterSettings.revision);
  });
});
