import { describe, expect, test } from 'bun:test';
import type { McpLastCheck } from '@harnesys/contracts';
import type {
  CapabilityScope,
  McpConnection,
  McpConnector,
  McpHealthReport,
  McpServerConfig,
  McpServerEntry,
  McpServerInfo,
} from 'harnesys';
import { OrgMcpPort } from '../../../domain/mcp/org-mcp.port.ts';
import { type OrgMcpManageDeps, OrgMcpManagePort } from './org-mcp-manage.port.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

interface Deps {
  config: OrgMcpPort;
  live: McpServerInfo[];
  upserts: Array<{ serverId: string; body: unknown }>;
  removed: string[];
  toggles: Array<{ serverId: string; enabled: boolean }>;
  applies: Array<{ serverId: string; entry: McpServerEntry | null }>;
  lastChecks: Array<{ serverId: string; check: unknown }>;
  lastCheckFails: boolean;
  bundleInvalidations: number;
}

function deps(servers: Array<Record<string, unknown>>, live: McpServerInfo[] = []): Deps {
  const state: Deps = {
    config: {} as OrgMcpPort,
    live,
    upserts: [],
    removed: [],
    toggles: [],
    applies: [],
    lastChecks: [],
    lastCheckFails: false,
    bundleInvalidations: 0,
  };
  state.config = {
    listConfig: () => ({ servers: servers as never }),
    upsert: (_orgId, serverId, body) => {
      state.upserts.push({ serverId, body });
      return servers[0] as never;
    },
    remove: (_orgId, serverId) => {
      state.removed.push(serverId);
    },
    setEnabled: (_orgId, serverId, enabled) => {
      state.toggles.push({ serverId, enabled });
      return { servers: servers as never };
    },
    setLastCheck: (_orgId, serverId, check) => {
      if (state.lastCheckFails) {
        throw new Error('disk full');
      }
      state.lastChecks.push({ serverId, check });
    },
  } as OrgMcpPort;
  return state;
}

function port(
  state: Deps,
  probe?: (serverId: string, entry: McpServerEntry) => Promise<McpHealthReport>,
) {
  return new OrgMcpManagePort({
    orgId: 'org-1',
    config: state.config,
    listLive: () => Promise.resolve(state.live),
    invalidateBundle: () => {
      state.bundleInvalidations += 1;
    },
    apply: (serverId, entry) => {
      state.applies.push({ serverId, entry });
      return Promise.resolve();
    },
    ...(probe !== undefined ? { probe } : {}),
  });
}

const okProbe = (serverId: string): McpHealthReport => ({
  serverId,
  connected: true,
  tools: [{ name: `${serverId}__ping`, description: 'ping' }],
});

function probeConnection(): McpConnection {
  return {
    serverId: 'probe',
    listTools: async () => [],
    callTool: async () => ({}),
    listResources: async () => ({ resources: [] }),
    readResource: async () => ({ contents: [] }),
    close: async () => {},
  };
}

function storedDeps(serverId: string, env: Record<string, string>): Deps {
  return deps([
    {
      serverId,
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      env,
      connected: false,
      toolCount: 0,
    },
  ]);
}

function probePort(state: Deps, extra: Partial<OrgMcpManageDeps>) {
  return new OrgMcpManagePort({
    orgId: 'org-1',
    config: state.config,
    listLive: () => Promise.resolve(state.live),
    invalidateBundle: () => {},
    apply: () => Promise.resolve(),
    ...extra,
  });
}

describe('OrgMcpManagePort', () => {
  test('upsert probes first, stores only on success, hot-applies to the live runtime', async () => {
    const state = deps([]);
    const manage = port(state, () => Promise.resolve(okProbe('docs')));
    const health = await manage.upsert(scope, 'docs', { command: 'npx', args: ['-y', 'x'] });
    expect(health.connected).toBe(true);
    expect(health.tools).toHaveLength(1);
    expect(state.upserts).toHaveLength(1);
    expect(state.applies).toEqual([
      { serverId: 'docs', entry: { command: 'npx', args: ['-y', 'x'] } },
    ]);
    expect(state.bundleInvalidations).toBe(1);
  });

  test('upsert refuses to store a broken server', async () => {
    const state = deps([]);
    const manage = port(state, () =>
      Promise.resolve({ serverId: 'bad', connected: false, tools: [], error: 'spawn failed' }),
    );
    await expect(manage.upsert(scope, 'bad', { command: 'nope' })).rejects.toThrow('spawn failed');
    expect(state.upserts).toHaveLength(0);
    expect(state.applies).toHaveLength(0);
  });

  test('upsert rejects disabled entries', async () => {
    const state = deps([]);
    const manage = port(state, () => Promise.resolve(okProbe('x')));
    await expect(manage.upsert(scope, 'x', { command: 'x', enabled: false })).rejects.toThrow(
      'mcp action "connect" stores enabled servers',
    );
    expect(state.upserts).toHaveLength(0);
  });

  test('remove and setEnabled write config and hot-apply', async () => {
    const state = deps([]);
    const manage = port(state, () => Promise.resolve(okProbe('s1')));
    await manage.remove(scope, 's1');
    await manage.setEnabled(scope, 's1', false);
    expect(state.removed).toEqual(['s1']);
    expect(state.toggles).toEqual([{ serverId: 's1', enabled: false }]);
    expect(state.applies).toEqual([
      { serverId: 's1', entry: null },
      { serverId: 's1', entry: null },
    ]);
  });

  test('setEnabled(true) hot-applies the stored entry and probes', async () => {
    const state = deps([
      {
        serverId: 's1',
        enabled: true,
        transport: 'stdio',
        command: 'npx',
        connected: false,
        toolCount: 0,
      },
    ]);
    const manage = port(state, () => Promise.resolve(okProbe('s1')));
    const health = await manage.setEnabled(scope, 's1', true);
    expect(health.connected).toBe(true);
    expect(state.applies).toEqual([{ serverId: 's1', entry: { command: 'npx' } }]);
  });

  test('setEnabled(false) reports disabled without probing', async () => {
    const state = deps([]);
    let probes = 0;
    const manage = port(state, () => {
      probes += 1;
      return Promise.resolve(okProbe('s1'));
    });
    const health = await manage.setEnabled(scope, 's1', false);
    expect(health).toEqual({ serverId: 's1', connected: false, tools: [], error: 'disabled' });
    expect(probes).toBe(0);
  });

  test('health of disabled server short-circuits; unknown server fails', async () => {
    const state = deps([
      {
        serverId: 'off',
        enabled: false,
        transport: 'stdio',
        command: 'npx',
        connected: false,
        toolCount: 0,
      },
    ]);
    const manage = port(state, () => Promise.resolve(okProbe('off')));
    expect(await manage.health(scope, 'off')).toEqual({
      serverId: 'off',
      connected: false,
      tools: [],
      error: 'disabled',
    });
    await expect(manage.health(scope, 'ghost')).rejects.toThrow('not configured');
  });

  test('list merges managed config with live status and live-only servers', async () => {
    const state = deps(
      [
        {
          serverId: 'docs',
          enabled: true,
          transport: 'stdio',
          command: 'npx',
          connected: false,
          toolCount: 0,
        },
      ],
      [
        {
          serverId: 'docs',
          transport: 'stdio',
          connected: true,
          tools: [{ name: 'd__a', description: '' }],
          resources: [],
        },
        {
          serverId: 'plugin:x',
          transport: 'http',
          connected: true,
          tools: [{ name: 'p__b', description: '' }],
          resources: [],
        },
      ],
    );
    const overview = await port(state).list(scope);
    expect(overview).toHaveLength(2);
    const docs = overview.find((row) => row.serverId === 'docs');
    expect(docs).toMatchObject({ managed: true, enabled: true, connected: true, toolCount: 1 });
    const plugin = overview.find((row) => row.serverId === 'plugin:x');
    expect(plugin).toMatchObject({ managed: false, connected: true });
  });

  test('health resolves vault placeholders before the probe connector sees them', async () => {
    const seen: McpServerConfig[] = [];
    const connector: McpConnector = {
      connect: (config) => {
        seen.push(config);
        return Promise.resolve(probeConnection());
      },
    };
    const manage = probePort(
      storedDeps('gh', { GITHUB_TOKEN: '$'.concat('{secret:GITHUB_TOKEN}') }),
      {
        vaultLookup: (key) => Promise.resolve(key === 'secret:GITHUB_TOKEN' ? 'gh_xxx' : null),
        connector,
      },
    );
    const health = await manage.health(scope, 'gh');
    expect(health.connected).toBe(true);
    expect(seen[0]?.transport).toMatchObject({ type: 'stdio', env: { GITHUB_TOKEN: 'gh_xxx' } });
  });

  test('health names a missing vault key instead of probing with an unresolved placeholder', async () => {
    let connects = 0;
    const connector: McpConnector = {
      connect: () => {
        connects += 1;
        return Promise.resolve(probeConnection());
      },
    };
    const state = storedDeps('proxy', {
      BRIGHTDATA_API_TOKEN: '$'.concat('{secret:BRIGHTDATA_TOKEN}'),
    });
    const manage = probePort(state, {
      vaultLookup: () => Promise.resolve(null),
      connector,
    });
    const health = await manage.health(scope, 'proxy');
    expect(health.connected).toBe(false);
    expect(health.tools).toEqual([]);
    expect(health.error).toContain(
      'vault key "secret:BRIGHTDATA_TOKEN" not found for server proxy',
    );
    expect(connects).toBe(0);
    expect(state.lastChecks).toHaveLength(1);
  });

  test('a failed probe reports the underlying connect error, not a generic one', async () => {
    const manage = probePort(storedDeps('gh', { GITHUB_TOKEN: 'plain' }), {
      vaultLookup: () => Promise.resolve('x'),
      connector: { connect: () => Promise.reject(new Error('spawn npx ENOENT')) },
    });
    expect(await manage.health(scope, 'gh')).toEqual({
      serverId: 'gh',
      connected: false,
      tools: [],
      error: 'spawn npx ENOENT',
    });
  });

  test('health persists the probe outcome as lastCheck; a write failure never breaks it', async () => {
    const state = storedDeps('gh', { GITHUB_TOKEN: 'plain' });
    const passing = probePort(state, {
      probe: async (serverId) => okProbe(serverId),
    });
    await passing.health(scope, 'gh');
    expect(state.lastChecks).toHaveLength(1);
    const okCheck = state.lastChecks[0]?.check as McpLastCheck;
    expect(okCheck.at).toBeGreaterThan(0);
    expect(okCheck.connected).toBe(true);
    expect(okCheck.error).toBeUndefined();
    const failing = probePort(state, {
      probe: async (serverId): Promise<McpHealthReport> => ({
        serverId,
        connected: false,
        tools: [],
        error: 'HTTP 403',
      }),
    });
    await failing.health(scope, 'gh');
    const lastCheck = state.lastChecks.at(-1)?.check as McpLastCheck;
    expect(lastCheck.connected).toBe(false);
    expect(lastCheck.error).toBe('HTTP 403');
    state.lastCheckFails = true;
    expect((await failing.health(scope, 'gh')).error).toBe('HTTP 403');
  });
});
