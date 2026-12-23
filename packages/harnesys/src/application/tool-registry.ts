import type { ErrorObject } from 'ajv';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import type { AgentPacks } from '../domain/pack.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { isOn } from './capability-explain.ts';
import { resolveToolAlias } from './tool-aliases.ts';
import {
  isCorePackToolName,
  isToolAllowed,
  isToolAllowlistExempt,
  toolAllowlistOf,
} from './tool-availability.ts';

// Tool schemas generated from contracts carry stable `$id`s and are cloned per
// pack instantiation. Do not register them in Ajv's global schema map by id, or
// validating a second copy throws "schema with key or id ... already exists".
const ajv2020 = new Ajv2020({ strict: false, allErrors: true, addUsedSchema: false });
const ajvDraft07 = new Ajv({ strict: false, allErrors: true, addUsedSchema: false });
const MAX_ERROR_LINES = 12;
const MAX_ARMS = 6;
const MAX_RECEIVED_KEYS = 8;
const ARGUMENT_WRAPPER_KEYS = ['input', 'arguments', 'args', 'body'] as const;

function ajvOf(schema: unknown): typeof ajvDraft07 {
  const dialect = (schema as { $schema?: string } | null)?.$schema ?? '';
  return dialect.includes('2020-12') ? ajv2020 : ajvDraft07;
}
export function createToolRegistry(tools: ToolDefinition[] = []): Map<string, ToolDefinition> {
  const map = new Map<string, ToolDefinition>();
  for (const t of tools) {
    if (map.has(t.name)) {
      throw new Error(`tool collision: ${t.name}`);
    }
    map.set(t.name, t);
  }
  return map;
}
export function mergeTools(
  base: Map<string, ToolDefinition>,
  extra: ToolDefinition[],
): Map<string, ToolDefinition> {
  const merged = new Map(base);
  for (const t of extra) {
    if (merged.has(t.name)) {
      throw new Error(`tool collision: ${t.name}`);
    }
    merged.set(t.name, t);
  }
  return merged;
}
export interface DeniedToolFilter {
  mcpServers?: string[];
  disallowedTools?: string[];
  tools?: string[];
  packs?: AgentPacks;
}
export function subtractDeniedTools(
  registry: Map<string, ToolDefinition>,
  agent: DeniedToolFilter,
): Map<string, ToolDefinition> {
  const blocked = new Set((agent.disallowedTools ?? []).map(resolveToolAlias));
  const allowedServers = new Set(agent.mcpServers ?? []);
  const listed = agent.tools;
  const allowed = listed === undefined ? undefined : toolAllowlistOf(listed);
  const coreOn = isOn(agent.packs?.core);
  const out = new Map<string, ToolDefinition>();
  for (const [name, def] of registry) {
    const isMcp = def.operations?.includes('mcp') ?? false;
    if (isMcp && def.group !== undefined && !allowedServers.has(def.group)) {
      continue;
    }
    if (blocked.has(name)) {
      continue;
    }
    if (
      allowed !== undefined &&
      !isToolAllowed(allowed, name) &&
      !isToolAllowlistExempt(name, undefined, coreOn) &&
      !(coreOn && isCorePackToolName(name))
    ) {
      continue;
    }
    out.set(name, def);
  }
  return out;
}
export function validateToolInput(
  schema: unknown,
  data: unknown,
): {
  ok: boolean;
  errors?: string;
} {
  const ajv = ajvOf(schema);
  const valid = ajv.validate(schema as never, data);
  if (valid) {
    return { ok: true };
  }
  return { ok: false, errors: formatAjvErrors(ajv.errors ?? [], data).join('; ') };
}
export function formatAjvErrors(errors: readonly ErrorObject[], data?: unknown): string[] {
  const consumed = new Set<ErrorObject>();
  const collapsed = new Map<ErrorObject, string>();
  for (const error of errors) {
    if (!isCombinator(error)) {
      continue;
    }
    const arms = collectArms(error, errors, consumed);
    if (arms.length === 0) {
      continue;
    }
    const shown = arms.map((arm) => armSummary(arm, error.instancePath));
    const visible = shown.slice(0, MAX_ARMS);
    const more = shown.length > visible.length ? `, +${shown.length - visible.length} more` : '';
    collapsed.set(error, `expected one of: ${visible.join(', ')}${more} — at ${pathOf(error)}`);
  }
  const lines: string[] = [];
  for (const error of errors) {
    if (consumed.has(error)) {
      continue;
    }
    lines.push(
      collapsed.get(error) ??
        `${error.message ?? 'failed a schema constraint'}${enumAllowedValues(error)} — at ${pathOf(error)}${receivedTypeHint(error, data)}${receivedKeysHint(error, data)}`,
    );
  }
  if (lines.length <= MAX_ERROR_LINES) {
    return lines;
  }
  return [...lines.slice(0, MAX_ERROR_LINES), `+${lines.length - MAX_ERROR_LINES} more`];
}
function isCombinator(error: ErrorObject): boolean {
  return error.keyword === 'oneOf' || error.keyword === 'anyOf';
}
function enumAllowedValues(error: ErrorObject): string {
  if (error.keyword !== 'enum') {
    return '';
  }
  const allowed = (error.params as { allowedValues?: unknown }).allowedValues;
  if (!Array.isArray(allowed) || allowed.length === 0) {
    return '';
  }
  return ` (allowed: ${allowed.map((value) => JSON.stringify(value)).join(', ')})`;
}
function collectArms(
  parent: ErrorObject,
  flat: readonly ErrorObject[],
  consumed: Set<ErrorObject>,
): ErrorObject[][] {
  const raw: unknown = (parent as { errors?: unknown }).errors;
  const attached = Array.isArray(raw)
    ? raw
        .filter((arm): arm is ErrorObject[] => Array.isArray(arm))
        .map((arm) => arm as ErrorObject[])
    : [];
  if (attached.length > 0) {
    for (const arm of attached) {
      for (const error of arm) {
        consumed.add(error);
      }
    }
    return attached;
  }
  const prefix = `${parent.schemaPath}/`;
  const byArm = new Map<string, ErrorObject[]>();
  for (const error of flat) {
    const schemaPath: unknown = (error as { schemaPath?: unknown }).schemaPath;
    if (error === parent || typeof schemaPath !== 'string' || !schemaPath.startsWith(prefix)) {
      continue;
    }
    if (!withinPath(parent.instancePath, error.instancePath)) {
      continue;
    }
    const arm = schemaPath.slice(prefix.length).split('/')[0] ?? '';
    const bucket = byArm.get(arm) ?? [];
    bucket.push(error);
    byArm.set(arm, bucket);
    consumed.add(error);
  }
  return [...byArm.values()];
}
function withinPath(parent: string, child: string): boolean {
  return parent === '' || child === parent || child.startsWith(`${parent}/`);
}
function armSummary(arm: readonly ErrorObject[], rootPath: string): string {
  const missing = arm
    .filter((error) => error.keyword === 'required' && error.instancePath === rootPath)
    .map((error) => missingProperty(error))
    .filter((name): name is string => name !== undefined);
  if (missing.length > 0) {
    return `requires ${missing.join(', ')}`;
  }
  const first = arm.find((error) => error.instancePath === rootPath) ?? arm[0];
  return first?.message ?? 'does not match';
}
function missingProperty(error: ErrorObject): string | undefined {
  const params = error.params as { missingProperty?: unknown };
  return typeof params.missingProperty === 'string' ? params.missingProperty : undefined;
}
function pathOf(error: ErrorObject): string {
  return error.instancePath === '' ? '(root)' : error.instancePath;
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isJsonObjectString(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) {
    return false;
  }
  try {
    return isPlainObject(JSON.parse(trimmed));
  } catch {
    return false;
  }
}
function valueAtInstancePath(data: unknown, path: string): unknown {
  if (data === undefined || data === null || path === '') {
    return data;
  }
  let current: unknown = data;
  for (const rawSegment of path.slice(1).split('/')) {
    const segment = rawSegment.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(current)) {
      current = current[Number(segment)];
    } else if (isPlainObject(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function receivedTypeHint(error: ErrorObject, data: unknown): string {
  if (error.keyword !== 'type') {
    return '';
  }
  const expected = (error.params as { type?: unknown }).type;
  const value = valueAtInstancePath(data, error.instancePath);
  if (expected === 'object' && isJsonObjectString(value)) {
    return '; the value is a JSON string containing an object — pass the parsed object directly, do not stringify it';
  }
  return '';
}

function receivedKeysHint(error: ErrorObject, data: unknown): string {
  if (error.keyword !== 'required' || error.instancePath !== '' || !isPlainObject(data)) {
    return '';
  }
  const keys = Object.keys(data).sort();
  const shown = keys.slice(0, MAX_RECEIVED_KEYS);
  const more = keys.length > shown.length ? `, +${keys.length - shown.length} more` : '';
  const list = shown.length > 0 ? `${shown.join(', ')}${more}` : '(none)';
  let hint = `; received keys: ${list}`;
  const wrapper = ARGUMENT_WRAPPER_KEYS.find((key) => keys.includes(key));
  if (wrapper !== undefined) {
    hint += `; pass fields directly at the top level (do not wrap arguments in "${wrapper}")`;
    if (isJsonObjectString(data[wrapper])) {
      hint += `; the "${wrapper}" value is a JSON string — pass its fields directly as top-level fields, not as a JSON string`;
    }
  }
  return hint;
}
