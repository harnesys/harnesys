import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import type {
  AgentDefinition,
  CapabilityScope,
  CapabilitySet,
  PackRegistration,
  ToolDefinition,
} from 'harnesys';
import { resolveCapabilitySet } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentSnapshotModeProfile } from '../../../domain/agent/agent-change-gate.ts';
import { modesFromConfig } from '../agent-definition.mapper.ts';
import { runInHostToolScope } from '../host-tool-scope.ts';
import { type PresetLookup, runAgentDef } from '../prepare-org-target.presets.ts';
import { effectiveSkillsOf } from './agent-snapshot-skills.ts';

const STUB_LOAD_TOOLS: ToolDefinition = {
  name: 'load_tools',
  description: 'snapshot placeholder (never exposed)',
  input: { type: 'object', properties: {} },
  execute: () => ({ error: 'snapshot-only' }),
};

export interface CapabilityResolveDeps {
  presetOf: PresetLookup;
  registrations: PackRegistration[];
  baseRegistry: Map<string, ToolDefinition>;
}

export interface ResolvedCapabilities {
  definition: AgentDefinition;
  set: CapabilitySet;
}

export async function resolvedCapabilities(
  agent: AgentRecord,
  modeId: string | undefined,
  deps: CapabilityResolveDeps,
): Promise<ResolvedCapabilities> {
  const definition = await runAgentDef(agent, modeId, deps.presetOf);
  const set = runInHostToolScope(snapshotScope(agent), () =>
    resolveCapabilitySet(definition, {
      registrations: deps.registrations,
      baseRegistry: deps.baseRegistry,
      roster: [],
      makeLoadTools: () => STUB_LOAD_TOOLS,
      ...(definition.permissions !== undefined ? { permissions: definition.permissions } : {}),
    }),
  );
  return { definition, set };
}

function snapshotScope(agent: AgentRecord): CapabilityScope {
  return {
    orgId: agent.orgId,
    agentId: agent.id,
    sourceIds: agent.sharedSourceIds,
    threadId: '_',
    ...(agent.name.length > 0 ? { agentName: agent.name } : {}),
  };
}

export async function modeProfilesOf(
  agent: AgentRecord,
  defaultResolved: ResolvedCapabilities,
  deps: CapabilityResolveDeps,
): Promise<AgentSnapshotModeProfile[]> {
  const profiles: AgentSnapshotModeProfile[] = [];
  for (const localMode of modesFromConfig(agent.config)) {
    const resolved = await resolvedCapabilities(agent, localMode.id, deps);
    profiles.push(modeProfileOf(localMode.id, resolved));
  }
  profiles.push(modeProfileOf(DEFAULT_MODE_ID, defaultResolved));
  return profiles;
}

function modeProfileOf(id: string, resolved: ResolvedCapabilities): AgentSnapshotModeProfile {
  return {
    id,
    tools: [...resolved.set.registry].map(([name, entry]) => ({
      name,
      exposure: entry.exposure,
    })),
    skills: effectiveSkillsOf(resolved.definition, resolved.set),
    permissions: resolved.definition.permissions ?? {},
  };
}
