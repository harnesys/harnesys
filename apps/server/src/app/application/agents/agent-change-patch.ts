import type { AgentChangeDiff, AgentChangeSetChanges, AgentModeDefinition } from 'harnesys';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentChangeRecord } from '../../domain/agent/agent-change.ts';
import { AgentChangeConflictException } from '../../domain/agent/agent-change.ts';
import { agentPackDeclarations, toolsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import type { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import type { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import {
  assignExposure,
  canonicalTools,
  uniqueStrings,
  validateBooleanRecord,
  validateBudget,
  validatePermissions,
  validateSourceLevels,
} from './agent-change-input.ts';
import {
  assertDefaultModeSurvives,
  validateChangeModeId,
  validateModes,
} from './agent-change-modes.ts';

const RECORD_FIELDS = new Set([
  'skills',
  'defaultModeId',
  'mcpServers',
  'enabledPlugins',
  'sharedSourceIds',
  'sourceLevels',
  'secretNames',
]);

export function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => jsonEqual(item, right[index]));
  }
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  if (leftEntries.length !== rightEntries.length) {
    return false;
  }
  return leftEntries.every(([key, value]) =>
    jsonEqual(value, (right as Record<string, unknown>)[key]),
  );
}

export function currentValueOf(agent: AgentRecord, field: string): unknown {
  switch (field) {
    case 'toolsJson':
      return toolsFromConfig(agent.config) ?? null;
    case 'permissionsJson':
      return agent.config.permissionsJson ?? agent.config.permissions ?? null;
    case 'skills':
      return agent.skills;
    case 'defaultModeId':
      return agent.defaultModeId;
    case 'mcpServers':
      return agent.mcpServers;
    case 'enabledPlugins':
      return agent.enabledPlugins;
    case 'sharedSourceIds':
      return agent.sharedSourceIds;
    case 'sourceLevels':
      return agent.sourceLevels;
    case 'secretNames':
      return agent.secretNames;
    default:
      return agent.config[field] ?? null;
  }
}

export function valuesOf(diff: AgentChangeDiff, side: 'before' | 'after'): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of Object.keys(diff)) {
    const entry = diff[field];
    if (entry === undefined) {
      continue;
    }
    values[field] = side === 'before' ? entry.before : entry.after;
  }
  return values;
}

export function assertAgentStateMatches(
  agent: AgentRecord,
  change: AgentChangeRecord,
  side: 'before' | 'after',
  message: string,
): void {
  for (const field of Object.keys(change.diff)) {
    const entry = change.diff[field];
    if (entry === undefined) {
      continue;
    }
    const current = currentValueOf(agent, field);
    const expected = entry[side];
    if (!jsonEqual(current, expected)) {
      throw new AgentChangeConflictException(message, {
        changeId: change.id,
        field,
        current,
        expected,
      });
    }
  }
}

export function patchFromValues(agent: AgentRecord, values: Record<string, unknown>): AgentPatch {
  const patch: AgentPatch = {};
  const config = { ...agent.config };
  for (const [field, value] of Object.entries(values)) {
    if (field === 'toolsJson') {
      if (value === null) {
        delete config.toolsJson;
      } else {
        config.toolsJson = value;
      }
      delete config.tools;
      continue;
    }
    if (field === 'permissionsJson') {
      if (value === null) {
        delete config.permissionsJson;
      } else {
        config.permissionsJson = value;
      }
      delete config.permissions;
      continue;
    }
    if (!RECORD_FIELDS.has(field)) {
      if (value === null) {
        delete config[field];
      } else {
        config[field] = value;
      }
      continue;
    }
    assignRecordField(patch, field, value);
  }
  patch.config = config;
  return patch;
}

function assignRecordField(patch: AgentPatch, field: string, value: unknown): void {
  if (
    field === 'skills' ||
    field === 'mcpServers' ||
    field === 'sharedSourceIds' ||
    field === 'secretNames'
  ) {
    patch[field] = asStringArray(value, field);
    return;
  }
  if (field === 'defaultModeId') {
    patch.defaultModeId = value === null ? null : String(value);
    return;
  }
  if (field === 'enabledPlugins') {
    patch.enabledPlugins = asBooleanRecord(value, field);
    return;
  }
  if (field === 'sourceLevels') {
    patch.sourceLevels = asLevelRecord(value, field);
  }
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new Error(`agent change field ${field} is not a string array`);
  }
  return value;
}

function asBooleanRecord(value: unknown, field: string): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`agent change field ${field} is not a boolean record`);
  }
  const result: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'boolean') {
      throw new Error(`agent change field ${field}.${key} is not boolean`);
    }
    result[key] = entry;
  }
  return result;
}

function asLevelRecord(value: unknown, field: string): Record<string, 'read' | 'edit'> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`agent change field ${field} is not a source level record`);
  }
  const result: Record<string, 'read' | 'edit'> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== 'read' && entry !== 'edit') {
      throw new Error(`agent change field ${field}.${key} is not read|edit`);
    }
    result[key] = entry;
  }
  return result;
}

export function candidateRecordOf(
  agent: AgentRecord,
  values: Record<string, unknown>,
): AgentRecord {
  const patch = patchFromValues(agent, values);
  return { ...agent, ...patch, config: patch.config ?? agent.config };
}

export interface AgentChangeBuildDeps {
  orgId: string;
  toolPacks: ToolPackResolverPort;
  modes: ModePresetRegistryPort;
}

export interface BuiltAgentChange {
  diff: AgentChangeDiff;
  candidate: AgentRecord;
}

export async function buildAgentChange(
  deps: AgentChangeBuildDeps,
  target: AgentRecord,
  changes: AgentChangeSetChanges,
): Promise<BuiltAgentChange> {
  const after = await collectChangeFields(deps, target, changes);
  const diff: AgentChangeDiff = {};
  for (const [field, value] of Object.entries(after)) {
    const before = currentValueOf(target, field);
    if (!jsonEqual(before, value)) {
      diff[field] = { before, after: value };
    }
  }
  return { diff, candidate: candidateRecordOf(target, after) };
}

interface PreparedModeChanges {
  effectiveModes?: AgentModeDefinition[] | null;
  defaultModeId?: string | null;
}

async function prepareModeChanges(
  deps: AgentChangeBuildDeps,
  target: AgentRecord,
  changes: AgentChangeSetChanges,
): Promise<PreparedModeChanges> {
  let effectiveModes: AgentModeDefinition[] | null | undefined;
  if (changes.modes !== undefined) {
    effectiveModes =
      changes.modes === null ? null : await validateModes(deps.toolPacks, target, changes.modes);
    if (changes.modeId === undefined) {
      assertDefaultModeSurvives(target, effectiveModes);
    }
  }
  let defaultModeId: string | null | undefined;
  if (changes.modeId !== undefined) {
    const localIds =
      effectiveModes === undefined
        ? undefined
        : new Set((effectiveModes ?? []).map((mode) => mode.id));
    defaultModeId = await validateChangeModeId(deps, target, changes.modeId, localIds);
  }
  return {
    ...(effectiveModes === undefined ? {} : { effectiveModes }),
    ...(defaultModeId === undefined ? {} : { defaultModeId }),
  };
}

async function collectChangeFields(
  deps: AgentChangeBuildDeps,
  target: AgentRecord,
  changes: AgentChangeSetChanges,
): Promise<Record<string, unknown>> {
  const after: Record<string, unknown> = {};
  const modeChanges = await prepareModeChanges(deps, target, changes);
  if (changes.tools !== undefined) {
    await assignTools(deps, target, changes.tools, after);
  }
  if (changes.exposure !== undefined) {
    assignExposure(target, changes.exposure, after);
  }
  if (changes.budget !== undefined) {
    after.budgetJson = validateBudget(changes.budget);
  }
  if (changes.skills !== undefined) {
    after.skills = uniqueStrings(changes.skills, 'skills');
  }
  if (changes.permissions !== undefined) {
    after.permissionsJson = validatePermissions(changes.permissions);
  }
  if (modeChanges.defaultModeId !== undefined) {
    after.defaultModeId = modeChanges.defaultModeId;
  }
  if (modeChanges.effectiveModes !== undefined) {
    after.modesJson = modeChanges.effectiveModes;
  }
  if (changes.mcpServers !== undefined) {
    after.mcpServers = uniqueStrings(changes.mcpServers, 'mcpServers');
  }
  if (changes.enabledPlugins !== undefined) {
    after.enabledPlugins = validateBooleanRecord(changes.enabledPlugins, 'enabledPlugins');
  }
  if (changes.sharedSourceIds !== undefined) {
    after.sharedSourceIds = uniqueStrings(changes.sharedSourceIds, 'sharedSourceIds');
  }
  if (changes.sourceLevels !== undefined) {
    after.sourceLevels = validateSourceLevels(changes.sourceLevels);
  }
  if (changes.secretNames !== undefined) {
    after.secretNames = uniqueStrings(changes.secretNames, 'secretNames');
  }
  return after;
}

async function assignTools(
  deps: AgentChangeBuildDeps,
  target: AgentRecord,
  tools: string[] | null,
  after: Record<string, unknown>,
): Promise<void> {
  if (tools === null) {
    after.toolsJson = null;
    after.capabilitiesJson = null;
    after.capabilitiesExplicit = null;
    return;
  }
  const parsed = canonicalTools(tools, 'tools');
  after.toolsJson = parsed;
  const declarations = agentPackDeclarations(target.config).packs;
  after.capabilitiesJson = await deps.toolPacks.resolve(parsed, declarations);
  after.capabilitiesExplicit = true;
}
