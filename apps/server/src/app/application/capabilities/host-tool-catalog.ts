import type { AgentCapabilityRegistryEntry, ExplainEntry } from '@harnesys/contracts';
import type { McpServerInfo } from 'harnesys';
import { isToolAllowed, mcpToolPrefix, THREADS_HISTORY_TOOL, toolAllowlistOf } from 'harnesys';

interface McpJsonShape {
  mcpServers: Record<string, { toolPrefix?: string; enabled?: boolean }>;
}

interface McpServerRef {
  serverId: string;
  prefix: string;
}

export interface HostToolCatalogInput {
  requested: string[] | undefined;
  attachedServers: readonly string[];
  liveServers: readonly McpServerInfo[];
  mcpJson: McpJsonShape;
}

export function pushHostToolEntries(
  explain: ExplainEntry[],
  registry: AgentCapabilityRegistryEntry[],
  input: HostToolCatalogInput,
): void {
  const allowed = input.requested === undefined ? undefined : toolAllowlistOf(input.requested);
  const allowsTool = (name: string): boolean =>
    allowed === undefined || isToolAllowed(allowed, name);
  const taken = new Set(registry.map((entry) => entry.name));
  const attach = (
    name: string,
    exposure: 'direct' | 'deferred',
    source: string,
    defaultGate: 'allow' | 'ask' | 'deny',
  ): void => {
    registry.push({ name, exposure, source, defaultGate });
    taken.add(name);
  };
  if (!taken.has(THREADS_HISTORY_TOOL)) {
    explain.push({
      item: THREADS_HISTORY_TOOL,
      kind: 'tool',
      source: 'host',
      status: 'granted',
      reason: 'host run-context tool',
    });
    attach(THREADS_HISTORY_TOOL, 'direct', 'host', 'allow');
  }
  const attached = new Set(input.attachedServers);
  const live = new Map(input.liveServers.map((server) => [server.serverId, server]));
  for (const server of live.values()) {
    if (!server.connected || !attached.has(server.serverId)) {
      continue;
    }
    for (const tool of server.tools) {
      if (taken.has(tool.name)) {
        continue;
      }
      const source = `mcp:${server.serverId}`;
      if (!allowsTool(tool.name)) {
        explain.push({
          item: tool.name,
          kind: 'tool',
          source,
          status: 'disabled',
          reason: 'not in agent tools allowlist',
        });
        taken.add(tool.name);
        continue;
      }
      explain.push({
        item: tool.name,
        kind: 'tool',
        source,
        status: 'deferred',
        reason: 'mcp tool; load_tools reveals it before the first call',
      });
      attach(tool.name, 'deferred', source, 'ask');
    }
  }
  pushRequestedFallbacks({ explain, registry, input, taken, attached, live, allowsTool });
}

interface RequestedFallbackContext {
  explain: ExplainEntry[];
  registry: AgentCapabilityRegistryEntry[];
  input: HostToolCatalogInput;
  taken: Set<string>;
  attached: ReadonlySet<string>;
  live: ReadonlyMap<string, McpServerInfo>;
  allowsTool: (name: string) => boolean;
}

function pushRequestedFallbacks(context: RequestedFallbackContext): void {
  const { input, taken } = context;
  const servers = mcpServersOf(input.mcpJson);
  for (const name of input.requested ?? []) {
    if (taken.has(name)) {
      continue;
    }
    const server = servers.find((entry) => name.startsWith(entry.prefix));
    if (server !== undefined) {
      pushRequestedFallback(context, name, server);
    }
  }
}

function pushRequestedFallback(
  context: RequestedFallbackContext,
  name: string,
  server: McpServerRef,
): void {
  const { explain, registry, taken, attached, live, allowsTool } = context;
  const source = `mcp:${server.serverId}`;
  if (!attached.has(server.serverId)) {
    explain.push({
      item: name,
      kind: 'tool',
      source,
      status: 'denied-by-universe',
      reason: 'server not in agent mcpServers',
    });
    taken.add(name);
    return;
  }
  const liveServer = live.get(server.serverId);
  if (liveServer !== undefined) {
    const disconnected = !liveServer.connected;
    let reason = 'connected mcp server does not expose this tool';
    if (disconnected) {
      reason =
        liveServer.error !== undefined
          ? `mcp server failed to start: ${liveServer.error}`
          : 'mcp server is disconnected; reconnect it or restart the project runtime';
    }
    explain.push({
      item: name,
      kind: 'tool',
      source,
      status: disconnected ? 'runtime-unavailable' : 'denied-by-universe',
      reason,
    });
    taken.add(name);
    return;
  }
  if (!allowsTool(name)) {
    explain.push({
      item: name,
      kind: 'tool',
      source,
      status: 'disabled',
      reason: 'not in agent tools allowlist',
    });
    taken.add(name);
    return;
  }
  explain.push({
    item: name,
    kind: 'tool',
    source,
    status: 'deferred',
    reason: 'mcp server grant; tool list unavailable until the server connects',
  });
  registry.push({ name, exposure: 'deferred', source, defaultGate: 'ask' });
  taken.add(name);
}

function mcpServersOf(mcpJson: McpJsonShape): McpServerRef[] {
  return Object.entries(mcpJson.mcpServers).flatMap(([serverId, entry]) =>
    entry.enabled === false
      ? []
      : [{ serverId, prefix: mcpToolPrefix(serverId, entry.toolPrefix) }],
  );
}
