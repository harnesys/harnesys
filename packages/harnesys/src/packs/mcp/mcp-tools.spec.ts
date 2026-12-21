import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  McpHealthReport,
  McpManagePort,
  McpServerEntry,
  McpServerOverview,
} from '../../ports/mcp-manage.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createMcpTools } from './create-mcp-tools.ts';

const ctx = {} as ToolContext;

function scope(): CapabilityScope {
  return { orgId: 'org-1', agentId: 'agent-1', sourceIds: [], threadId: 'thread-1' };
}

interface UpsertCall {
  serverId: string;
  entry: McpServerEntry;
}

function port(
  health: McpHealthReport,
  calls: { upserts: UpsertCall[] },
  overviews: McpServerOverview[] = [],
): McpManagePort {
  return {
    list: async () => overviews,
    upsert: async (_scope, serverId, entry) => {
      calls.upserts.push({ serverId, entry });
      return health;
    },
    remove: async () => {},
    setEnabled: async () => health,
    health: async () => health,
  };
}

function toolsOf(port: McpManagePort) {
  const tools = createMcpTools({
    mcp: port,
    resolveScope: scope,
  });
  const named = (name: string) => {
    const def = tools.find((t) => t.name === name);
    if (!def) {
      throw new Error(`${name} tool missing`);
    }
    return def;
  };
  return {
    list: named('mcp_list'),
    connect: named('mcp_connect'),
    check: named('mcp_check'),
    toggle: named('mcp_toggle'),
    remove: named('mcp_remove'),
  };
}

describe('mcp pack tools', () => {
  test('tools declare mcp_manage operation, not mcp (never filtered by mcpServers)', () => {
    const { list } = toolsOf(port({ serverId: 'x', connected: false, tools: [] }, { upserts: [] }));
    expect(list.operations).toEqual(['mcp_manage']);
    expect(list.operations?.includes('mcp')).toBe(false);
  });

  test('connect maps stdio fields and reports discovered tools', async () => {
    const calls: { upserts: UpsertCall[] } = { upserts: [] };
    const { connect } = toolsOf(
      port(
        { serverId: 'github', connected: true, tools: [{ name: 'gh__search', description: 's' }] },
        calls,
      ),
    );
    const out = (await connect.execute(
      {
        serverId: 'github',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: 't' },
      },
      ctx,
    )) as Record<string, unknown>;
    expect(out.connected).toBe(true);
    expect(out.toolCount).toBe(1);
    expect(calls.upserts[0]?.entry).toEqual({
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: { GITHUB_TOKEN: 't' },
    });
  });

  test('connect maps url fields and sse type', async () => {
    const calls: { upserts: UpsertCall[] } = { upserts: [] };
    const { connect } = toolsOf(port({ serverId: 'docs', connected: true, tools: [] }, calls));
    await connect.execute({ serverId: 'docs', url: 'https://x/sse', type: 'sse' }, ctx);
    expect(calls.upserts[0]?.entry).toEqual({ url: 'https://x/sse', type: 'sse' });
  });

  test('connect rejects missing transport and bad serverId without upsert', async () => {
    const calls: { upserts: UpsertCall[] } = { upserts: [] };
    const { connect } = toolsOf(port({ serverId: 'x', connected: true, tools: [] }, calls));
    expect(await connect.execute({ serverId: 'x' }, ctx)).toEqual({
      error: 'either command (stdio) or url (http/sse) is required',
    });
    expect(await connect.execute({ serverId: 'bad id!', command: 'x' }, ctx)).toEqual({
      error: 'serverId must match [a-zA-Z0-9][a-zA-Z0-9_-]*',
    });
    expect(calls.upserts).toEqual([]);
  });

  test('toggle validates enabled boolean; remove and check pass serverId through', async () => {
    const health: McpHealthReport = { serverId: 's1', connected: true, tools: [] };
    const { toggle, remove, check } = toolsOf(port(health, { upserts: [] }));
    expect(await toggle.execute({ serverId: 's1', enabled: 'yes' }, ctx)).toEqual({
      error: 'enabled must be a boolean',
    });
    expect(await toggle.execute({ serverId: 's1', enabled: false }, ctx)).toMatchObject({
      connected: true,
      enabled: false,
    });
    expect(await remove.execute({ serverId: 's1' }, ctx)).toEqual({ removed: 's1' });
    expect(await check.execute({ serverId: 's1' }, ctx)).toMatchObject({ connected: true });
    expect(await check.execute({}, ctx)).toEqual({ error: 'serverId must be a non-empty string' });
  });

  test('list reports lastCheck from the persisted probe outcome and the note explains it', async () => {
    const overview: McpServerOverview = {
      serverId: 'brightdata',
      transport: 'http',
      managed: true,
      enabled: true,
      connected: false,
      toolCount: 0,
      tools: [],
      lastCheck: {
        at: 1732759200000,
        connected: false,
        error: 'vault key "secret:BRIGHTDATA_TOKEN" not found for server brightdata',
      },
    };
    const { list } = toolsOf(
      port({ serverId: 'brightdata', connected: false, tools: [] }, { upserts: [] }, [overview]),
    );
    const out = (await list.execute({}, ctx)) as Record<string, unknown>;
    const servers = out.servers as Array<{ lastCheck?: { at: number; error?: string } }>;
    expect(servers[0]?.lastCheck?.at).toBe(1732759200000);
    expect(servers[0]?.lastCheck?.error).toContain('secret:BRIGHTDATA_TOKEN');
    expect(String(out.note)).toContain('lastCheck');
  });

  test('list supports query filtering, pagination metadata and compact rows', async () => {
    const overviews: McpServerOverview[] = [
      {
        serverId: 'alpha',
        transport: 'http',
        managed: true,
        enabled: true,
        connected: true,
        toolCount: 1,
        tools: [{ name: 'alpha__one', description: 'big description' }],
      },
      {
        serverId: 'beta',
        transport: 'stdio',
        managed: false,
        enabled: false,
        connected: false,
        toolCount: 2,
        tools: [
          { name: 'beta__one', description: 'one' },
          { name: 'beta__two', description: 'two' },
        ],
      },
    ];
    const { list } = toolsOf(
      port({ serverId: 'x', connected: true, tools: [] }, { upserts: [] }, overviews),
    );

    const all = (await list.execute({}, ctx)) as {
      servers: Array<Record<string, unknown>>;
      note: string;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(all.servers).toHaveLength(2);
    expect(all.servers[0]).toHaveProperty('tools');
    expect(all).toMatchObject({ count: 2, total: 2, offset: 0, limit: 100 });
    expect(all).not.toHaveProperty('nextOffset');
    expect(typeof all.note).toBe('string');

    const filtered = (await list.execute({ query: 'STDIO' }, ctx)) as {
      servers: Array<Record<string, unknown>>;
      total: number;
    };
    expect(filtered.servers.map((server) => server.serverId)).toEqual(['beta']);
    expect(filtered.total).toBe(1);

    const page = (await list.execute({ limit: 1, offset: 1 }, ctx)) as {
      servers: Array<Record<string, unknown>>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(page.servers.map((server) => server.serverId)).toEqual(['beta']);
    expect(page).toMatchObject({ count: 1, total: 2, offset: 1, limit: 1 });
    expect(page).not.toHaveProperty('nextOffset');

    const compact = (await list.execute({ compact: true }, ctx)) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of compact.servers) {
      expect(server).not.toHaveProperty('tools');
      expect(server).toHaveProperty('toolCount');
      expect(server).toHaveProperty('serverId');
      expect(server).toHaveProperty('transport');
    }

    const noTools = (await list.execute({ includeTools: false }, ctx)) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of noTools.servers) {
      expect(server).not.toHaveProperty('tools');
      expect(server).toHaveProperty('toolCount');
    }
    const compactWithTools = (await list.execute({ compact: true, includeTools: true }, ctx)) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of compactWithTools.servers) {
      expect(server).toHaveProperty('tools');
    }
    expect(validateToolInput(list.input, { includeTools: false }).ok).toBe(true);
    expect(validateToolInput(list.input, { includeTools: 'no' }).ok).toBe(false);
    expect(validateToolInput(list.input, { bogus: true }).ok).toBe(false);
  });

  test('check is compact by default and full on verbose', async () => {
    const health: McpHealthReport = {
      serverId: 's1',
      connected: true,
      tools: [
        { name: 'a__one', description: 'long description '.repeat(10) },
        { name: 'a__two', description: 'long description '.repeat(10) },
      ],
    };
    const { check } = toolsOf(port(health, { upserts: [] }));
    const compact = (await check.execute({ serverId: 's1' }, ctx)) as Record<string, unknown>;
    expect(compact.toolCount).toBe(2);
    expect(compact.toolNames).toEqual(['a__one', 'a__two']);
    expect(compact.tools).toBeUndefined();
    const verbose = (await check.execute({ serverId: 's1', verbose: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect((verbose.tools as Array<{ name: string }>).map((tool) => tool.name)).toEqual([
      'a__one',
      'a__two',
    ]);
  });
});
