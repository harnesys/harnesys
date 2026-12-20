import { isJsonSchemaObject, type JsonSchemaIssue, type JsonSchemaPath } from './json-schema-types';

export type JsonParseResult = { ok: true; value: unknown } | { ok: false; error: string };

export function parseJsonText(text: string): JsonParseResult {
  if (text.trim().length === 0) {
    return { ok: true, value: undefined };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Invalid JSON',
    };
  }
}

export function deepJsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((entry, index) => deepJsonEqual(entry, right[index]))
    );
  }
  if (isJsonSchemaObject(left) && isJsonSchemaObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) {
      return false;
    }
    return leftKeys.every((key) => key in right && deepJsonEqual(left[key], right[key]));
  }
  return false;
}

function articleFor(type: string): string {
  if (type === 'integer' || type === 'array' || type === 'object') {
    return `an ${type}`;
  }
  return `a ${type}`;
}

function typeMessage(types: readonly string[]): string {
  if (types.length === 1) {
    const type = types[0] ?? 'value';
    return `Must be ${articleFor(type)}`;
  }
  return `Must be one of: ${types.join(', ')}`;
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isJsonSchemaObject(value);
    default:
      return true;
  }
}

function schemaTypes(type: unknown): string[] {
  if (typeof type === 'string') {
    return [type];
  }
  if (Array.isArray(type)) {
    return type.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
}

export function checkType(
  schema: Record<string, unknown>,
  value: unknown,
  path: JsonSchemaPath,
  issues: JsonSchemaIssue[],
): void {
  const types = schemaTypes(schema.type);
  if (types.length === 0) {
    return;
  }
  if (types.some((entry) => matchesType(entry, value))) {
    return;
  }
  issues.push({ path, message: typeMessage(types) });
}

export function checkEnum(
  schema: Record<string, unknown>,
  value: unknown,
  path: JsonSchemaPath,
  issues: JsonSchemaIssue[],
): void {
  if (Array.isArray(schema.enum)) {
    if (!schema.enum.some((entry) => deepJsonEqual(entry, value))) {
      issues.push({ path, message: 'Must be one of the allowed values' });
    }
    return;
  }
  if ('const' in schema && !deepJsonEqual(schema.const, value)) {
    issues.push({ path, message: `Must equal ${JSON.stringify(schema.const)}` });
  }
}

export function checkString(
  schema: Record<string, unknown>,
  value: string,
  path: JsonSchemaPath,
  issues: JsonSchemaIssue[],
): void {
  const length = Array.from(value).length;
  if (typeof schema.minLength === 'number' && length < schema.minLength) {
    issues.push({ path, message: `Must be at least ${schema.minLength} characters` });
  }
  if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
    issues.push({ path, message: `Must be at most ${schema.maxLength} characters` });
  }
  if (typeof schema.pattern === 'string') {
    try {
      if (!new RegExp(schema.pattern).test(value)) {
        issues.push({ path, message: `Must match pattern ${schema.pattern}` });
      }
    } catch {
      // Invalid pattern in the schema is ignored, matching draft 2020-12 leniency.
    }
  }
}

export function checkNumber(
  schema: Record<string, unknown>,
  value: number,
  path: JsonSchemaPath,
  issues: JsonSchemaIssue[],
): void {
  if (typeof schema.minimum === 'number' && value < schema.minimum) {
    issues.push({ path, message: `Must be at least ${schema.minimum}` });
  }
  if (typeof schema.maximum === 'number' && value > schema.maximum) {
    issues.push({ path, message: `Must be at most ${schema.maximum}` });
  }
  if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
    issues.push({ path, message: `Must be greater than ${schema.exclusiveMinimum}` });
  }
  if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
    issues.push({ path, message: `Must be less than ${schema.exclusiveMaximum}` });
  }
  if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
    const ratio = value / schema.multipleOf;
    if (Math.abs(ratio - Math.round(ratio)) > 1e-9) {
      issues.push({ path, message: `Must be a multiple of ${schema.multipleOf}` });
    }
  }
}
