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

function implicitTypeValue(schema: JsonSchema, root: JsonSchema, depth: number): unknown {
  if (depth >= MAX_DEFAULT_DEPTH) {
    return undefined;
  }
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return undefined;
  }
  const kind = jsonSchemaKind(resolved, root);
  if (kind === 'boolean') {
    return false;
  }
  if (kind === 'array') {
    return [];
  }
  if (kind === 'object') {
    return defaultObjectValue(resolved, root, depth + 1);
  }
  return undefined;
}

function defaultObjectValue(
  schema: Record<string, unknown>,
  root: JsonSchema,
  depth: number,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  if (depth >= MAX_DEFAULT_DEPTH) {
    return output;
  }
  for (const property of jsonSchemaObjectProperties(schema, root)) {
    const explicit = defaultValueForSchema(property.schema, root);
    if (explicit !== undefined) {
      output[property.key] = explicit;
      continue;
    }
    if (property.required) {
      const implicit = implicitTypeValue(property.schema, root, depth + 1);
      if (implicit !== undefined) {
        output[property.key] = implicit;
      }
    }
  }
  return output;
}

/**
 * Form-friendly initial value. Explicit `default`/`const` always win. Only
 * required properties receive implicit type fallbacks (`false`, `[]`, object
 * with its required/default children); untouched optional fields stay omitted
 * so submitting the form does not invent values the schema did not ask for.
 */
export function initialJsonSchemaValue(schema: JsonSchema, root: JsonSchema = schema): unknown {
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
    return defaultObjectValue(resolved, root, 0);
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
