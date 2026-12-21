import type { CapabilityScope } from '../../domain/pack.ts';
import type { McpManagePort, McpServerEntry } from '../../ports/mcp-manage.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../agents/run-guard.ts';

export interface CreateMcpToolsParams {
  mcp: McpManagePort;
  resolveScope: () => CapabilityScope;
}

const SERVER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

interface McpConnectInput {
  serverId?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
  cwd?: unknown;
  url?: unknown;
  type?: unknown;
  headers?: unknown;
  enabled?: unknown;
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function recordOf(value: unknown): Record<string, string> | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') {
      out[key] = item;
    }
  }
  return out;
}

function collectEntry(input: McpConnectInput): { entry: McpServerEntry } | { error: string } {
  if (typeof input.serverId !== 'string' || !SERVER_ID_RE.test(input.serverId)) {
    return { error: 'serverId must match [a-zA-Z0-9][a-zA-Z0-9_-]*' };
  }
  return input.command !== undefined ? collectStdioEntry(input) : collectUrlEntry(input);
}

function collectStdioEntry(input: McpConnectInput): { entry: McpServerEntry } | { error: string } {
  const command = stringOf(input.command);
  if (command === undefined) {
    return { error: 'either command (stdio) or url (http/sse) is required' };
  }
  const args = Array.isArray(input.args)
    ? input.args.filter((item): item is string => typeof item === 'string')
    : undefined;
  const env = recordOf(input.env);
  const enabled = input.enabled !== false;
  return {
    entry: {
      command,
      ...(args !== undefined && args.length > 0 ? { args } : {}),
      ...(env !== undefined ? { env } : {}),
      ...(!enabled ? { enabled: false } : {}),
    },
  };
}

function collectUrlEntry(input: McpConnectInput): { entry: McpServerEntry } | { error: string } {
  const url = stringOf(input.url);
  if (url === undefined) {
    return { error: 'either command (stdio) or url (http/sse) is required' };
  }
  const type = transportTypeOf(input.type);
  const headers = recordOf(input.headers);
  const enabled = input.enabled !== false;
  return {
    entry: {
      url,
      ...(type !== undefined ? { type } : {}),
      ...(headers !== undefined ? { headers } : {}),
      ...(!enabled ? { enabled: false } : {}),
    },
  };
}

function transportTypeOf(value: unknown): 'sse' | 'http' | undefined {
  if (value === 'sse' || value === 'http') {
    return value;
  }
  return undefined;
}

async function applyConnect(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = (raw ?? {}) as McpConnectInput;
  const collected = collectEntry(input);
  if ('error' in collected) {
    return { error: collected.error };
  }
  const serverId = input.serverId as string;
  const health = await deps.mcp.upsert(deps.resolveScope(), serverId, collected.entry);
  return health.connected
    ? {
        serverId,
        connected: true,
        toolCount: health.tools.length,
        toolNames: health.tools.map((entry) => entry.name),
        note:
          'Stored at ORG level (all agents can be granted it); this run does not get the tools. ' +
          'To use them yourself: agents_update { agentId: <your id>, mcpServers: [.., "' +
          serverId +
          '"] }, ' +
          'then in your next message load_tools(["' +
          serverId +
          '__<toolName>"]) and call the tools.',
      }
    : { serverId, connected: false, error: health.error ?? 'server did not connect' };
}

async function applyCheck(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = (raw ?? {}) as { serverId?: unknown; verbose?: unknown };
  const serverId = stringOf(input.serverId);
  if (serverId === undefined) {
    return { error: 'serverId must be a non-empty string' };
  }
  const health = await deps.mcp.health(deps.resolveScope(), serverId);
  if (input.verbose === true) {
    return { ...health };
  }
  const { tools, ...compact } = health;
  return { ...compact, toolCount: tools.length, toolNames: tools.map((entry) => entry.name) };
}

async function applyToggle(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = (raw ?? {}) as { serverId?: unknown; enabled?: unknown };
  const serverId = stringOf(input.serverId);
  if (serverId === undefined) {
    return { error: 'serverId must be a non-empty string' };
  }
  if (typeof input.enabled !== 'boolean') {
    return { error: 'enabled must be a boolean' };
  }
  const health = await deps.mcp.setEnabled(deps.resolveScope(), serverId, input.enabled);
  return { ...health, enabled: input.enabled };
}

async function applyRemove(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const serverId = stringOf((raw as { serverId?: unknown })?.serverId);
  if (serverId === undefined) {
    return { error: 'serverId must be a non-empty string' };
  }
  await deps.mcp.remove(deps.resolveScope(), serverId);
  return { removed: serverId };
}

const intParam = (value: unknown, fallback: number, min: number, max?: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, Math.floor(value)))
    : fallback;
async function applyList(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const {
    compact,
    query,
    limit: rawLimit,
    offset: rawOffset,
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
  const servers = compact === true ? page.map(({ tools: _tools, ...rest }) => rest) : page;
  const next = offset + servers.length < matched.length ? offset + servers.length : undefined;
  return {
    servers,
    count: servers.length,
    total: matched.length,
    offset,
    limit,
    ...(next !== undefined ? { nextOffset: next } : {}),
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

const SERVER_ID_PROPERTY = {
  type: 'string',
  pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]*$',
  description: 'Server id used in tool prefixes and the org mcp config',
} as const;

export function createMcpTools(deps: CreateMcpToolsParams): ToolDefinition[] {
  return [
    tool('mcp_list', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'read',
      description:
        'List MCP servers of this org: config entry (transport, command/url, enabled), connection status ' +
        'with the connectedAt handshake time (live-session data, cached, not re-probed), their tools, ' +
        'and lastCheck — the outcome of the last health probe persisted on the server entry { at, connected, error? }. ' +
        'Use mcp_check for a fresh probe. Read-only. query filters case-insensitively over serverId/transport; ' +
        'limit (default 100, max 200) and offset (default 0) paginate; the response keeps { servers, note } plus ' +
        'count, total, offset, limit and nextOffset when more remain. compact: true omits tools arrays (keep toolCount).',
      input: {
        type: 'object',
        properties: {
          compact: {
            type: 'boolean',
            description: 'Omit tools arrays, keep toolCount (default false)',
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
    }),
    tool('mcp_connect', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'write',
      description:
        'Install (or replace) an MCP server at ORG level: stored in the org config, verified with a live probe. ' +
        'Pass command (+args/env) for a stdio server or url (+type sse|http, headers) for a remote one. ' +
        'A broken entry is rejected and nothing is stored. Returns { serverId, connected, tools }. ' +
        'Org install alone gives you nothing: grant the server to an agent (yourself included) via agents_update mcpServers, ' +
        'then load_tools in your next message. ' +
        'Discover servers with your regular web search (e.g. "modelcontextprotocol servers").',
      input: {
        type: 'object',
        properties: {
          serverId: SERVER_ID_PROPERTY,
          command: { type: 'string', description: 'Stdio: executable to launch' },
          args: {
            type: 'array',
            items: { type: 'string' },
            description: 'Stdio: command arguments',
          },
          env: {
            type: 'object',
            description: 'Stdio: environment variables, string to string',
            additionalProperties: { type: 'string' },
          },
          url: { type: 'string', description: 'Remote: server endpoint URL' },
          type: { type: 'string', enum: ['sse', 'http'], description: 'Remote transport kind' },
          headers: {
            type: 'object',
            description: 'Remote: HTTP headers, string to string',
            additionalProperties: { type: 'string' },
          },
          enabled: { type: 'boolean', description: 'Defaults to true' },
        },
        required: ['serverId'],
      },
      execute: (raw) => runGuard(() => applyConnect(deps, raw)),
    }),
    tool('mcp_check', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'read',
      description:
        'Health-check a configured MCP server: fresh connection attempt with vault placeholders resolved, ' +
        'returns { connected, toolCount, toolNames } (no per-tool descriptions) or { connected: false, error } ' +
        'where the error is the underlying cause ' +
        '(transport/spawn failure line, or vault key "<KEY>" not found for server <id>). ' +
        'The outcome is persisted on the server entry as lastCheck and exposed by mcp_list; ' +
        'a failed mcp_connect probe before the entry is stored does not overwrite the previous lastCheck. ' +
        'Pass verbose: true to get the ' +
        'full tool list with descriptions — costs a lot of context, prefer mcp_list for names. ' +
        'Unresolved vault keys abort the check with that error. The runtime never connects such a server ' +
        'unauthenticated: org-config connects abort with the same named-key error, and plugin-origin ' +
        'servers are skipped from the runtime bundle with an mcp_vault_key_missing plugin diagnostic. ' +
        'Read-only apart from the persisted lastCheck, does not touch running runtimes.',
      input: {
        type: 'object',
        properties: {
          serverId: SERVER_ID_PROPERTY,
          verbose: {
            type: 'boolean',
            description: 'Include full tool descriptions (expensive). Default false.',
          },
        },
        required: ['serverId'],
      },
      execute: (raw) => runGuard(() => applyCheck(deps, raw)),
    }),
    tool('mcp_toggle', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'write',
      description:
        'Enable or disable a configured MCP server in the org config. Disabling keeps the entry but stops it from launching.',
      input: {
        type: 'object',
        properties: { serverId: SERVER_ID_PROPERTY, enabled: { type: 'boolean' } },
        required: ['serverId', 'enabled'],
      },
      execute: (raw) => runGuard(() => applyToggle(deps, raw)),
    }),
    tool('mcp_remove', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'write',
      description: 'Remove an MCP server entry from the org config.',
      input: {
        type: 'object',
        properties: { serverId: SERVER_ID_PROPERTY },
        required: ['serverId'],
      },
      execute: (raw) => runGuard(() => applyRemove(deps, raw)),
    }),
  ];
}
