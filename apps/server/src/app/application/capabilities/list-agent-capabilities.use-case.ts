import { Injectable } from '@harnesys/brix';
import type {
  AgentCapabilitiesView,
  AgentCapabilityRegistryEntry,
  AgentHook,
  ExplainEntry,
} from '@harnesys/contracts';
import type { ExplainStatus, HookGateStatus, PermissionMap } from 'harnesys';
import { hookGateStatus, isToolPolicyKey } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { agentPackDeclarations, toolsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PackRegistryPort } from '../../domain/capabilities/pack-registry.port.ts';
import type { LoadedOrgPlugin } from '../../domain/plugin/plugin-runtime.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { requireAgent } from '../agents/agent.helpers.ts';
import { pluginHookBindings } from '../plugins/plugin-grant-gate.ts';
import { pushHostToolEntries } from './host-tool-catalog.ts';
import { listOrgPackCatalog } from './org-pack-catalog.ts';
import {
  pushPackEntries,
  pushPackIssues,
  pushUnregisteredPack,
} from './pack-capability-entries.ts';

export interface ListAgentCapabilitiesRequest {
  orgId: string;
  agentId: string;
}

@Injectable()
export class ListAgentCapabilitiesUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly packs: PackRegistryPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async execute(request: ListAgentCapabilitiesRequest): Promise<AgentCapabilitiesView> {
    const agent = await requireAgent(this.agents, request.orgId, request.agentId);
    const declarations = agentPackDeclarations(agent.config);
    const requested = toolsFromConfig(agent.config);
    const packed = new Set(this.packs.registrations().map((entry) => entry.pack.name));
    const explain: ExplainEntry[] = [];
    const registry: AgentCapabilityRegistryEntry[] = [];
    const packIssues = pushPackIssues(explain, declarations);

    for (const pack of listOrgPackCatalog(this.packs)) {
      pushPackEntries({ explain, registry, pack, declarations, requested, packIssues });
    }
    for (const [name, declaration] of Object.entries(declarations.declarations)) {
      if (!packed.has(name)) {
        pushUnregisteredPack(explain, name, declaration, packIssues.get(name));
      }
    }

    const bundle = await this.pluginRuntime.bundle(request.orgId);
    const mcpServers = agent.mcpServers ?? [];
    const liveServers =
      mcpServers.length === 0 ? [] : await this.executor.listMcpServers(request.orgId);
    pushHostToolEntries(explain, registry, {
      requested,
      attachedServers: mcpServers,
      liveServers,
      mcpJson: bundle.mcpJson,
    });
    for (const entry of bundle.entries) {
      pushPluginEntries(explain, agent.enabledPlugins ?? {}, entry);
    }

    pushAgentHookEntries(explain, agent);

    for (const entry of bundle.entries) {
      if (agent.enabledPlugins?.[entry.record.name] !== true) {
        continue;
      }
      for (const binding of pluginHookBindings(entry.ir, entry.userConfig)) {
        explain.push({
          item: `${binding.event}→${binding.handler.type}`,
          kind: 'hook',
          source: `plugin:${entry.record.name}`,
          status: 'granted',
          reason: 'plugin hooks binding',
        });
      }
    }

    const subagents = (await this.agents.list(request.orgId))
      .filter((row) => row.parentId === agent.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        parentId: row.parentId,
      }));

    const granted = registry.map((entry) => entry.name);
    const grantedSet = new Set(granted);
    const runtimeUnavailable = new Set(
      explain
        .filter((entry) => entry.kind === 'tool' && entry.status === 'runtime-unavailable')
        .map((entry) => entry.item),
    );
    const requestedTools = requested ?? [];
    return {
      explain,
      registry,
      subagents,
      ...(declarations.issues.length > 0 ? { issues: declarations.issues } : {}),
      tools: {
        requested: requestedTools,
        granted,
        missing: requestedTools.filter(
          (name) => !grantedSet.has(name) && !runtimeUnavailable.has(name),
        ),
      },
    };
  }
}

function pushAgentHookEntries(explain: ExplainEntry[], agent: AgentRecord): void {
  const permissions = permissionsOf(agent.config);
  for (const hook of agent.hooks) {
    const gate = hookGateStatus(hook.handler, permissions);
    explain.push({
      item: `${hook.event}→${hook.handler.type}`,
      kind: 'hook',
      source: 'agent',
      status: hookStatus(hook, gate),
      reason: hookReason(hook, gate),
    });
  }
}

function hookStatus(hook: AgentHook, gate: { status: 'granted' | 'denied' }): ExplainStatus {
  if (hook.enabled === false) {
    return 'disabled';
  }
  return gate.status === 'denied' ? 'denied-by-permission' : 'granted';
}

function hookReason(hook: AgentHook, gate: HookGateStatus): string {
  if (hook.enabled === false) {
    return 'hook disabled';
  }
  return gate.reason ?? 'agent hook';
}

function pushPluginEntries(
  explain: ExplainEntry[],
  enabledPlugins: Record<string, boolean>,
  entry: LoadedOrgPlugin,
): void {
  if (enabledPlugins[entry.record.name] !== true) {
    return;
  }
  const source = `plugin:${entry.record.name}`;
  for (const component of entry.ir.components) {
    const mapped = mapPluginComponent(component);
    if (!mapped) {
      continue;
    }
    const native = component.status === 'native';
    let reason = 'plugin component';
    if (!native) {
      reason =
        component.status === 'blocked_by_grant'
          ? `blocked_by_grant${typeof component.inertReason === 'string' ? ` (${component.inertReason})` : ''}`
          : `plugin component ${component.status}`;
    }
    explain.push({
      item: mapped.item,
      kind: mapped.kind,
      source,
      status: native ? 'granted' : 'denied-by-universe',
      reason,
    });
  }
}

function permissionsOf(config: Record<string, unknown>): PermissionMap | undefined {
  const raw = config.permissionsJson ?? config.permissions;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const out: PermissionMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isToolPolicyKey(key) && (value === 'allow' || value === 'ask' || value === 'deny')) {
      out[key] = value;
    }
  }
  return out;
}

function mapPluginComponent(component: {
  kind: string;
  spec: unknown;
}): { item: string; kind: 'skill' | 'mcp' | 'hook' } | undefined {
  if (component.kind === 'skill') {
    const name = (component.spec as { name?: string } | null)?.name;
    return name ? { item: name, kind: 'skill' } : undefined;
  }
  if (component.kind === 'hook') {
    const binding = (
      component.spec as {
        binding?: { event?: string; id?: string };
      } | null
    )?.binding;
    const item = binding?.id ?? binding?.event;
    return item ? { item, kind: 'hook' } : undefined;
  }
  if (component.kind === 'mcp-server') {
    const serverId = (component.spec as { serverId?: string } | null)?.serverId;
    return serverId ? { item: serverId, kind: 'mcp' } : undefined;
  }
  return undefined;
}
