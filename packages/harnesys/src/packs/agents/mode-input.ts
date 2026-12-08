import { MODE_ID_RE, MODE_OPS } from '@harnesys/contracts';
import type { AgentModeDefinition } from '../../domain/agent-definition.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';

const MODE_OPS_SET = new Set<string>(MODE_OPS);
const MODE_GATES = new Set(['allow', 'ask', 'deny']);
type ModeGate = 'allow' | 'ask' | 'deny';

export interface ModePatch {
  id?: string;
  name?: string;
  description?: string | null;
  instructions?: string | null;
  skills?: string[] | null;
  tools?: string[] | null;
  permissions?: Record<string, ModeGate> | null;
}

export const MODE_PROPERTIES: Record<string, JsonSchema> = {
  description: { type: 'string', maxLength: 200 },
  instructions: { type: 'string', maxLength: 6000 },
  skills: { type: 'array', items: { type: 'string' }, maxItems: 32 },
  tools: {
    type: ['array', 'null'],
    items: { type: 'string' },
    maxItems: 128,
    description:
      'Exact tool names this mode may use (strict subset of the agent tools); [] means no project tools, null/omitted keeps every agent tool. Core service and core pack tools stay.',
  },
  permissions: {
    type: ['object', 'null'],
    additionalProperties: { enum: ['allow', 'ask', 'deny'] },
    description: `Mode permission gates, limited to: ${MODE_OPS.join(', ')}. Replaces the map.`,
  },
};

type ParsedOrError<T> = { value?: T } | { error: string };

export function nonEmpty(value: unknown, label: string): { value: string } | { error: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `${label} must be a non-empty string` };
  }
  return { value: value.trim() };
}

export function validModeId(value: unknown): { value: string } | { error: string } {
  const parsed = nonEmpty(value, 'mode id');
  if ('error' in parsed) {
    return parsed;
  }
  if (!MODE_ID_RE.test(parsed.value) || parsed.value === 'default') {
    return {
      error:
        'mode id must use lowercase letters, digits, dash or underscore; "default" is reserved',
    };
  }
  return parsed;
}

function optionalString(value: unknown, label: string, max: number): ParsedOrError<string | null> {
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { value: null };
  }
  if (typeof value !== 'string') {
    return { error: `${label} must be a string` };
  }
  const text = value.trim();
  if (text.length > max) {
    return { error: `${label} is longer than ${max} chars` };
  }
  return { value: text.length > 0 ? text : null };
}

function optionalList(value: unknown, label: string): ParsedOrError<string[] | null> {
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { value: null };
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return { error: `${label} must be an array of strings` };
  }
  return {
    value: [...new Set((value as string[]).map((item) => item.trim()).filter(Boolean))],
  };
}

function optionalPermissions(value: unknown): ParsedOrError<Record<string, ModeGate> | null> {
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { value: null };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'permissions must be an object' };
  }
  const result: Record<string, ModeGate> = {};
  for (const [op, gate] of Object.entries(value)) {
    if (!MODE_OPS_SET.has(op)) {
      return { error: `permissions.${op} is not a mode permission (${MODE_OPS.join(', ')})` };
    }
    if (typeof gate !== 'string' || !MODE_GATES.has(gate)) {
      return { error: `permissions.${op} must be allow, ask or deny` };
    }
    result[op] = gate as ModeGate;
  }
  return { value: result };
}

function parseIdentity(
  input: Record<string, unknown>,
  requireId: boolean,
  requireName: boolean,
): { patch: ModePatch } | { error: string } {
  const patch: ModePatch = {};
  if (requireId || input.id !== undefined) {
    const id = validModeId(input.id);
    if ('error' in id) {
      return id;
    }
    patch.id = id.value;
  }
  if (!requireName && input.name === undefined) {
    return { patch };
  }
  const name = nonEmpty(input.name, 'name');
  if ('error' in name) {
    return name;
  }
  if (name.value.length > 80) {
    return { error: 'name is longer than 80 chars' };
  }
  patch.name = name.value;
  return { patch };
}

function parseOptionalFields(
  input: Record<string, unknown>,
): { patch: ModePatch } | { error: string } {
  const patch: ModePatch = {};
  const description = optionalString(input.description, 'description', 200);
  const instructions = optionalString(input.instructions, 'instructions', 6000);
  const skills = optionalList(input.skills, 'skills');
  const tools = optionalList(input.tools, 'tools');
  const permissions = optionalPermissions(input.permissions);
  for (const parsed of [description, instructions, skills, tools, permissions]) {
    if ('error' in parsed) {
      return parsed;
    }
  }
  if (!('error' in description) && description.value !== undefined) {
    patch.description = description.value;
  }
  if (!('error' in instructions) && instructions.value !== undefined) {
    patch.instructions = instructions.value;
  }
  if (!('error' in skills) && skills.value !== undefined) {
    patch.skills = skills.value;
  }
  if (!('error' in tools) && tools.value !== undefined) {
    patch.tools = tools.value;
  }
  if (!('error' in permissions) && permissions.value !== undefined) {
    patch.permissions = permissions.value;
  }
  return { patch };
}

export function parseModePatch(
  raw: unknown,
  requireId: boolean,
  requireName = false,
): { patch: ModePatch } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'mode must be an object' };
  }
  const input = raw as Record<string, unknown>;
  const identity = parseIdentity(input, requireId, requireName);
  if ('error' in identity) {
    return identity;
  }
  const optional = parseOptionalFields(input);
  if ('error' in optional) {
    return optional;
  }
  return { patch: { ...identity.patch, ...optional.patch } };
}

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
    ...(current.description !== undefined ? { description: current.description } : {}),
    ...(current.instructions !== undefined ? { instructions: current.instructions } : {}),
    ...(current.skills !== undefined ? { skills: [...current.skills] } : {}),
    ...(current.tools !== undefined ? { tools: [...current.tools] } : {}),
    ...(current.permissions !== undefined ? { permissions: { ...current.permissions } } : {}),
  };
  if (creating) {
    delete next.description;
    delete next.instructions;
    delete next.skills;
    delete next.tools;
    delete next.permissions;
  }
  applyOptional(next, 'description', patch.description);
  applyOptional(next, 'instructions', patch.instructions);
  applyList(next, 'skills', patch.skills);
  applyList(next, 'tools', patch.tools);
  if (patch.permissions !== undefined) {
    if (patch.permissions === null) {
      delete next.permissions;
    } else {
      next.permissions = patch.permissions;
    }
  }
  return next;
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
    },
  };
}

function includeString(value: string | null | undefined, key: string): Record<string, string> {
  return typeof value === 'string' ? { [key]: value } : {};
}

function includeList(value: string[] | null | undefined, key: string): Record<string, string[]> {
  return value !== undefined && value !== null ? { [key]: value } : {};
}
