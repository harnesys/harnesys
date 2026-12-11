import { describe, expect, test } from 'bun:test';
import { CORE_SERVICE_TOOLS } from '../../application/tool-availability.ts';
import type { AgentDetails } from '../../domain/agent-administration.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentsCatalogPort, PackInventoryGroup } from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { createToolsCatalogTool } from './tools-catalog-tool.ts';

const ctx = {} as ToolContext;

interface CatalogOut {
  scope?: string;
  agentId?: string;
  filters?: Record<string, unknown>;
  count?: number;
  total?: number;
  offset?: number;
  tools?: string[] | Array<Record<string, unknown>>;
  nextOffset?: number;
  note?: string;
  verification?: unknown;
  error?: string;
}

interface FakeState {
  inventoryCalls: number;
  detailsCalls: Array<{ scope: CapabilityScope; agentId: string }>;
}

function catalogDeps(options: {
  inventory?: PackInventoryGroup[];
  details?: AgentDetails | null;
  hasInventory?: boolean;
  hasDetails?: boolean;
}): { deps: CreateAgentsToolsParams; state: FakeState } {
  const state: FakeState = { inventoryCalls: 0, detailsCalls: [] };
  const agents: AgentsCatalogPort = {
    list: async () => [],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    ...(options.hasInventory === false
      ? {}
      : {
          packInventory: async () => {
            state.inventoryCalls += 1;
            if (options.inventory === undefined) {
              throw new Error('packInventory must not be called in agent scope');
            }
            return options.inventory;
          },
        }),
    ...(options.hasDetails === false
      ? {}
      : {
          getDetails: async (scope, agentId) => {
            state.detailsCalls.push({ scope, agentId });
            return options.details === undefined || options.details === null
              ? null
              : { ...options.details, sharedSourcePaths: [], sourceLevels: {} };
          },
        }),
  };
  return {
    deps: {
      agents,
      resolveScope: (): CapabilityScope => ({
        orgId: 'org-1',
        agentId: 'caller-1',
        hostId: 'host-1',
        sourceIds: [],
        threadId: 'thread-1',
      }),
    },
    state,
  };
}

const DEPLOY_INVENTORY: PackInventoryGroup[] = [
  {
    source: 'pack:files',
    availability: 'enabled',
    tools: [
      {
        name: 'read_file',
        description: 'read a file from disk',
        exposure: 'direct',
        source: 'pack:files',
        state: 'available',
        group: 'files',
      },
      {
        name: 'search_files',
        description: 'search file contents',
        exposure: 'deferred',
        source: 'pack:files',
        state: 'granted-deferred',
        group: 'files',
      },
    ],
  },
  {
    source: 'mcp:remote',
    availability: 'enabled',
    tools: [{ name: 'mcp_search', description: 'remote search tool' }],
    deferred: ['mcp_fetch'],
    disabledTools: [{ name: 'mcp_write', reason: 'disabled by the server' }],
  },
  {
    source: 'pack:off',
    availability: 'owner-disabled',
    reason: 'turned off',
    tools: [{ name: 'never_listed', description: 'no' }],
  },
];

const DEPLOY_NAMES = [
  ...new Set(['read_file', 'search_files', 'mcp_search', 'mcp_fetch', ...CORE_SERVICE_TOOLS]),
].sort();

function agentDetails(): AgentDetails {
  return {
    id: 'caller-1',
    name: 'Caller',
    role: 'dev',
    instructions: 'work',
    level: 'top',
    parentId: null,
    status: 'active',
    owner: null,
    budget: null,
    permissions: {},
    skills: [],
    tools: null,
    modeId: null,
    mode: null,
    exposure: { default: 'direct', direct: [], deferred: [] },
    modes: [],
    grants: [
      {
        name: 'read_file',
        exposure: 'direct',
        gate: 'allow',
        source: 'pack',
        state: 'available',
        group: 'files',
      },
      { name: 'mcp_write', exposure: null, gate: 'deny', source: 'mcp', state: 'owner-disabled' },
      {
        name: 'shell',
        exposure: 'deferred',
        gate: 'ask',
        source: 'pack',
        state: 'granted-deferred',
      },
    ],
    verification: {
      unverifiedTools: ['ghost_tool'],
      deadRefs: [{ kind: 'tool', name: 'ghost_tool', reason: 'no source provides it' }],
    },
  };
}

describe('tools_catalog deployment scope', () => {
  test('the default listing keeps the pre-change names across pages', async () => {
    const { deps } = catalogDeps({ inventory: DEPLOY_INVENTORY });
    const tool = createToolsCatalogTool(deps);
    const out = (await tool.execute({}, ctx)) as CatalogOut;
    expect(out.error).toBeUndefined();
    expect(out.scope).toBe('deployment');
    expect(out.filters).toEqual({});
    expect(out.count).toBe(out.total);
    expect(out.nextOffset).toBeUndefined();
    expect(out.note).toBeUndefined();
    expect([...(out.tools as string[])].sort()).toEqual(DEPLOY_NAMES);
    const collected: string[] = [];
    let offset = 0;
    for (;;) {
      const page = (await tool.execute({ limit: 3, offset }, ctx)) as CatalogOut;
      expect(page.count).toBe((page.tools as string[]).length);
      collected.push(...(page.tools as string[]));
      if (page.nextOffset === undefined) {
        break;
      }
      offset = page.nextOffset;
    }
    expect(new Set(collected).size).toBe(DEPLOY_NAMES.length);
    expect([...collected].sort()).toEqual(DEPLOY_NAMES);
  });

  test('query/exposure/state/source filters narrow rows and detail returns whole rows', async () => {
    const { deps } = catalogDeps({ inventory: DEPLOY_INVENTORY });
    const tool = createToolsCatalogTool(deps);
    const byQuery = (await tool.execute({ query: 'search' }, ctx)) as CatalogOut;
    expect([...(byQuery.tools as string[])].sort()).toEqual(['mcp_search', 'search_files']);
    expect(byQuery.total).toBe(2);
    const noExposure = (await tool.execute({ exposure: 'none' }, ctx)) as CatalogOut;
    expect(noExposure.tools).toEqual(['mcp_search']);
    const deferred = (await tool.execute({ state: 'granted-deferred' }, ctx)) as CatalogOut;
    expect([...(deferred.tools as string[])].sort()).toEqual(['mcp_fetch', 'search_files']);
    const bySource = (await tool.execute({ source: 'pack:files' }, ctx)) as CatalogOut;
    expect([...(bySource.tools as string[])].sort()).toEqual(['read_file', 'search_files']);
    expect(bySource.filters).toEqual({ source: 'pack:files' });
    const detail = (await tool.execute({ query: 'read_file', detail: true }, ctx)) as CatalogOut;
    const rows = detail.tools as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('read_file');
    expect(rows[0]?.description).toBe('read a file from disk');
    expect(rows[0]?.group).toBe('files');
    const empty = (await tool.execute({ query: 'zzz-nothing' }, ctx)) as CatalogOut;
    expect(empty.count).toBe(0);
    expect(empty.total).toBe(0);
    expect(empty.note).toContain('no tools match these filters');
  });

  test('the default window is 100 rows and nextOffset completes the listing', async () => {
    const inventory: PackInventoryGroup[] = [
      {
        source: 'pack:bulk',
        availability: 'enabled',
        tools: Array.from({ length: 120 }, (_unused, index) => ({
          name: `bulk_tool_${String(index).padStart(3, '0')}`,
          description: `bulk tool ${index}`,
          exposure: 'deferred' as const,
          source: 'pack:bulk',
          state: 'granted-deferred' as const,
        })),
      },
    ];
    const { deps } = catalogDeps({ inventory });
    const tool = createToolsCatalogTool(deps);
    const page1 = (await tool.execute({}, ctx)) as CatalogOut;
    expect(page1.count).toBe(100);
    expect(page1.total).toBe(123);
    expect(page1.offset).toBe(0);
    expect(page1.nextOffset).toBe(100);
    expect(page1.note).toContain('showing 100 of 123; continue with offset=100');
    const page2 = (await tool.execute({ offset: 100 }, ctx)) as CatalogOut;
    expect(page2.count).toBe(23);
    expect(page2.nextOffset).toBeUndefined();
    const all = [...(page1.tools as string[]), ...(page2.tools as string[])];
    expect(new Set(all).size).toBe(123);
  });
});

describe('tools_catalog agent scope', () => {
  test('rows come from getDetails grants with gates and verification, never packInventory', async () => {
    const { deps, state } = catalogDeps({ details: agentDetails() });
    const tool = createToolsCatalogTool(deps);
    const out = (await tool.execute({ scope: 'agent', detail: true }, ctx)) as CatalogOut;
    expect(out.error).toBeUndefined();
    expect(out.scope).toBe('agent');
    expect(out.agentId).toBe('caller-1');
    expect(state.inventoryCalls).toBe(0);
    expect(state.detailsCalls[0]?.agentId).toBe('caller-1');
    expect(state.detailsCalls[0]?.scope.orgId).toBe('org-1');
    expect(out.verification).toEqual({
      unverifiedTools: ['ghost_tool'],
      deadRefs: [{ kind: 'tool', name: 'ghost_tool', reason: 'no source provides it' }],
    });
    const rows = out.tools as Array<Record<string, unknown>>;
    expect(rows.map((row) => row.name)).toEqual(['mcp_write', 'read_file', 'shell']);
    expect(rows.find((row) => row.name === 'read_file')?.gate).toBe('allow');
    expect(JSON.stringify(rows)).not.toContain('description');
    const none = (await tool.execute({ scope: 'agent', exposure: 'none' }, ctx)) as CatalogOut;
    expect(none.tools).toEqual(['mcp_write']);
  });

  test('listing errors are actionable', async () => {
    const unknownTool = createToolsCatalogTool(catalogDeps({ details: null }).deps);
    const outUnknown = (await unknownTool.execute(
      { scope: 'agent', agentId: 'no-such-agent' },
      ctx,
    )) as CatalogOut;
    expect(outUnknown.error).toBe(
      'agent "no-such-agent" not found; call agents_list for exact ids',
    );
    const wrongScopeTool = createToolsCatalogTool(
      catalogDeps({ inventory: DEPLOY_INVENTORY }).deps,
    );
    const outWrong = (await wrongScopeTool.execute({ agentId: 'caller-1' }, ctx)) as CatalogOut;
    expect(outWrong.error).toBe('agentId is only valid with scope:"agent"');
    const noDetailsTool = createToolsCatalogTool(
      catalogDeps({ hasDetails: false, inventory: DEPLOY_INVENTORY }).deps,
    );
    const outNoDetails = (await noDetailsTool.execute({ scope: 'agent' }, ctx)) as CatalogOut;
    expect(outNoDetails.error).toBe(
      'this host does not provide per-agent details; use scope "deployment"',
    );
    const noInventoryTool = createToolsCatalogTool(catalogDeps({ hasInventory: false }).deps);
    const outNoInventory = (await noInventoryTool.execute({}, ctx)) as CatalogOut;
    expect(outNoInventory.error).toBe('the tool catalog is not available in this deployment');
  });

  test('invalid filters list the valid set and out-of-range values name the range', async () => {
    const { deps } = catalogDeps({ inventory: DEPLOY_INVENTORY });
    const tool = createToolsCatalogTool(deps);
    const badExposure = (await tool.execute({ exposure: 'defered' }, ctx)) as CatalogOut;
    expect(badExposure.error).toBe(
      'invalid exposure "defered"; valid: direct, deferred, none, all',
    );
    const badScope = (await tool.execute({ scope: 'agant' }, ctx)) as CatalogOut;
    expect(badScope.error).toBe('invalid scope "agant"; valid: deployment, agent');
    const badState = (await tool.execute({ state: 'deffered' }, ctx)) as CatalogOut;
    expect(badState.error).toContain(
      'invalid state "deffered"; valid: available, granted-deferred',
    );
    expect(badState.error).toContain(', all');
    const badLimit = (await tool.execute({ limit: 0 }, ctx)) as CatalogOut;
    expect(badLimit.error).toBe('limit must be an integer 1..500');
    const badOffset = (await tool.execute({ offset: -1 }, ctx)) as CatalogOut;
    expect(badOffset.error).toBe('offset must be an integer 0 or greater');
    const beyond = (await tool.execute({ offset: 99 }, ctx)) as CatalogOut;
    expect(beyond.error).toBe(
      'offset 99 is beyond this listing (total 7); use offset 0..6 or narrow with filters',
    );
    const boundary = (await tool.execute({ offset: 7 }, ctx)) as CatalogOut;
    expect(boundary.error).toBe(
      'offset 7 is beyond this listing (total 7); use offset 0..6 or narrow with filters',
    );
  });
});
