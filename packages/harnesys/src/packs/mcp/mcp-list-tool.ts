import type { CapabilityScope } from '../../domain/pack.ts';
import type { McpManagePort, McpServerOverview } from '../../ports/mcp-manage.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../agents/run-guard.ts';

interface McpListDeps {
  mcp: McpManagePort;
  resolveScope: () => CapabilityScope;
}

const intParam = (value: unknown, fallback: number, min: number, max?: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, Math.floor(value)))
    : fallback;

function withoutTools(server: McpServerOverview): Omit<McpServerOverview, 'tools'> {
  const { tools: _tools, ...rest } = server;
  return rest;
}

async function applyList(deps: McpListDeps, raw: unknown): Promise<Record<string, unknown>> {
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
      'managed=true entries come from the org mcp config and can be edited with mcp_connect/mcp_toggle/mcp_remove. ' +
      'Grant servers to an agent via agents_update mcpServers. ' +
      'connected reflects the live client connection established at connectedAt (epoch ms); ' +
      'it is live-session data, not re-probed per call, so a server that died or lost credentials after that still shows connected:true. ' +
      'lastCheck is the persisted outcome of the last health probe { at: epoch ms, connected, error? } — ' +
      'its error text is the freshest reason a server was unreachable. ' +
      'Before routing work through a server, confirm it with mcp_check (fresh probe, also persisted as lastCheck).',
  };
}

export function createMcpListTool(deps: McpListDeps): ToolDefinition {
  return tool('mcp_list', {
    group: 'mcp',
    operations: ['mcp_manage'],
    sideEffect: 'read',
    description:
      'List MCP servers of this org: config entry (transport, command/url, enabled), connection status ' +
      'with the connectedAt handshake time (live-session data, cached, not re-probed), their tools, ' +
      'and lastCheck — the outcome of the last health probe persisted on the server entry { at, connected, error? }. ' +
      'Use mcp_check for a fresh probe. Read-only. query filters case-insensitively over serverId/transport; ' +
      'limit (default 100, max 200) and offset (default 0) paginate; the response keeps { servers, note } plus ' +
      'count, total, offset, limit and nextOffset when more remain. includeTools (default true unless compact: true) ' +
      'controls the per-server { name, description } tools arrays; false omits them while keeping toolCount; ' +
      'compact: true is shorthand for includeTools: false, and an explicit includeTools overrides it.',
    input: {
      type: 'object',
      properties: {
        compact: {
          type: 'boolean',
          description:
            'Omit tools arrays, keep toolCount (shorthand for includeTools:false; default false)',
        },
        includeTools: {
          type: 'boolean',
          description:
            'Include per-server { name, description } tools arrays. Default true unless compact:true; explicit value wins over compact.',
        },
        query: { type: 'string', description: 'Substring filter over serverId and transport' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Max rows (default 100)',
        },
        offset: { type: 'integer', minimum: 0, description: 'Rows to skip (default 0)' },
      },
      additionalProperties: false,
    },
    execute: (raw) => runGuard(() => applyList(deps, raw)),
  });
}
