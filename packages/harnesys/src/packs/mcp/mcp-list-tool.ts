import type { CapabilityScope } from '../../domain/pack.ts';
import type { McpManagePort, McpServerOverview } from '../../ports/mcp-manage.ts';

export interface McpListDeps {
  mcp: McpManagePort;
  resolveScope: () => CapabilityScope;
}

export const MCP_LIST_PROPERTIES = {
  compact: {
    type: 'boolean',
    description:
      'list only: omit tools arrays, keep toolCount (shorthand for includeTools:false; default false)',
  },
  includeTools: {
    type: 'boolean',
    description:
      'list only: include per-server { name, description } tools arrays. Default true unless compact:true; explicit value wins over compact.',
  },
  query: {
    type: 'string',
    description: 'list only: substring filter over serverId and transport',
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: 200,
    description: 'list only: max rows (default 100)',
  },
  offset: { type: 'integer', minimum: 0, description: 'list only: rows to skip (default 0)' },
} as const;

const intParam = (value: unknown, fallback: number, min: number, max?: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, Math.floor(value)))
    : fallback;

function withoutTools(server: McpServerOverview): Omit<McpServerOverview, 'tools'> {
  const { tools: _tools, ...rest } = server;
  return rest;
}

export async function applyMcpList(
  deps: McpListDeps,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const {
    compact,
    query,
    limit: rawLimit,
    offset: rawOffset,
    includeTools: rawIncludeTools,
  } = (raw ?? {}) as Record<string, unknown>;
  const all = await deps.mcp.list(deps.resolveScope());
  const needle = typeof query === 'string' ? query.toLowerCase() : undefined;
  const matched = needle
    ? all.filter((server) =>
        `${server.serverId} ${server.transport}`.toLowerCase().includes(needle),
      )
    : all;
  const limit = intParam(rawLimit, 100, 1, 200);
  const offset = intParam(rawOffset, 0, 0);
  const page = matched.slice(offset, offset + limit);
  const includeTools = typeof rawIncludeTools === 'boolean' ? rawIncludeTools : compact !== true;
  const servers = includeTools ? page : page.map(withoutTools);
  const next = offset + servers.length < matched.length ? offset + servers.length : undefined;
  return {
    servers,
    count: servers.length,
    total: matched.length,
    offset,
    limit,
    ...(next === undefined ? {} : { nextOffset: next }),
    note:
      'managed=true entries come from the org mcp config and can be edited with mcp action connect/toggle/remove. ' +
      'Grant servers to an agent via agent_change_set changes.mcpServers. ' +
      'connected reflects the live client connection established at connectedAt (epoch ms); ' +
      'it is live-session data, not re-probed per call, so a server that died or lost credentials after that still shows connected:true. ' +
      'lastCheck is the persisted outcome of the last health probe { at: epoch ms, connected, error? } — ' +
      'its error text is the freshest reason a server was unreachable. ' +
      'Before routing work through a server, confirm it with mcp action check (fresh probe, also persisted as lastCheck).',
  };
}
