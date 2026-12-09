import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import type {
  AgentDeadRef,
  AgentDefinition,
  AgentDetails,
  AgentGrant,
  AgentGrantSource,
  CapabilitySet,
  PackRegistration,
  PermissionMap,
  ToolDefinition,
} from 'harnesys';
import {
  DEFAULT_PERMISSIONS,
  PACK_PREFIX,
  resolveCapabilitySet,
  resolveToolAlias,
  toolExplainOf,
  toolStateOfBoundary,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type {
  AgentCapabilitySnapshot,
  AgentSnapshotMode,
} from '../../../domain/agent/agent-change-gate.ts';
import { toolsFromConfig } from '../../../domain/agent/agent-pack-config.ts';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import { modesFromConfig } from '../agent-definition.mapper.ts';
import { presetLookup, runAgentDef } from '../prepare-org-target.presets.ts';

export interface AgentCapabilitySnapshotDeps {
  orgId: string;
  modes: ModePresetRegistryPort;
  packRegistrations: () => PackRegistration[];
  baseRegistry: () => Map<string, ToolDefinition>;
}

const STUB_LOAD_TOOLS: ToolDefinition = {
  name: 'load_tools',
  description: 'snapshot placeholder (never exposed)',
  input: { type: 'object', properties: {} },
  execute: () => ({ error: 'snapshot-only' }),
};

export async function agentCapabilitySnapshotOf(
  deps: AgentCapabilitySnapshotDeps,
  agent: AgentRecord,
): Promise<AgentCapabilitySnapshot> {
  const presetOf = presetLookup({ orgId: deps.orgId, modes: deps.modes });
  const definition = await runAgentDef(agent, agent.defaultModeId ?? undefined, presetOf);
  const registrations = deps.packRegistrations();
  const baseRegistry = deps.baseRegistry();
  const set = resolveCapabilitySet(definition, {
    registrations,
    baseRegistry,
    roster: [],
    makeLoadTools: () => STUB_LOAD_TOOLS,
    ...(definition.permissions !== undefined ? { permissions: definition.permissions } : {}),
  });
  const permissions = definition.permissions ?? {};
  const tools = toolDefinitionsOf(set, baseRegistry);
  const mode = await modeOf(agent, presetOf);
  const deadRefs = deadRefsOf(set, definition);
  if (agent.defaultModeId !== null && agent.defaultModeId !== DEFAULT_MODE_ID && mode === null) {
    deadRefs.push({
      kind: 'mode',
      name: agent.defaultModeId,
      reason: 'mode is not defined on the agent or in org mode presets',
    });
  }
  return {
    tools: [...set.registry].map(([name, entry]) => ({ name, exposure: entry.exposure })),
    permissions,
    skills: effectiveSkillsOf(definition, set),
    budget: definition.budget ?? null,
    sourceIds: agent.sharedSourceIds,
    sourceLevels: agent.sourceLevels,
    secretNames: agent.secretNames,
    mcpServers: agent.mcpServers,
    enabledPlugins: agent.enabledPlugins,
    modeId: mode?.id ?? null,
    mode,
    exposureDefault:
      definition.exposureDefault === 'deferred' || definition.mode?.exposureDefault === 'deferred'
        ? 'deferred'
        : 'direct',
    grants: grantsOf(set, tools, permissions, registrations),
    deadRefs,
    unverifiedTools: unverifiedToolsOf(definition.tools, set),
  };
}

function effectiveSkillsOf(definition: AgentDefinition, set: CapabilitySet): string[] {
  const skills = new Set(definition.skills ?? []);
  for (const name of set.skills) {
    skills.add(name);
  }
  return [...skills].sort();
}

export function agentDetailsOf(
  agent: AgentRecord,
  snapshot: AgentCapabilitySnapshot,
  owner: { actorId: string; name: string } | null,
): AgentDetails {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    instructions: agent.instructions,
    level: agent.level,
    parentId: agent.parentId,
    status: agent.status,
    owner,
    budget: snapshot.budget,
    permissions: snapshot.permissions,
    skills: [...snapshot.skills],
    tools: toolsFromConfig(agent.config) ?? null,
    modeId: agent.defaultModeId,
    mode: snapshot.mode,
    exposure: {
      default: snapshot.exposureDefault,
      direct: snapshot.tools.filter((tool) => tool.exposure === 'direct').map((tool) => tool.name),
      deferred: snapshot.tools
        .filter((tool) => tool.exposure === 'deferred')
        .map((tool) => tool.name),
    },
    modes: modesFromConfig(agent.config),
    grants: [...snapshot.grants],
    verification: {
      unverifiedTools: [...snapshot.unverifiedTools],
      deadRefs: [...snapshot.deadRefs],
    },
  };
}

function toolDefinitionsOf(
  set: CapabilitySet,
  baseRegistry: Map<string, ToolDefinition>,
): Map<string, ToolDefinition> {
  const tools = new Map(baseRegistry);
  for (const output of set.packOutputs.values()) {
    for (const tool of output.tools) {
      tools.set(tool.name, tool);
    }
  }
  return tools;
}

function grantsOf(
  set: CapabilitySet,
  tools: Map<string, ToolDefinition>,
  permissions: PermissionMap,
  registrations: PackRegistration[],
): AgentGrant[] {
  const toolPacks = toolPackSourcesOf(registrations);
  const grants: AgentGrant[] = [];
  const seen = new Set<string>();
  for (const [name, entry] of set.registry) {
    seen.add(name);
    const definition = tools.get(name);
    grants.push({
      name,
      exposure: entry.exposure,
      gate: gateOf(definition, permissions),
      source: grantSourceOf(entry.source),
      state: entry.exposure === 'deferred' ? 'granted-deferred' : 'available',
      ...(definition?.group !== undefined ? { group: definition.group } : {}),
    });
  }
  for (const [name, availability] of set.boundaries.tools) {
    if (seen.has(name)) {
      continue;
    }
    const explain = toolExplainOf(set.explain, name);
    const definition = tools.get(name);
    grants.push({
      name,
      exposure: null,
      gate: gateOf(definition, permissions),
      source: grantSourceOf(explain?.source ?? toolPacks.get(name) ?? 'host'),
      state: toolStateOfBoundary(availability, explain),
      ...(definition?.group !== undefined ? { group: definition.group } : {}),
    });
  }
  return grants.sort((left, right) => left.name.localeCompare(right.name));
}

function gateOf(
  tool: ToolDefinition | undefined,
  permissions: PermissionMap,
): 'allow' | 'ask' | 'deny' {
  let gate: 'allow' | 'ask' = 'allow';
  for (const op of tool?.operations ?? []) {
    const value = permissions[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    if (value === 'deny') {
      return 'deny';
    }
    if (value === 'ask') {
      gate = 'ask';
    }
  }
  return gate;
}

function grantSourceOf(source: string): AgentGrantSource {
  if (source === `${PACK_PREFIX}core`) {
    return 'core';
  }
  if (source.startsWith(PACK_PREFIX)) {
    return 'pack';
  }
  if (source.startsWith('mcp:')) {
    return 'mcp';
  }
  return 'host';
}

function toolPackSourcesOf(registrations: PackRegistration[]): Map<string, string> {
  const sources = new Map<string, string>();
  for (const registration of registrations) {
    for (const tool of registration.pack.meta.tools) {
      if (!sources.has(tool.name)) {
        sources.set(tool.name, `${PACK_PREFIX}${registration.pack.name}`);
      }
    }
  }
  return sources;
}

interface DeclaredRefs {
  tools: Set<string>;
  skills: Set<string>;
}

function declaredRefsOf(definition: AgentDefinition): DeclaredRefs {
  const tools = new Set<string>();
  for (const name of definition.tools ?? []) {
    tools.add(name);
    tools.add(resolveToolAlias(name));
  }
  return { tools, skills: new Set(definition.skills ?? []) };
}

function isAbsent(entry: { status: string }): boolean {
  return (
    entry.status !== 'granted' && entry.status !== 'deferred' && entry.status !== 'overrode-host'
  );
}

function isDeclared(entry: { kind: string; item: string }, refs: DeclaredRefs): boolean {
  return entry.kind === 'tool'
    ? refs.tools.has(entry.item) || refs.tools.has(resolveToolAlias(entry.item))
    : refs.skills.has(entry.item);
}

function deadRefsOf(set: CapabilitySet, definition: AgentDefinition): AgentDeadRef[] {
  const refs = declaredRefsOf(definition);
  const result: AgentDeadRef[] = [];
  const seen = new Set<string>();
  for (const entry of set.explain) {
    if ((entry.kind !== 'tool' && entry.kind !== 'skill') || !isAbsent(entry)) {
      continue;
    }
    if (!isDeclared(entry, refs)) {
      continue;
    }
    const key = `${entry.kind}:${entry.item}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ kind: entry.kind, name: entry.item, reason: entry.reason });
    }
  }
  return result;
}

function unverifiedToolsOf(tools: string[] | undefined, set: CapabilitySet): string[] {
  if (tools === undefined) {
    return [];
  }
  return [...new Set(tools)].filter(
    (name) => !set.registry.has(name) && !set.registry.has(resolveToolAlias(name)),
  );
}

async function modeOf(
  agent: AgentRecord,
  presetOf: (modeId: string | undefined) => Promise<{ id: string; name: string } | undefined>,
): Promise<AgentSnapshotMode | null> {
  const modeId = agent.defaultModeId;
  if (modeId === null || modeId === DEFAULT_MODE_ID) {
    return null;
  }
  const local = modesFromConfig(agent.config).find((mode) => mode.id === modeId);
  if (local !== undefined) {
    return { id: local.id, name: local.name, source: 'agent' };
  }
  const preset = await presetOf(modeId);
  return preset === undefined ? null : { id: preset.id, name: preset.name, source: 'preset' };
}
