import type { ThreadKind } from '@harnesys/contracts';
import type {
  AgentDefinition,
  AgentRosterEntry,
  CapabilityUniverse,
  ModeBindingSource,
  ModeCapabilityFields,
  PackRegistration,
  PermissionMap,
  RunEventStore,
  RunRegistry,
  SkillRegistry,
  ToolDefinition,
} from 'harnesys';
import {
  createLoadToolsTool,
  createThreadsHistoryTool,
  effectiveSkillRegistry,
  projectToolRegistry,
  THREADS_HISTORY_TOOL,
} from 'harnesys';
import { WORKFLOW_THREAD_KIND } from '../../domain/thread/thread.ts';
import { WORKFLOW_STEP_TOOL_POLICY } from '../../domain/thread/thread-policy.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';

export interface CapabilityLiveBox {
  skills: SkillRegistry;
  skillsPolicy: 'open' | 'restricted';
  skillsEnabled: boolean;
}

export interface RunCapabilityUniverseInput {
  plugin: OrgPluginWiring;
  threadId: string;
  agentDef: AgentDefinition;
  skills: SkillRegistry;
  prepared: {
    mode?: ModeCapabilityFields;
    modeSource?: ModeBindingSource;
    permissions?: PermissionMap;
    thread: { kind: ThreadKind };
  };
  settings: {
    skillsPolicy: 'open' | 'restricted';
    skillsEnabled: boolean;
  };
  live?: CapabilityLiveBox;
  agents: { list(def: AgentDefinition): AgentRosterEntry[] };
  packRegistrations: PackRegistration[];
  events: RunEventStore;
  discoverTool: (name: string) => ToolDefinition | undefined;
}

export function runCapabilityUniverse(input: RunCapabilityUniverseInput): CapabilityUniverse {
  const {
    plugin,
    threadId,
    agentDef,
    skills,
    prepared,
    settings,
    live,
    agents,
    packRegistrations,
    events,
    discoverTool,
  } = input;
  const sanctioned = new Set([
    ...(agentDef.modeSkills ?? []),
    ...(agentDef.skills ?? []),
    ...(agentDef.requestedSkills ?? []),
  ]);
  const baseRegistry = new Map(plugin.makeRegistry());
  baseRegistry.set(THREADS_HISTORY_TOOL, createThreadsHistoryTool({ threadId, events }));
  return {
    registrations: packRegistrations,
    baseRegistry,
    roster: agents.list(agentDef),
    fsSkills: skills,
    skillsPolicy: settings.skillsPolicy,
    skillsEnabled: settings.skillsEnabled,
    ...(prepared.mode !== undefined ? { mode: prepared.mode } : {}),
    ...(prepared.modeSource !== undefined ? { modeSource: prepared.modeSource } : {}),
    ...(prepared.permissions !== undefined ? { permissions: prepared.permissions } : {}),
    ...(prepared.thread.kind === WORKFLOW_THREAD_KIND
      ? { toolPolicy: WORKFLOW_STEP_TOOL_POLICY }
      : {}),
    makeLoadSkill: (packOutputs) => {
      const liveSkills = live?.skills ?? skills;
      const openAccess = (live?.skillsPolicy ?? settings.skillsPolicy) === 'open';
      const registry = effectiveSkillRegistry(agentDef, liveSkills, packOutputs, { openAccess });
      return plugin.makeLoadSkill(registry, { sanctioned, installed: registry });
    },
    makeLoadTools: (registry: RunRegistry) => createLoadToolsTool(projectToolRegistry(registry)),
    discoverTool,
  };
}
