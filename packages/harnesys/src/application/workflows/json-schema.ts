import {
  findWorkflowJsonSchemaIssues,
  isWorkflowJsonSchemaValue,
  type WorkflowJsonSchema,
} from '@harnesys/contracts';
import type { ErrorObject, ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import type {
  WorkflowSchemaIssue,
  WorkflowSchemaValidationError,
  WorkflowSchemaValidationResult,
} from './types.ts';
import { actionForValidationIssue } from './validation-utils.ts';

const JSON_SCHEMA_DRAFT_2020_12 = '2020-12';
const TYPE_NAMES = ['null', 'boolean', 'object', 'array', 'number', 'string', 'integer'] as const;

const ajv = new Ajv2020({ strict: false, allErrors: true, addUsedSchema: false });
const validatorCache = new WeakMap<object, ValidateFunction>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function addIssue(
  issues: WorkflowSchemaIssue[],
  path: Array<string | number>,
  code: string,
  message: string,
): void {
  issues.push({
    path,
    code,
    message,
    action: actionForValidationIssue({ code, path, severity: 'error' }),
  });
}

function typeListOf(value: unknown): string[] | null {
  if (typeof value === 'string') {
    return TYPE_NAMES.includes(value as (typeof TYPE_NAMES)[number]) ? [value] : null;
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
    return value as string[];
  }
  return null;
}

function matchesType(value: unknown, typeName: string): boolean {
  switch (typeName) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'object':
      return isRecord(value);
    case 'array':
      return Array.isArray(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'string':
      return typeof value === 'string';
    default:
      return false;
  }
}

function matchesAnyType(value: unknown, types: readonly string[]): boolean {
  return types.some((typeName) => matchesType(value, typeName));
}

function checkBoundPair(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  issues: WorkflowSchemaIssue[],
  minKey: string,
  maxKey: string,
): void {
  const min = schema[minKey];
  const max = schema[maxKey];
  if (typeof min === 'number' && typeof max === 'number' && min > max) {
    addIssue(
      issues,
      [...path, minKey],
      'schema_contradiction',
      `${minKey} (${min}) is greater than ${maxKey} (${max})`,
    );
  }
}

function checkSchemaSpecifics(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  issues: WorkflowSchemaIssue[],
): void {
  if (schema.$schema !== undefined) {
    if (typeof schema.$schema !== 'string' || !schema.$schema.includes(JSON_SCHEMA_DRAFT_2020_12)) {
      addIssue(
        issues,
        [...path, '$schema'],
        'schema_dialect',
        'workflow JSON Schemas must use draft 2020-12',
      );
    }
  }
  checkBoundPair(schema, path, issues, 'minLength', 'maxLength');
  checkBoundPair(schema, path, issues, 'minItems', 'maxItems');
  checkBoundPair(schema, path, issues, 'minProperties', 'maxProperties');
  const types = typeListOf(schema.type);
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const propertyNames = Object.keys(properties);
  if (
    schema.additionalProperties === false &&
    typeof schema.minProperties === 'number' &&
    schema.minProperties > propertyNames.length
  ) {
    addIssue(
      issues,
      [...path, 'minProperties'],
      'schema_contradiction',
      `minProperties (${schema.minProperties}) exceeds declared properties (${propertyNames.length}) while additionalProperties is false`,
    );
  }
  if (
    Array.isArray(schema.required) &&
    typeof schema.maxProperties === 'number' &&
    schema.required.length > schema.maxProperties
  ) {
    addIssue(
      issues,
      [...path, 'maxProperties'],
      'schema_contradiction',
      `maxProperties (${schema.maxProperties}) is smaller than required properties (${schema.required.length})`,
    );
  }
  if (types !== null) {
    if (schema.const !== undefined && !matchesAnyType(schema.const, types)) {
      addIssue(
        issues,
        [...path, 'const'],
        'schema_contradiction',
        'const value does not match the declared type',
      );
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      if (!schema.enum.some((entry) => matchesAnyType(entry, types))) {
        addIssue(
          issues,
          [...path, 'enum'],
          'schema_contradiction',
          'no enum value matches the declared type',
        );
      }
    }
  }
}

function walkSchemaChildren(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowSchemaIssue[],
): void {
  if (depth > 64) {
    addIssue(issues, path, 'schema_invalid', 'JSON Schema nesting exceeds 64 levels');
    return;
  }
  const mapKeys = ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'];
  for (const key of mapKeys) {
    const map = schema[key];
    if (!isRecord(map)) {
      continue;
    }
    for (const [name, child] of Object.entries(map)) {
      walkSchemaValue(child, [...path, key, name], depth + 1, issues);
    }
  }
  const singleKeys = [
    'additionalProperties',
    'items',
    'contains',
    'propertyNames',
    'not',
    'if',
    'then',
    'else',
    'unevaluatedProperties',
    'unevaluatedItems',
    'additionalItems',
  ];
  for (const key of singleKeys) {
    const child = schema[key];
    if (child !== undefined) {
      walkSchemaValue(child, [...path, key], depth + 1, issues);
    }
  }
  const listKeys = ['prefixItems', 'allOf', 'anyOf', 'oneOf'];
  for (const key of listKeys) {
    const list = schema[key];
    if (Array.isArray(list)) {
      for (const [index, child] of list.entries()) {
        walkSchemaValue(child, [...path, key, index], depth + 1, issues);
      }
    }
  }
}

function walkSchemaValue(
  value: unknown,
  path: Array<string | number>,
  depth: number,
  issues: WorkflowSchemaIssue[],
): void {
  if (typeof value === 'boolean') {
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  checkSchemaSpecifics(value, path, issues);
  walkSchemaChildren(value, path, depth, issues);
}

function compileAjvSchema(schema: WorkflowJsonSchema): ValidateFunction {
  if (typeof schema === 'boolean') {
    return ajv.compile(schema) as ValidateFunction;
  }
  const cached = validatorCache.get(schema);
  if (cached !== undefined) {
    return cached;
  }
  const compiled = ajv.compile(schema) as ValidateFunction;
  validatorCache.set(schema, compiled);
  return compiled;
}

function schemaIssueCodeForMessage(message: string): string {
  return /greater than|not below|not above|only applies to|not declared in properties|not present in enum|must be unique|does not match the declared type|no enum value matches/i.test(
    message,
  )
    ? 'schema_contradiction'
    : 'schema_invalid';
}

export function validateJsonSchemaDefinition(schema: unknown): WorkflowSchemaIssue[] {
  const issues: WorkflowSchemaIssue[] = [];
  for (const issue of findWorkflowJsonSchemaIssues(schema)) {
    addIssue(issues, issue.path, schemaIssueCodeForMessage(issue.message), issue.message);
  }
  if (!isWorkflowJsonSchemaValue(schema)) {
    return issues;
  }
  const recordSchema = typeof schema === 'boolean' ? null : schema;
  if (recordSchema !== null) {
    walkSchemaValue(recordSchema, [], 0, issues);
  }
  try {
    compileAjvSchema(schema);
  } catch (error) {
    addIssue(
      issues,
      [],
      'schema_invalid',
      `schema does not compile with Ajv draft 2020-12: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return issues;
}

function decodePointerSegment(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function instancePathSegments(instancePath: string): Array<string | number> {
  if (instancePath.length === 0) {
    return [];
  }
  return instancePath
    .split('/')
    .slice(1)
    .map((raw) => {
      const segment = decodePointerSegment(raw);
      return /^(0|[1-9][0-9]*)$/.test(segment) ? Number.parseInt(segment, 10) : segment;
    });
}

function errorPathOf(error: ErrorObject): Array<string | number> {
  const base = instancePathSegments(error.instancePath);
  if (error.keyword === 'required') {
    const missing = (error.params as { missingProperty?: unknown }).missingProperty;
    if (typeof missing === 'string') {
      return [...base, missing];
    }
  }
  if (error.keyword === 'additionalProperties') {
    const extra = (error.params as { additionalProperty?: unknown }).additionalProperty;
    if (typeof extra === 'string') {
      return [...base, extra];
    }
  }
  return base;
}

export function validateJsonSchemaValue(
  schema: WorkflowJsonSchema,
  value: unknown,
): WorkflowSchemaValidationResult {
  let validate: ValidateFunction;
  try {
    validate = compileAjvSchema(schema);
  } catch (error) {
    return {
      ok: false,
      errors: [
        {
          path: [],
          message: `schema does not compile: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
  if (validate(value)) {
    return { ok: true, errors: [] };
  }
  const errors: WorkflowSchemaValidationError[] = (validate.errors ?? []).map((error) => ({
    path: errorPathOf(error),
    message: error.message ?? 'schema validation failed',
  }));
  return { ok: false, errors };
}
