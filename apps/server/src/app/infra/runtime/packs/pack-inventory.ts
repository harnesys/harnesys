import type {
  AgentDefinition,
  AgentPacks,
  CapabilitySet,
  PackAssignment,
  PackDisabledToolInfo,
  PackInventoryGroup,
  PackRegistration,
  PackToolInfo,
  ToolDefinition,
} from 'harnesys';
import {
  CORE_SERVICE_TOOLS,
  isOn,
  isToolAllowed,
  overrideOf,
  PACK_PREFIX,
  packAvailabilityReason,
  resolveCapabilitySet,
  resolveToolAlias,
  toolAllowlistOf,
} from 'harnesys';
import { withInventoryHostTools } from './inventory-host-tools.ts';
import { metaInfo, toolInfoOf, unattachedMcpToolInfo } from './pack-inventory-tool-info.ts';

const INVENTORY_STUB_TOOL: ToolDefinition = {
  name: 'load_tools',
  description: 'pack inventory placeholder (never exposed)',
  input: { type: 'object', properties: {} },
  execute: () => ({ error: 'inventory-only' }),
};

export interface PackInventoryDeps {
  packRegistrations?: () => PackRegistration[];
  baseRegistry?: () => Map<string, ToolDefinition>;
}

function inventoryPacks(
  registrations: PackRegistration[],
  agent: AgentDefinition | undefined,
): AgentPacks {
  if (agent === undefined) {
    return Object.fromEntries(registrations.map((registration) => [registration.pack.name, true]));
  }
  return { ...(agent.packs ?? {}) };
}

function inventoryDef(
  registrations: PackRegistration[],
  agent: AgentDefinition | undefined,
): AgentDefinition {
  return {
    id: 'pack-inventory',
    prompts: {},
    packs: inventoryPacks(registrations, agent),
    ...(agent?.packDeclarations !== undefined ? { packDeclarations: agent.packDeclarations } : {}),
    ...(agent?.mcpServers !== undefined ? { mcpServers: agent.mcpServers } : {}),
    ...(agent?.disallowedTools !== undefined ? { disallowedTools: agent.disallowedTools } : {}),
    graph: {
      nodes: {
        start: { type: 'core:start' as const },
        end: { type: 'core:end' as const },
      },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

function packGroup(source: string, tools: PackToolInfo[]): PackInventoryGroup {
  return { source, tools, availability: 'enabled' };
}

function declarationOf(
  agent: AgentDefinition | undefined,
  pack: string,
): PackAssignment | null | undefined {
  if (agent === undefined) {
    return undefined;
  }
  const declared = agent.packDeclarations?.[pack];
  return declared !== undefined ? declared : agent.packs?.[pack];
}

function packIssueOf(agent: AgentDefinition | undefined, pack: string): string | undefined {
  return agent?.packConfigIssues?.find((issue) => issue.pack === pack)?.reason;
}

function disabledToolsOfDeclaration(declaration: PackAssignment | null): PackDisabledToolInfo[] {
  return (overrideOf(declaration).disabledTools ?? []).map((name) => ({
    name,
    reason: 'disabled in pack override',
  }));
}

function deferredToolsOfDeclaration(
  declaration: PackAssignment | null,
  output: { tools: ToolDefinition[] } | undefined,
): string[] {
  const names = new Set<string>();
  for (const [name, exposure] of Object.entries(overrideOf(declaration).exposure ?? {})) {
    if (exposure === 'deferred') {
      names.add(name);
    }
  }
  for (const tool of output?.tools ?? []) {
    if (tool.exposure === 'deferred') {
      names.add(tool.name);
    }
  }
  return [...names];
}

function applyAllowlist(group: PackInventoryGroup, agent: AgentDefinition | undefined): void {
  const listed = agent?.tools;
  if (listed === undefined || group.tools.length === 0) {
    return;
  }
  const allowed = toolAllowlistOf(listed);
  group.allowed = group.tools
    .map((tool) => tool.name)
    .filter((name) => isToolAllowed(allowed, name));
}

function applyAgentTrims(
  group: PackInventoryGroup,
  declaration: PackAssignment | null,
  output: { tools: ToolDefinition[] } | undefined,
  agent: AgentDefinition,
): void {
  const disabled = disabledToolsOfDeclaration(declaration);
  const blocked = new Set((agent.disallowedTools ?? []).map(resolveToolAlias));
  const removed = new Set<string>();
  for (const entry of disabled) {
    removed.add(resolveToolAlias(entry.name));
  }
  for (const name of blocked) {
    if (group.tools.some((tool) => tool.name === name)) {
      disabled.push({ name, reason: 'agent disallowedTools' });
      removed.add(name);
    }
  }
  if (removed.size > 0) {
    group.tools = group.tools.filter((tool) => !removed.has(tool.name));
    group.disabledTools = disabled;
  }
  const deferred = deferredToolsOfDeclaration(declaration, output);
  if (deferred.length > 0) {
    group.deferred = deferred;
  }
}

function registeredPackGroup(
  registration: PackRegistration,
  agent: AgentDefinition | undefined,
  set: CapabilitySet,
): PackInventoryGroup {
  const name = registration.pack.name;
  const source = `${PACK_PREFIX}${name}`;
  const metaTools = registration.pack.meta.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
  }));
  if (agent === undefined) {
    const output = set.packOutputs.get(name);
    return packGroup(
      source,
      output?.tools.map((tool) => toolInfoOf(set, tool, source)) ??
        metaTools.map((tool) => metaInfo(tool, source, 'runtime-unavailable')),
    );
  }
  const declaration = declarationOf(agent, name);
  if (declaration === undefined) {
    return {
      source,
      tools: [],
      availability: 'not-granted',
      reason: packAvailabilityReason(name, 'not-granted'),
      toolCount: metaTools.length,
    };
  }
  if (!isOn(declaration)) {
    const issue = packIssueOf(agent, name);
    if (issue !== undefined) {
      return {
        source,
        tools: metaTools.map((tool) => metaInfo(tool, source, 'misconfigured')),
        availability: 'misconfigured',
        reason: `invalid pack configuration: ${issue}`,
      };
    }
    return {
      source,
      tools: metaTools.map((tool) => metaInfo(tool, source, 'owner-disabled')),
      availability: 'owner-disabled',
      reason: packAvailabilityReason(name, 'owner-disabled'),
    };
  }
  const output = set.packOutputs.get(name);
  if (output === undefined) {
    return {
      source,
      tools: metaTools.map((tool) => metaInfo(tool, source, 'runtime-unavailable')),
      availability: 'runtime-unavailable',
      reason: packAvailabilityReason(name, 'runtime-unavailable'),
    };
  }
  const group = packGroup(
    source,
    output.tools.map((tool) => toolInfoOf(set, tool, source)),
  );
  applyAgentTrims(group, declaration, output, agent);
  applyAllowlist(group, agent);
  return group;
}

function unregisteredPackGroup(
  name: string,
  declaration: PackAssignment | null,
  issue: string | undefined,
): PackInventoryGroup {
  const ownerDisabled = !isOn(declaration);
  if (ownerDisabled && issue !== undefined) {
    return {
      source: `${PACK_PREFIX}${name}`,
      tools: [],
      availability: 'misconfigured',
      reason: `invalid pack configuration: ${issue}`,
    };
  }
  const availability = ownerDisabled ? 'owner-disabled' : 'runtime-unavailable';
  return {
    source: `${PACK_PREFIX}${name}`,
    tools: [],
    availability,
    reason: packAvailabilityReason(name, availability),
    ...(ownerDisabled ? { disabledTools: disabledToolsOfDeclaration(declaration) } : {}),
  };
}

function collectPackGroups(
  registrations: PackRegistration[],
  agent: AgentDefinition | undefined,
  set: CapabilitySet,
): Map<string, PackInventoryGroup> {
  const groups = new Map<string, PackInventoryGroup>();
  for (const registration of registrations) {
    const name = registration.pack.name;
    groups.set(name, registeredPackGroup(registration, agent, set));
  }
  const registered = new Set(registrations.map((registration) => registration.pack.name));
  for (const [name, declaration] of Object.entries(agent?.packDeclarations ?? {})) {
    if (!registered.has(name)) {
      groups.set(name, unregisteredPackGroup(name, declaration, packIssueOf(agent, name)));
    }
  }
  return groups;
}

function collectHostGroups(
  set: CapabilitySet,
  baseRegistry: Map<string, ToolDefinition>,
  agent: AgentDefinition | undefined,
): Map<string, PackInventoryGroup> {
  const groups = new Map<string, PackInventoryGroup>();
  for (const [name, entry] of set.registry) {
    if (CORE_SERVICE_TOOLS.includes(name) || entry.source.startsWith(PACK_PREFIX)) {
      continue;
    }
    const group = groups.get(entry.source) ?? packGroup(entry.source, []);
    group.tools.push(toolInfoOf(set, entry.def, entry.source));
    groups.set(entry.source, group);
  }
  for (const group of groups.values()) {
    applyAllowlist(group, agent);
  }
  addUnattachedMcpGroups(groups, baseRegistry, agent);
  return groups;
}

function addUnattachedMcpGroups(
  groups: Map<string, PackInventoryGroup>,
  baseRegistry: Map<string, ToolDefinition>,
  agent: AgentDefinition | undefined,
): void {
  const allowedServers = new Set(agent?.mcpServers ?? []);
  for (const tool of baseRegistry.values()) {
    if (tool.operations?.includes('mcp') !== true) {
      continue;
    }
    const server = tool.group;
    if (server === undefined || allowedServers.has(server)) {
      continue;
    }
    const source = `mcp:${server}`;
    const group = groups.get(source) ?? {
      source,
      tools: [],
      availability: 'not-granted' as const,
      reason:
        agent === undefined ? 'server not attached to an agent' : 'server not in agent mcpServers',
    };
    group.tools.push(unattachedMcpToolInfo(tool, source));
    groups.set(source, group);
  }
}

export async function packInventoryOf(
  deps: PackInventoryDeps,
  agent?: AgentDefinition,
): Promise<PackInventoryGroup[]> {
  const registrations = deps.packRegistrations?.() ?? [];
  const baseRegistry = withInventoryHostTools(
    deps.baseRegistry?.() ?? new Map<string, ToolDefinition>(),
  );
  const set = resolveCapabilitySet(inventoryDef(registrations, agent), {
    registrations,
    baseRegistry,
    roster: [],
    makeLoadTools: () => INVENTORY_STUB_TOOL,
  });
  const groups = collectPackGroups(registrations, agent, set);
  for (const [name, group] of collectHostGroups(set, baseRegistry, agent)) {
    groups.set(name, group);
  }
  return [...groups.values()];
}
