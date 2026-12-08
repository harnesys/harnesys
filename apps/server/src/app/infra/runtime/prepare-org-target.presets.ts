import { type AgentMode, DEFAULT_MODE_ID, modeFromPreset } from '@harnesys/studio-shared';
import type {
  AgentDefinition,
  AgentPrompts,
  ModeCapabilityFields,
  PackAssignment,
  PermissionMap,
} from 'harnesys';
import { intersectPermissions } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import type { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import {
  mergeShellAssignment,
  rawShellAssignment,
  shellSpecBaseOf,
} from '../../domain/mode-presets/preset-shell-merge.ts';
import {
  type AgentModeConfig,
  modeByIdOf,
  modesFromConfig,
  permissionsFromConfig,
  toAgentDefinition,
} from './agent-definition.mapper.ts';

export type PresetLookup = (modeId: string | undefined) => Promise<ModePresetRecord | undefined>;

export interface ResolvedMode {
  mode: AgentModeConfig;
  source: 'agent' | 'preset';
}

export function presetLookup(deps: { orgId: string; modes: ModePresetRegistryPort }): PresetLookup {
  const cache = new Map<string, Promise<ModePresetRecord | undefined>>();
  return (modeId) => {
    if (!modeId) {
      return Promise.resolve(undefined);
    }
    const cached = cache.get(modeId);
    if (cached !== undefined) {
      return cached;
    }
    const lookup = deps.modes.findById(deps.orgId, modeId);
    cache.set(modeId, lookup);
    return lookup;
  };
}

export function modeOf(
  agent: AgentRecord,
  modeId: string | undefined,
  presets: ReadonlyMap<string, AgentModeConfig>,
): ResolvedMode | undefined {
  if (modeId === undefined || modeId === DEFAULT_MODE_ID) {
    return undefined;
  }
  const local = modeByIdOf(modesFromConfig(agent.config), modeId);
  if (local !== undefined) {
    return { mode: local, source: 'agent' };
  }
  const preset = presets.get(modeId);
  return preset === undefined ? undefined : { mode: preset, source: 'preset' };
}

const EMPTY_PRESETS: ReadonlyMap<string, AgentModeConfig> = new Map();

async function resolvedModeOf(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<ResolvedMode | undefined> {
  const local = modeOf(agent, modeId, EMPTY_PRESETS);
  if (local !== undefined) {
    return local;
  }
  if (modeId === undefined || modeId === DEFAULT_MODE_ID) {
    return undefined;
  }
  const preset = await presetOf(modeId);
  if (preset === undefined) {
    return undefined;
  }
  return modeOf(agent, modeId, new Map([[preset.id, modeFromPreset(preset)]]));
}

export async function runAgentDef(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<AgentDefinition> {
  const agentDef = toAgentDefinition(agent);
  const resolved = await resolvedModeOf(agent, modeId, presetOf);
  return resolved === undefined ? agentDef : applyModeToDefinition(agent, agentDef, resolved);
}

export function applyModeToDefinition(
  agent: AgentRecord,
  agentDef: AgentDefinition,
  resolved: ResolvedMode,
): AgentDefinition {
  const { mode } = resolved;
  const merged: AgentDefinition = {
    ...agentDef,
    prompts: withModeInstructions(agentDef.prompts, mode.instructions),
    skills: unionSkills(agentDef.skills, mode.skills),
    permissions: mergeModePermissions(agentDef.permissions, mode),
    mode: capabilityFieldsOf(mode),
  };
  if (resolved.source !== 'preset') {
    return merged;
  }
  mergePresetShell(merged, agent.config, mode.packs);
  return merged;
}

export async function runModeCapability(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<ModeCapabilityFields | undefined> {
  const resolved = await resolvedModeOf(
    agent,
    modeId ?? agent.defaultModeId ?? undefined,
    presetOf,
  );
  return resolved === undefined ? undefined : capabilityFieldsOf(resolved.mode);
}

export async function runPermissions(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<PermissionMap> {
  const agentPermissions = permissionsFromConfig(agent.config) ?? {};
  const resolved = await resolvedModeOf(agent, modeId, presetOf);
  if (resolved === undefined) {
    return agentPermissions;
  }
  return mergeModePermissions(agentPermissions, resolved.mode) ?? agentPermissions;
}

function withModeInstructions(
  prompts: AgentPrompts,
  instructions: string | undefined,
): AgentPrompts {
  if (instructions === undefined || instructions === '') {
    return prompts;
  }
  const main = prompts.main;
  const base = main?.instructions ?? '';
  return {
    ...prompts,
    main: { instructions: base === '' ? instructions : `${base}\n\n${instructions}` },
  };
}

function unionSkills(
  agentSkills: string[] | undefined,
  modeSkills: string[] | undefined,
): string[] | undefined {
  if (modeSkills === undefined || modeSkills.length === 0) {
    return agentSkills;
  }
  return [...new Set([...(agentSkills ?? []), ...modeSkills])];
}

function mergeModePermissions(
  permissions: PermissionMap | undefined,
  mode: AgentMode,
): PermissionMap | undefined {
  const modePermissions = modePermissionsOf(mode);
  if (Object.keys(modePermissions).length === 0) {
    return permissions;
  }
  return intersectPermissions(permissions ?? {}, modePermissions);
}

function capabilityFieldsOf(mode: AgentModeConfig): ModeCapabilityFields {
  const packs: Record<string, PackAssignment> = {};
  for (const [name, assignment] of Object.entries(mode.packs ?? {})) {
    if (assignment !== null && assignment !== false) {
      packs[name] = assignment;
    }
  }
  return {
    id: mode.id,
    ...(mode.tools !== undefined ? { tools: [...mode.tools] } : {}),
    packs,
    ...(mode.disabledTools?.length ? { disabledTools: mode.disabledTools } : {}),
    ...(mode.exposure !== undefined && Object.keys(mode.exposure).length > 0
      ? { exposure: mode.exposure }
      : {}),
    ...(mode.exposureDefault !== undefined ? { exposureDefault: mode.exposureDefault } : {}),
  };
}

function modePermissionsOf(mode: AgentMode): PermissionMap {
  const permissions: PermissionMap = {};
  for (const [op, gate] of Object.entries(mode.permissions ?? {})) {
    if (gate !== undefined && gate !== null) {
      permissions[op] = gate;
    }
  }
  return permissions;
}

function mergePresetShell(
  agentDef: AgentDefinition,
  config: Record<string, unknown>,
  packs: Record<string, PackAssignment | null> | undefined,
): void {
  const presetShell = packs?.shell;
  if (presetShell === undefined || presetShell === null || presetShell === false) {
    return;
  }
  const rawAgent = rawShellAssignment(config);
  if (rawAgent === false) {
    return;
  }
  const assignments = agentDef.packs;
  if (!assignments) {
    return;
  }
  (assignments as Record<string, unknown>).shell = mergeShellAssignment(
    rawAgent,
    shellSpecBaseOf(presetShell),
  );
}
