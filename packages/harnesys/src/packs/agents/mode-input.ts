import type { AgentModeDefinition } from '../../domain/agent-definition.ts';
import type { ModePatch } from './mode-input-schema.ts';

export {
  nonEmpty,
  parseModePatch,
  validModeId,
} from './mode-input-parse.ts';
export {
  MODE_PROPERTIES,
  type ModeGate,
  type ModePatch,
  PRESET_MODE_PROPERTIES,
} from './mode-input-schema.ts';

export function createMode(patch: ModePatch): AgentModeDefinition {
  if (patch.id === undefined || patch.name === undefined) {
    throw new Error('mode create requires id and name');
  }
  return applyModePatch({ id: patch.id, name: patch.name }, patch, true);
}

export function mergeMode(current: AgentModeDefinition, patch: ModePatch): AgentModeDefinition {
  return applyModePatch(current, patch, false);
}

function applyModePatch(
  current: AgentModeDefinition,
  patch: ModePatch,
  creating: boolean,
): AgentModeDefinition {
  const next: AgentModeDefinition = {
    id: patch.id ?? current.id,
    name: patch.name ?? current.name,
    ...copyOptionalFields(current),
  };
  if (creating) {
    clearOptionalFields(next);
  }
  applyOptionalFields(next, patch);
  return next;
}

function copyOptionalFields(
  current: AgentModeDefinition,
): Omit<AgentModeDefinition, 'id' | 'name'> {
  return {
    ...(current.description !== undefined ? { description: current.description } : {}),
    ...(current.instructions !== undefined ? { instructions: current.instructions } : {}),
    ...(current.skills !== undefined ? { skills: [...current.skills] } : {}),
    ...(current.tools !== undefined ? { tools: [...current.tools] } : {}),
    ...(current.permissions !== undefined ? { permissions: { ...current.permissions } } : {}),
    ...(current.exposure !== undefined ? { exposure: { ...current.exposure } } : {}),
    ...(current.exposureDefault !== undefined ? { exposureDefault: current.exposureDefault } : {}),
  };
}

function clearOptionalFields(mode: AgentModeDefinition): void {
  delete mode.description;
  delete mode.instructions;
  delete mode.skills;
  delete mode.tools;
  delete mode.permissions;
  delete mode.exposure;
  delete mode.exposureDefault;
}

function applyOptionalFields(mode: AgentModeDefinition, patch: ModePatch): void {
  applyOptional(mode, 'description', patch.description);
  applyOptional(mode, 'instructions', patch.instructions);
  applyList(mode, 'skills', patch.skills);
  applyList(mode, 'tools', patch.tools);
  applyPermissions(mode, patch.permissions);
  applyExposure(mode, patch.exposure);
  applyExposureDefault(mode, patch.exposureDefault);
}

function applyExposureDefault(
  mode: AgentModeDefinition,
  value: 'direct' | 'deferred' | null | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (value === null) {
    delete mode.exposureDefault;
    return;
  }
  mode.exposureDefault = value;
}

function applyOptional(
  mode: AgentModeDefinition,
  key: 'description' | 'instructions',
  value: string | null | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (value === null) {
    delete mode[key];
    return;
  }
  mode[key] = value;
}

function applyList(
  mode: AgentModeDefinition,
  key: 'skills' | 'tools',
  value: string[] | null | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (value === null) {
    delete mode[key];
    return;
  }
  mode[key] = value;
}

function applyPermissions(
  mode: AgentModeDefinition,
  value: Record<string, 'allow' | 'ask' | 'deny'> | null | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (value === null) {
    delete mode.permissions;
    return;
  }
  mode.permissions = { ...value };
}

function applyExposure(
  mode: AgentModeDefinition,
  value: Record<string, 'direct' | 'deferred'> | null | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (value === null) {
    delete mode.exposure;
    return;
  }
  mode.exposure = { ...value };
}

export function validateReason(value: unknown): { reason: string } | { error: string } {
  if (typeof value !== 'string') {
    return { error: 'reason is required (1..1000 chars)' };
  }
  const reason = value.trim();
  if (reason.length === 0 || reason.length > 1000) {
    return { error: 'reason is required and must be 1..1000 chars' };
  }
  return { reason };
}

export function presetBody(
  patch: ModePatch,
  updating = false,
): { value: Record<string, unknown> } | { error: string } {
  if (!updating && (patch.id === undefined || patch.name === undefined)) {
    return { error: 'id and name are required' };
  }
  return {
    value: {
      ...(patch.id !== undefined ? { id: patch.id } : {}),
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...includeString(patch.description, 'description'),
      ...includeString(patch.instructions, 'instructions'),
      ...includeList(patch.skills, 'skills'),
      ...(patch.tools === null ? { tools: null } : includeList(patch.tools, 'tools')),
      ...(patch.permissions !== undefined && patch.permissions !== null
        ? { permissions: patch.permissions }
        : {}),
      ...(patch.exposure !== undefined && patch.exposure !== null
        ? { exposure: patch.exposure }
        : {}),
    },
  };
}

function includeString(value: string | null | undefined, key: string): Record<string, string> {
  return typeof value === 'string' ? { [key]: value } : {};
}

function includeList(value: string[] | null | undefined, key: string): Record<string, string[]> {
  return value !== undefined && value !== null ? { [key]: value } : {};
}
