import { MODE_ID_RE } from '@harnesys/contracts';
import { isToolPolicyKey } from '../../domain/tool-actions.ts';
import type { ToolExposure } from '../../ports/tools.ts';
import type { ModeGate, ModePatch } from './mode-input-schema.ts';

const MODE_GATES = new Set(['allow', 'ask', 'deny']);

type ParsedOrError<T> = { value?: T } | { error: string };
type ParsedPatch = { patch?: ModePatch } | { error: string };

export interface ParseModeOptions {
  allowExposureDefault?: boolean;
  allowNullExposure?: boolean;
  allowedExtra?: readonly string[];
}

const BASE_MODE_KEYS = new Set([
  'id',
  'name',
  'description',
  'instructions',
  'skills',
  'tools',
  'permissions',
  'exposure',
  'exposureDefault',
]);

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
  for (const [key, gate] of Object.entries(value)) {
    if (!isToolPolicyKey(key)) {
      return {
        error: `permissions.${key} is not a tool permission key (expected tool:<toolName> or tool:<toolName>:<action>)`,
      };
    }
    if (typeof gate !== 'string' || !MODE_GATES.has(gate)) {
      return { error: `permissions.${key} must be allow, ask or deny` };
    }
    result[key] = gate as ModeGate;
  }
  return { value: result };
}

function optionalExposure(value: unknown): ParsedOrError<Record<string, ToolExposure> | null> {
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { value: null };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'exposure must be an object mapping tool names to direct|deferred' };
  }
  const result: Record<string, ToolExposure> = {};
  for (const [tool, exposure] of Object.entries(value)) {
    if (exposure !== 'direct' && exposure !== 'deferred') {
      return { error: `exposure.${tool} must be direct or deferred` };
    }
    result[tool] = exposure;
  }
  return { value: result };
}

function optionalExposureDefault(value: unknown): ParsedOrError<ToolExposure | null> {
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { value: null };
  }
  if (value !== 'direct' && value !== 'deferred') {
    return { error: 'exposureDefault must be direct or deferred' };
  }
  return { value };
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

function parseTextFields(input: Record<string, unknown>): ParsedPatch {
  const description = optionalString(input.description, 'description', 200);
  if ('error' in description) {
    return description;
  }
  const instructions = optionalString(input.instructions, 'instructions', 6000);
  if ('error' in instructions) {
    return instructions;
  }
  return {
    patch: {
      ...(description.value !== undefined ? { description: description.value } : {}),
      ...(instructions.value !== undefined ? { instructions: instructions.value } : {}),
    },
  };
}

function parseListFields(input: Record<string, unknown>): ParsedPatch {
  const skills = optionalList(input.skills, 'skills');
  if ('error' in skills) {
    return skills;
  }
  const tools = optionalList(input.tools, 'tools');
  if ('error' in tools) {
    return tools;
  }
  return {
    patch: {
      ...(skills.value !== undefined ? { skills: skills.value } : {}),
      ...(tools.value !== undefined ? { tools: tools.value } : {}),
    },
  };
}

function parseGateFields(input: Record<string, unknown>): ParsedPatch {
  const permissions = optionalPermissions(input.permissions);
  if ('error' in permissions) {
    return permissions;
  }
  return {
    patch: permissions.value !== undefined ? { permissions: permissions.value } : {},
  };
}

function parseExposureFields(
  input: Record<string, unknown>,
  options: ParseModeOptions,
): ParsedPatch {
  if (options.allowExposureDefault === false && input.exposureDefault !== undefined) {
    return { error: 'exposureDefault is only supported on agent-local modes, not mode presets' };
  }
  if (options.allowNullExposure === false && input.exposure === null) {
    return { error: 'exposure must be an object mapping tool names to direct|deferred' };
  }
  const exposure = optionalExposure(input.exposure);
  if ('error' in exposure) {
    return exposure;
  }
  const exposureDefault =
    options.allowExposureDefault === false ? {} : optionalExposureDefault(input.exposureDefault);
  if ('error' in exposureDefault) {
    return exposureDefault;
  }
  return {
    patch: {
      ...(exposure.value !== undefined ? { exposure: exposure.value } : {}),
      ...(exposureDefault.value !== undefined ? { exposureDefault: exposureDefault.value } : {}),
    },
  };
}

function parseOptionalFields(
  input: Record<string, unknown>,
  options: ParseModeOptions,
): ParsedPatch {
  const parts = [
    parseTextFields(input),
    parseListFields(input),
    parseGateFields(input),
    parseExposureFields(input, options),
  ];
  const patch: ModePatch = {};
  for (const part of parts) {
    if ('error' in part) {
      return part;
    }
    Object.assign(patch, part.patch);
  }
  return { patch };
}

export function parseModePatch(
  raw: unknown,
  requireId: boolean,
  requireName = false,
  options: ParseModeOptions = {},
): { patch: ModePatch } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'mode must be an object' };
  }
  const input = raw as Record<string, unknown>;
  const allowed = new Set([...BASE_MODE_KEYS, ...(options.allowedExtra ?? [])]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      return { error: `unknown field "${key}"; allowed: ${[...allowed].join(', ')}` };
    }
  }
  const identity = parseIdentity(input, requireId, requireName);
  if ('error' in identity) {
    return identity;
  }
  const optional = parseOptionalFields(input, options);
  if ('error' in optional) {
    return optional;
  }
  return { patch: { ...identity.patch, ...optional.patch } };
}
