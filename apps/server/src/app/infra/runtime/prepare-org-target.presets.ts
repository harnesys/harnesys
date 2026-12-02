import { type AgentMode, DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import type {
  AgentDefinition,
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
  type AgentModelLookup,
  modeByIdOf,
  modesFromConfig,
  permissionsFromConfig,
  toAgentDefinition,
} from './agent-definition.mapper.ts';

export type PresetLookup = (modeId: string | undefined) => Promise<ModePresetRecord | undefined>;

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

export async function runAgentDef(
  agent: AgentRecord,
  modeId: string | undefined,
  lookup: AgentModelLookup,
  presetOf: PresetLookup,
): Promise<AgentDefinition> {
  const agentDef = toAgentDefinition(agent, lookup);
  const preset = await presetOf(modeId);
  if (preset) {
    mergePresetShell(agentDef, agent.config, preset);
  }
  return agentDef;
}

export async function runModeCapability(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<ModeCapabilityFields | undefined> {
  const effective = modeId ?? agent.defaultModeId ?? undefined;
  if (effective === undefined || effective === DEFAULT_MODE_ID) {
    return undefined;
  }
  const local = modeByIdOf(modesFromConfig(agent.config), effective);
  if (local !== undefined) {
    return capabilityFieldsOf(local);
  }
  const preset = await presetOf(effective);
  if (preset === undefined) {
    return undefined;
  }
  return capabilityFieldsOf({
    id: preset.id,
    name: preset.name,
    packs: preset.packs,
    disabledTools: preset.disabledTools,
    exposure: preset.exposure,
  });
}

export async function runPermissions(
  agent: AgentRecord,
  modeId: string | undefined,
  presetOf: PresetLookup,
): Promise<PermissionMap> {
  const agentPermissions = permissionsFromConfig(agent.config) ?? {};
  const preset = await presetOf(modeId);
  if (!preset) {
    return agentPermissions;
  }
  return intersectPermissions(agentPermissions, modePermissionsOf(preset));
}

function capabilityFieldsOf(mode: AgentMode): ModeCapabilityFields {
  const packs: Record<string, PackAssignment> = {};
  for (const [name, assignment] of Object.entries(mode.packs ?? {})) {
    if (assignment !== null && assignment !== false) {
      packs[name] = assignment;
    }
  }
  return {
    id: mode.id,
    packs,
    ...(mode.disabledTools?.length ? { disabledTools: mode.disabledTools } : {}),
    ...(mode.exposure !== undefined && Object.keys(mode.exposure).length > 0
      ? { exposure: mode.exposure }
      : {}),
  };
}

function modePermissionsOf(preset: ModePresetRecord): PermissionMap {
  const permissions: PermissionMap = {};
  for (const [op, gate] of Object.entries(preset.permissions)) {
    if (gate !== undefined && gate !== null) {
      permissions[op] = gate;
    }
  }
  return permissions;
}

function mergePresetShell(
  agentDef: AgentDefinition,
  config: Record<string, unknown>,
  preset: ModePresetRecord,
): void {
  const presetShell = preset.packs.shell;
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
