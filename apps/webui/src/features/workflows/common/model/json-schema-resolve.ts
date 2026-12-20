import {
  isJsonSchemaObject,
  type JsonSchema,
  type JsonSchemaKind,
  type JsonSchemaObjectProperty,
} from './json-schema-types';

export const JSON_SCHEMA_MAX_REF_DEPTH = 16;

const KNOWN_KINDS: readonly JsonSchemaKind[] = [
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
];

function decodePointerSegment(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function resolvePointer(root: JsonSchema, pointer: string): JsonSchema | null {
  if (pointer === '#' || pointer === '') {
    return root;
  }
  if (!pointer.startsWith('#/')) {
    return null;
  }
  let current: unknown = root;
  for (const raw of pointer.slice(2).split('/')) {
    const segment = decodePointerSegment(raw);
    if (Array.isArray(current)) {
      const index = Number.parseInt(segment, 10);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return null;
      }
      current = current[index];
      continue;
    }
    if (!isJsonSchemaObject(current) || !(segment in current)) {
      return null;
    }
    current = current[segment];
  }
  if (typeof current === 'boolean' || isJsonSchemaObject(current)) {
    return current;
  }
  return null;
}

/** Resolve local `$ref` (`#/$defs/...` or `#/definitions/...`). Cycles and bad refs become `true`. */
export function resolveJsonSchema(
  schema: JsonSchema,
  root: JsonSchema = schema,
  depth = 0,
  seen: ReadonlySet<string> = new Set(),
): JsonSchema {
  if (!isJsonSchemaObject(schema)) {
    return schema;
  }
  const ref = schema.$ref;
  if (typeof ref !== 'string' || ref.length === 0) {
    return schema;
  }
  if (depth >= JSON_SCHEMA_MAX_REF_DEPTH || seen.has(ref)) {
    return true;
  }
  const target = resolvePointer(root, ref);
  if (target === null) {
    return true;
  }
  const nextSeen = new Set(seen);
  nextSeen.add(ref);
  return resolveJsonSchema(target, root, depth + 1, nextSeen);
}

export function resolvedJsonSchemaObject(
  schema: JsonSchema,
  root: JsonSchema = schema,
): Record<string, unknown> | null {
  const resolved = resolveJsonSchema(schema, root);
  return isJsonSchemaObject(resolved) ? resolved : null;
}

function schemaTypes(schema: Record<string, unknown>): string[] {
  const { type } = schema;
  if (typeof type === 'string') {
    return [type];
  }
  if (Array.isArray(type)) {
    return type.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
}

export function jsonSchemaTypeList(schema: JsonSchema, root: JsonSchema = schema): string[] {
  const resolved = resolvedJsonSchemaObject(schema, root);
  return resolved === null ? [] : schemaTypes(resolved);
}

export function jsonSchemaKind(schema: JsonSchema, root: JsonSchema = schema): JsonSchemaKind {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return 'unknown';
  }
  if (Array.isArray(resolved.enum)) {
    return 'enum';
  }
  if ('const' in resolved) {
    return 'enum';
  }
  for (const type of schemaTypes(resolved)) {
    if (type === 'null') {
      continue;
    }
    if ((KNOWN_KINDS as readonly string[]).includes(type)) {
      return type as JsonSchemaKind;
    }
  }
  if (isJsonSchemaObject(resolved.properties) || Array.isArray(resolved.required)) {
    return 'object';
  }
  if (
    resolved.items !== undefined ||
    Array.isArray(resolved.prefixItems) ||
    Array.isArray(resolved.required)
  ) {
    return 'array';
  }
  return 'unknown';
}

export function jsonSchemaNullable(schema: JsonSchema, root: JsonSchema = schema): boolean {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return true;
  }
  if (resolved.nullable === true) {
    return true;
  }
  return schemaTypes(resolved).includes('null');
}

export function jsonSchemaEffectiveFormSchema(
  schema: JsonSchema,
  root: JsonSchema = schema,
  depth = 0,
): JsonSchema {
  if (depth >= JSON_SCHEMA_MAX_REF_DEPTH) {
    return true;
  }
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return schema;
  }
  if (jsonSchemaKind(resolved, root) !== 'unknown') {
    return resolved;
  }
  let branches: unknown[] = [];
  if (Array.isArray(resolved.anyOf)) {
    branches = resolved.anyOf;
  } else if (Array.isArray(resolved.oneOf)) {
    branches = resolved.oneOf;
  }
  for (const branch of branches) {
    if (typeof branch === 'boolean' || isJsonSchemaObject(branch)) {
      if (isJsonSchemaObject(branch) && branch.type === 'null') {
        continue;
      }
      return jsonSchemaEffectiveFormSchema(branch, root, depth + 1);
    }
  }
  return true;
}

export function jsonSchemaEnumValues(
  schema: JsonSchema,
  root: JsonSchema = schema,
): unknown[] | null {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return null;
  }
  if (Array.isArray(resolved.enum)) {
    return resolved.enum;
  }
  if ('const' in resolved) {
    return [resolved.const];
  }
  return null;
}

export function jsonSchemaRequiredKeys(schema: JsonSchema, root: JsonSchema = schema): string[] {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null || !Array.isArray(resolved.required)) {
    return [];
  }
  return resolved.required.filter((entry): entry is string => typeof entry === 'string');
}

export function jsonSchemaObjectProperties(
  schema: JsonSchema,
  root: JsonSchema = schema,
): JsonSchemaObjectProperty[] {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null || !isJsonSchemaObject(resolved.properties)) {
    return [];
  }
  const required = new Set(jsonSchemaRequiredKeys(resolved, root));
  return Object.entries(resolved.properties).map(([key, child]) => ({
    key,
    schema: toJsonSchemaValue(child),
    required: required.has(key),
  }));
}

function toJsonSchemaValue(value: unknown): JsonSchema {
  if (typeof value === 'boolean') {
    return value;
  }
  if (isJsonSchemaObject(value)) {
    return value;
  }
  return true;
}

export function jsonSchemaArrayItemSchema(
  schema: JsonSchema,
  root: JsonSchema = schema,
): JsonSchema {
  const resolved = resolvedJsonSchemaObject(schema, root);
  if (resolved === null) {
    return true;
  }
  if (Array.isArray(resolved.prefixItems) && resolved.prefixItems.length > 0) {
    return toJsonSchemaValue(resolved.prefixItems[0]);
  }
  if (Array.isArray(resolved.items) && resolved.items.length > 0) {
    return toJsonSchemaValue(resolved.items[0]);
  }
  if (typeof resolved.items === 'boolean' || isJsonSchemaObject(resolved.items)) {
    return resolved.items;
  }
  return true;
}

export function jsonSchemaTitle(schema: JsonSchema, root: JsonSchema = schema): string | undefined {
  const resolved = resolvedJsonSchemaObject(schema, root);
  return typeof resolved?.title === 'string' && resolved.title.length > 0
    ? resolved.title
    : undefined;
}

export function jsonSchemaDescription(
  schema: JsonSchema,
  root: JsonSchema = schema,
): string | undefined {
  const resolved = resolvedJsonSchemaObject(schema, root);
  return typeof resolved?.description === 'string' && resolved.description.length > 0
    ? resolved.description
    : undefined;
}
