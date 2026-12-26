import type { CapabilityScope } from '../../domain/pack.ts';
import type { McpManagePort, McpServerEntry } from '../../ports/mcp-manage.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../agents/run-guard.ts';
import { applyMcpList, MCP_LIST_PROPERTIES } from './mcp-list-tool.ts';

export interface CreateMcpToolsParams {
  mcp: McpManagePort;
  resolveScope: () => CapabilityScope;
}

export const MCP_ACTIONS = ['list', 'connect', 'check', 'toggle', 'remove'] as const;
export type McpAction = (typeof MCP_ACTIONS)[number];

const SERVER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

interface McpToolInput {
  action?: unknown;
  serverId?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
  cwd?: unknown;
  url?: unknown;
  type?: unknown;
  headers?: unknown;
  enabled?: unknown;
  verbose?: unknown;
  compact?: unknown;
  includeTools?: unknown;
  query?: unknown;
  limit?: unknown;
  offset?: unknown;
}

function hasAction(value: unknown): value is McpAction {
  return typeof value === 'string' && (MCP_ACTIONS as readonly unknown[]).includes(value);
}

function actionOf(raw: unknown): unknown {
  return raw !== null && typeof raw === 'object' ? (raw as { action?: unknown }).action : undefined;
}

function isReadAction(action: unknown): boolean {
  return action === 'list' || action === 'check';
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return (
    `unknown action: ${shown}; valid actions: ${MCP_ACTIONS.join(', ')}. ` +
    'Use action "list" to read servers, "connect" to register or replace one, ' +
    '"check" to probe one, "toggle" to enable/disable one, or "remove" to delete an entry.'
  );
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

function collectEntry(input: McpToolInput): { entry: McpServerEntry } | { error: string } {
  if (typeof input.serverId !== 'string' || !SERVER_ID_RE.test(input.serverId)) {
    return { error: 'serverId must match [a-zA-Z0-9][a-zA-Z0-9_-]*' };
  }
  return input.command !== undefined ? collectStdioEntry(input) : collectUrlEntry(input);
}

function collectStdioEntry(input: McpToolInput): { entry: McpServerEntry } | { error: string } {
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

function collectUrlEntry(input: McpToolInput): { entry: McpServerEntry } | { error: string } {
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
  const input = (raw ?? {}) as McpToolInput;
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
          'Stored at ORG level (all agents can be granted it); grants control access, not the connection. ' +
          'This run picks up the live tools on its next step only if its agent already grants this server. ' +
          'To grant it yourself: agent_change_set { agentId: <your id>, changes: { mcpServers: [.., "' +
          serverId +
          '"] } }; applied grants take effect from the next run, then load_tools(["' +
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

async function executeMcp(
  deps: CreateMcpToolsParams,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = (raw ?? {}) as McpToolInput;
  const action = input.action;
  if (!hasAction(action)) {
    return { error: invalidActionError(action) };
  }
  if (action === 'list') {
    return await applyMcpList(deps, raw);
  }
  if (action === 'connect') {
    return await applyConnect(deps, raw);
  }
  if (action === 'check') {
    return await applyCheck(deps, raw);
  }
  if (action === 'toggle') {
    return await applyToggle(deps, raw);
  }
  return await applyRemove(deps, raw);
}

const SERVER_ID_PROPERTY = {
  type: 'string',
  pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]*$',
  description:
    'Server id used in tool prefixes and the org mcp config (connect/check/toggle/remove).',
} as const;

const MCP_DESCRIPTION =
  'Manage org-level MCP servers by action. ' +
  'action "list": list servers with config (transport, command/url, enabled), cached connection status ' +
  'with connectedAt (live-session data, not re-probed), their tools, and lastCheck — the persisted outcome of the ' +
  'last health probe { at, connected, error? }; response { servers, note, count, total, offset, limit, nextOffset? }; ' +
  'query filters case-insensitively over serverId/transport, limit 1..200 (default 100), offset default 0; ' +
  'includeTools (default true unless compact:true) controls per-server { name, description } tools arrays ' +
  '(false keeps toolCount; explicit value wins over compact). Read-only. ' +
  'action "connect": install (or replace) a server at ORG level, verified with a live probe; pass command (+args/env) ' +
  'for stdio or url (+type sse|http, headers) for remote; a broken entry is rejected and nothing is stored; ' +
  'returns { serverId, connected, toolCount, toolNames, note? } or { serverId, connected: false, error }. ' +
  'Org install alone gives you nothing: grant it to an agent (yourself included) via agent_change_set changes.mcpServers ' +
  '(applied grants take effect from the next run); already-granted servers pick up live tool changes on the next step. ' +
  'Then load_tools with the exact names. Discover servers with your regular web search (e.g. "modelcontextprotocol servers"). ' +
  'action "check": fresh health probe with vault placeholders resolved; returns { connected, toolCount, toolNames } ' +
  '(no per-tool descriptions) or { connected: false, error } where the error is the underlying cause ' +
  '(transport/spawn failure line, or vault key "<KEY>" not found for server <id>); persisted on the entry as lastCheck ' +
  'and exposed by action "list"; a failed connect probe before the entry is stored does not overwrite the previous lastCheck; ' +
  'verbose:true returns the full tool list with descriptions — costs a lot of context, prefer action "list" for names; ' +
  'unresolved vault keys abort the check with that error (org-config connects abort too; plugin-origin servers are skipped ' +
  'with an mcp_vault_key_missing plugin diagnostic). Read-only apart from the persisted lastCheck, does not touch running runtimes. ' +
  'action "toggle": enable or disable a server in the org config; disabling keeps the entry but stops it launching. ' +
  'action "remove": remove an entry from the org config; use action "toggle" to disable it temporarily; returns { removed: serverId }.';

export function createMcpTools(deps: CreateMcpToolsParams): ToolDefinition[] {
  return [
    tool('mcp', {
      group: 'mcp',
      operations: ['mcp_manage'],
      sideEffect: 'write',
      sideEffectFor: (raw): SideEffect => (isReadAction(actionOf(raw)) ? 'read' : 'write'),
      description: MCP_DESCRIPTION,
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MCP_ACTIONS],
            description:
              'list = read servers; connect = register/replace a server (needs serverId + command or url); ' +
              'check = fresh health probe (needs serverId); toggle = enable/disable a server (needs serverId and enabled); ' +
              'remove = delete an entry (needs serverId).',
          },
          serverId: SERVER_ID_PROPERTY,
          command: { type: 'string', description: 'connect stdio: executable to launch' },
          args: {
            type: 'array',
            items: { type: 'string' },
            description: 'connect stdio: command arguments',
          },
          env: {
            type: 'object',
            description: 'connect stdio: environment variables, string to string',
            additionalProperties: { type: 'string' },
          },
          url: { type: 'string', description: 'connect remote: server endpoint URL' },
          type: {
            type: 'string',
            enum: ['sse', 'http'],
            description: 'connect remote: transport kind',
          },
          headers: {
            type: 'object',
            description: 'connect remote: HTTP headers, string to string',
            additionalProperties: { type: 'string' },
          },
          enabled: {
            type: 'boolean',
            description: 'connect: defaults to true; toggle: required boolean',
          },
          verbose: {
            type: 'boolean',
            description: 'check: include full tool descriptions (expensive). Default false.',
          },
          ...MCP_LIST_PROPERTIES,
        },
        required: ['action'],
      },
      execute: (raw) => runGuard(() => executeMcp(deps, raw)),
    }),
  ];
}
