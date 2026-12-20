import { z } from 'zod';
import {
  checkWorkflowJsonSchemaKeywords,
  isWorkflowJsonSchemaRecord,
  isWorkflowJsonSchemaValue,
  type WorkflowJsonSchemaIssue,
  workflowJsonSchemaByteLength,
} from './workflows-json-schema-keywords.ts';

export type { WorkflowJsonSchemaIssue } from './workflows-json-schema-keywords.ts';

export const WORKFLOW_JSON_SCHEMA_MAX_BYTES = 200_000;
export const WORKFLOW_JSON_SCHEMA_MAX_DEPTH = 32;

const NUMBER_KEYWORDS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
];

function addIssue(
  issues: WorkflowJsonSchemaIssue[],
  path: Array<string | number>,
  message: string,
): void {
  issues.push({ path, message });
}

function checkNumberBounds(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = schema;
  if (typeof minimum === 'number' && typeof maximum === 'number' && minimum > maximum) {
    addIssue(
      issues,
      [...path, 'minimum'],
      `minimum (${minimum}) is greater than maximum (${maximum})`,
    );
  }
  if (
    typeof exclusiveMinimum === 'number' &&
    typeof maximum === 'number' &&
    exclusiveMinimum >= maximum
  ) {
    addIssue(
      issues,
      [...path, 'exclusiveMinimum'],
      `exclusiveMinimum (${exclusiveMinimum}) is not below maximum (${maximum})`,
    );
  }
  if (
    typeof minimum === 'number' &&
    typeof exclusiveMaximum === 'number' &&
    minimum >= exclusiveMaximum
  ) {
    addIssue(
      issues,
      [...path, 'exclusiveMaximum'],
      `exclusiveMaximum (${exclusiveMaximum}) is not above minimum (${minimum})`,
    );
  }
  if (
    typeof exclusiveMinimum === 'number' &&
    typeof exclusiveMaximum === 'number' &&
    exclusiveMinimum >= exclusiveMaximum
  ) {
    addIssue(
      issues,
      [...path, 'exclusiveMaximum'],
      `exclusiveMaximum (${exclusiveMaximum}) is not above exclusiveMinimum (${exclusiveMinimum})`,
    );
  }
}

function checkNumberKeywordGuards(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  const type = schema.type;
  if (type === undefined) {
    return;
  }
  const types = Array.isArray(type) ? type : [type];
  if (types.includes('number') || types.includes('integer')) {
    return;
  }
  for (const key of NUMBER_KEYWORDS) {
    if (schema[key] !== undefined) {
      addIssue(issues, [...path, key], `${key} only applies to number schemas`);
    }
  }
}

function walkSchema(
  value: unknown,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowJsonSchemaIssue[],
): void {
  if (depth > WORKFLOW_JSON_SCHEMA_MAX_DEPTH) {
    addIssue(issues, path, `JSON Schema nesting exceeds ${WORKFLOW_JSON_SCHEMA_MAX_DEPTH} levels`);
    return;
  }
  if (typeof value === 'boolean') {
    return;
  }
  if (!isWorkflowJsonSchemaRecord(value)) {
    addIssue(issues, path, 'schema must be a JSON object or boolean');
    return;
  }
  checkWorkflowJsonSchemaKeywords(value, path, issues);
  checkNumberKeywordGuards(issues, value, path);
  checkNumberBounds(issues, value, path);
  walkChildren(value, path, depth, issues);
}

function walkChildren(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowJsonSchemaIssue[],
): void {
  if (isWorkflowJsonSchemaRecord(schema.properties)) {
    for (const [key, child] of Object.entries(schema.properties)) {
      walkSchema(child, [...path, 'properties', key], depth + 1, issues);
    }
  }
  if (isWorkflowJsonSchemaRecord(schema.additionalProperties)) {
    walkSchema(schema.additionalProperties, [...path, 'additionalProperties'], depth + 1, issues);
  }
  walkItems(schema.items, [...path, 'items'], depth + 1, issues);
  if (Array.isArray(schema.prefixItems)) {
    for (const [index, child] of schema.prefixItems.entries()) {
      walkSchema(child, [...path, 'prefixItems', index], depth + 1, issues);
    }
  }
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    const list = schema[key];
    if (Array.isArray(list)) {
      for (const [index, child] of list.entries()) {
        walkSchema(child, [...path, key, index], depth + 1, issues);
      }
    }
  }
  if (schema.not !== undefined) {
    walkSchema(schema.not, [...path, 'not'], depth + 1, issues);
  }
  walkDefinitions(schema, path, depth + 1, issues);
}

function walkItems(
  items: unknown,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowJsonSchemaIssue[],
): void {
  if (typeof items === 'boolean' || isWorkflowJsonSchemaRecord(items)) {
    walkSchema(items, path, depth, issues);
  } else if (Array.isArray(items)) {
    for (const [index, child] of items.entries()) {
      walkSchema(child, [...path, index], depth, issues);
    }
  }
}

function walkDefinitions(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowJsonSchemaIssue[],
): void {
  for (const key of ['$defs', 'definitions']) {
    const defs = schema[key];
    if (!isWorkflowJsonSchemaRecord(defs)) {
      continue;
    }
    for (const [name, child] of Object.entries(defs)) {
      walkSchema(child, [...path, key, name], depth, issues);
    }
  }
}

export function findWorkflowJsonSchemaIssues(value: unknown): WorkflowJsonSchemaIssue[] {
  const issues: WorkflowJsonSchemaIssue[] = [];
  const bytes = workflowJsonSchemaByteLength(value);
  if (bytes === null) {
    return [{ path: [], message: 'schema must be JSON-serializable' }];
  }
  if (bytes > WORKFLOW_JSON_SCHEMA_MAX_BYTES) {
    issues.push({
      path: [],
      message: `schema is ${bytes} bytes; the limit is ${WORKFLOW_JSON_SCHEMA_MAX_BYTES} bytes`,
    });
  }
  walkSchema(value, [], 0, issues);
  return issues;
}

export const WorkflowJsonSchemaSchema = z
  .union([z.boolean(), z.record(z.string(), z.unknown())])
  .superRefine((value, ctx) => {
    for (const issue of findWorkflowJsonSchemaIssues(value)) {
      ctx.addIssue({
        code: 'custom',
        path: issue.path,
        message: issue.message,
      });
    }
  });
export type WorkflowJsonSchema = z.infer<typeof WorkflowJsonSchemaSchema>;

export { isWorkflowJsonSchemaValue };
