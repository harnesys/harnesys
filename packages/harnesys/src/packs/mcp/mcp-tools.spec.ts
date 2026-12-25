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
import { toolSideEffectFor } from '../../ports/tools.ts';
import { createMcpTools, MCP_ACTIONS } from './create-mcp-tools.ts';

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

function mcpTool(port: McpManagePort) {
  const tools = createMcpTools({
    mcp: port,
    resolveScope: scope,
  });
  const def = tools.find((t) => t.name === 'mcp');
  if (!def) {
    throw new Error('mcp tool missing');
  }
  return { tools, tool: def };
}

describe('mcp pack tools', () => {
  test('exposes one merged mcp tool with action enum and no old tool names', () => {
    const { tools, tool } = mcpTool(
      port({ serverId: 'x', connected: false, tools: [] }, { upserts: [] }),
    );
    expect(tools.map((t) => t.name)).toEqual(['mcp']);
    const actionSchema = (tool.input as { properties: Record<string, { enum?: string[] }> })
      .properties.action;
    expect(actionSchema?.enum).toEqual([...MCP_ACTIONS]);
    expect((tool.input as { required?: string[] }).required).toEqual(['action']);
  });

  test('declares mcp_manage operation and action-aware side effects, not mcp (never filtered by mcpServers)', () => {
    const { tool } = mcpTool(port({ serverId: 'x', connected: false, tools: [] }, { upserts: [] }));
    expect(tool.operations).toEqual(['mcp_manage']);
    expect(tool.operations?.includes('mcp')).toBe(false);
    expect(tool.sideEffect).toBe('write');
    expect(tool.gate).toBeUndefined();
    expect(toolSideEffectFor(tool, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'check' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'connect' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'toggle' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'remove' })).toBe('write');
  });

  test('unknown or missing action returns a clear error listing valid actions', async () => {
    const { tool } = mcpTool(port({ serverId: 'x', connected: true, tools: [] }, { upserts: [] }));
    const unknown = (await tool.execute({ action: 'bogus' }, ctx)) as { error: string };
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain('valid actions: list, connect, check, toggle, remove');
    const missing = (await tool.execute({}, ctx)) as { error: string };
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain('valid actions: list, connect, check, toggle, remove');
  });

  test('connect maps stdio fields and reports discovered tools', async () => {
    const calls: { upserts: UpsertCall[] } = { upserts: [] };
    const { tool } = mcpTool(
      port(
        { serverId: 'github', connected: true, tools: [{ name: 'gh__search', description: 's' }] },
        calls,
      ),
    );
    const out = (await tool.execute(
      {
        action: 'connect',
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
    const { tool } = mcpTool(port({ serverId: 'docs', connected: true, tools: [] }, calls));
    await tool.execute(
      { action: 'connect', serverId: 'docs', url: 'https://x/sse', type: 'sse' },
      ctx,
    );
    expect(calls.upserts[0]?.entry).toEqual({ url: 'https://x/sse', type: 'sse' });
  });

  test('connect rejects missing transport and bad serverId without upsert', async () => {
    const calls: { upserts: UpsertCall[] } = { upserts: [] };
    const { tool } = mcpTool(port({ serverId: 'x', connected: true, tools: [] }, calls));
    expect(await tool.execute({ action: 'connect', serverId: 'x' }, ctx)).toEqual({
      error: 'either command (stdio) or url (http/sse) is required',
    });
    expect(
      await tool.execute({ action: 'connect', serverId: 'bad id!', command: 'x' }, ctx),
    ).toEqual({
      error: 'serverId must match [a-zA-Z0-9][a-zA-Z0-9_-]*',
    });
    expect(calls.upserts).toEqual([]);
  });

  test('toggle validates enabled boolean; remove and check pass serverId through', async () => {
    const health: McpHealthReport = { serverId: 's1', connected: true, tools: [] };
    const { tool } = mcpTool(port(health, { upserts: [] }));
    expect(await tool.execute({ action: 'toggle', serverId: 's1', enabled: 'yes' }, ctx)).toEqual({
      error: 'enabled must be a boolean',
    });
    expect(
      await tool.execute({ action: 'toggle', serverId: 's1', enabled: false }, ctx),
    ).toMatchObject({
      connected: true,
      enabled: false,
    });
    expect(await tool.execute({ action: 'remove', serverId: 's1' }, ctx)).toEqual({
      removed: 's1',
    });
    expect(await tool.execute({ action: 'check', serverId: 's1' }, ctx)).toMatchObject({
      connected: true,
    });
    expect(await tool.execute({ action: 'check' }, ctx)).toEqual({
      error: 'serverId must be a non-empty string',
    });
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
    const { tool } = mcpTool(
      port({ serverId: 'brightdata', connected: false, tools: [] }, { upserts: [] }, [overview]),
    );
    const out = (await tool.execute({ action: 'list' }, ctx)) as Record<string, unknown>;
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
    const { tool } = mcpTool(
      port({ serverId: 'x', connected: true, tools: [] }, { upserts: [] }, overviews),
    );

    const all = (await tool.execute({ action: 'list' }, ctx)) as {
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

    const filtered = (await tool.execute({ action: 'list', query: 'STDIO' }, ctx)) as {
      servers: Array<Record<string, unknown>>;
      total: number;
    };
    expect(filtered.servers.map((server) => server.serverId)).toEqual(['beta']);
    expect(filtered.total).toBe(1);

    const page = (await tool.execute({ action: 'list', limit: 1, offset: 1 }, ctx)) as {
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

    const compact = (await tool.execute({ action: 'list', compact: true }, ctx)) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of compact.servers) {
      expect(server).not.toHaveProperty('tools');
      expect(server).toHaveProperty('toolCount');
      expect(server).toHaveProperty('serverId');
      expect(server).toHaveProperty('transport');
    }

    const noTools = (await tool.execute({ action: 'list', includeTools: false }, ctx)) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of noTools.servers) {
      expect(server).not.toHaveProperty('tools');
      expect(server).toHaveProperty('toolCount');
    }
    const compactWithTools = (await tool.execute(
      { action: 'list', compact: true, includeTools: true },
      ctx,
    )) as {
      servers: Array<Record<string, unknown>>;
    };
    for (const server of compactWithTools.servers) {
      expect(server).toHaveProperty('tools');
    }
    expect(validateToolInput(tool.input, { action: 'list', includeTools: false }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'list', includeTools: 'no' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'list', bogus: true }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, {}).ok).toBe(false);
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
    const { tool } = mcpTool(port(health, { upserts: [] }));
    const compact = (await tool.execute({ action: 'check', serverId: 's1' }, ctx)) as Record<
      string,
      unknown
    >;
    expect(compact.toolCount).toBe(2);
    expect(compact.toolNames).toEqual(['a__one', 'a__two']);
    expect(compact.tools).toBeUndefined();
    const verbose = (await tool.execute(
      { action: 'check', serverId: 's1', verbose: true },
      ctx,
    )) as Record<string, unknown>;
    expect((verbose.tools as Array<{ name: string }>).map((entry) => entry.name)).toEqual([
      'a__one',
      'a__two',
    ]);
  });
});
