import {
  jsonSchemaKind,
  jsonSchemaObjectProperties,
  resolvedJsonSchemaObject,
} from './json-schema-resolve';
import {
  isJsonSchemaObject,
  isPlainJsonObject,
  type JsonSchema,
  toJsonSchema,
} from './json-schema-types';

const MAX_DEFAULT_DEPTH = 32;

export function cloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => cloneJsonValue(entry)) as T;
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    output[key] = cloneJsonValue(entry);
  }
  return output as T;
}

function defaultObjectValue(
  schema: Record<string, unknown>,
  root: JsonSchema,
  depth: number,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const property of jsonSchemaObjectProperties(schema, root)) {
    const value = initialJsonSchemaValue(property.schema, root, depth + 1);
    if (value !== undefined) {
      output[property.key] = value;
    }
  }
  return output;
}

/**
 * Form-friendly initial value: explicit `default`/`const`, `false` for booleans,
 * `[]` for arrays and an object populated with child defaults for objects.
 */
export function initialJsonSchemaValue(
  schema: JsonSchema,
  root: JsonSchema = schema,
  depth = 0,
): unknown {
  if (depth >= MAX_DEFAULT_DEPTH) {
    return undefined;
  }
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return undefined;
  }
  if (resolved.default !== undefined) {
    return cloneJsonValue(resolved.default);
  }
  if ('const' in resolved && resolved.const !== undefined) {
    return cloneJsonValue(resolved.const);
  }
  const kind = jsonSchemaKind(resolved, root);
  if (kind === 'boolean') {
    return false;
  }
  if (kind === 'array') {
    return [];
  }
  if (kind === 'object') {
    return defaultObjectValue(resolved, root, depth);
  }
  return undefined;
}

export function defaultValueForSchema(schema: JsonSchema, root: JsonSchema = schema): unknown {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return undefined;
  }
  if (resolved.default !== undefined) {
    return cloneJsonValue(resolved.default);
  }
  if ('const' in resolved) {
    return cloneJsonValue(resolved.const);
  }
  return undefined;
}

export function mergeInitialFormValue(
  schema: JsonSchema,
  existing: unknown,
  root: JsonSchema = schema,
): unknown {
  const base = initialJsonSchemaValue(schema, root);
  if (!isPlainJsonObject(base) || !isPlainJsonObject(existing)) {
    return existing === undefined ? base : existing;
  }
  return { ...base, ...existing };
}

export function coerceJsonSchema(schema: unknown): JsonSchema {
  if (typeof schema === 'boolean' || isJsonSchemaObject(schema)) {
    return schema;
  }
  return toJsonSchema(schema);
}
