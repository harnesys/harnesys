import { initialJsonSchemaValue } from './json-schema-defaults';
import type {
  JsonSchema,
  JsonSchemaFormErrors,
  JsonSchemaIssue,
  JsonSchemaPath,
} from './json-schema-types';
import { isPlainJsonObject } from './json-schema-types';

export function jsonSchemaPathKey(path: readonly (string | number)[]): string {
  let key = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      key += `[${segment}]`;
    } else if (key.length === 0) {
      key = segment;
    } else {
      key += `.${segment}`;
    }
  }
  return key;
}

export function appendJsonSchemaPath(
  path: readonly (string | number)[],
  segment: string | number,
): JsonSchemaPath {
  return [...path, segment];
}

export function errorsFromJsonSchemaIssues(
  issues: readonly JsonSchemaIssue[],
): JsonSchemaFormErrors {
  const map: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = jsonSchemaPathKey(issue.path);
    const existing = map[key];
    if (existing === undefined) {
      map[key] = [issue.message];
    } else if (!existing.includes(issue.message)) {
      existing.push(issue.message);
    }
  }
  return map;
}

export function jsonSchemaErrorMessages(
  errors: JsonSchemaFormErrors | undefined,
  path: readonly (string | number)[],
): readonly string[] {
  if (errors === undefined) {
    return [];
  }
  return errors[jsonSchemaPathKey(path)] ?? [];
}

export function hasJsonSchemaErrors(errors: JsonSchemaFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function initialWorkflowInputs(
  schema: JsonSchema,
  existing?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const base = initialJsonSchemaValue(schema);
  const record = isPlainJsonObject(base) ? base : {};
  return existing === undefined ? record : { ...record, ...existing };
}

export function formatJsonText(value: unknown): string {
  if (value === undefined) {
    return '';
  }
  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return '';
  }
}

export function jsonSchemaFieldId(idPrefix: string, path: readonly (string | number)[]): string {
  const key = jsonSchemaPathKey(path);
  const suffix = key.length === 0 ? 'root' : key.replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `${idPrefix}-${suffix}`;
}

export function enumOptionKey(value: unknown): string {
  if (typeof value === 'string') {
    return `s:${value}`;
  }
  if (typeof value === 'number') {
    return `n:${value}`;
  }
  if (typeof value === 'boolean') {
    return `b:${value}`;
  }
  if (value === null) {
    return 'null';
  }
  return `j:${JSON.stringify(value)}`;
}

export function enumOptionLabel(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  return JSON.stringify(value);
}
