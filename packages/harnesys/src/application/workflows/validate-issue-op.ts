import { WORKFLOW_ISSUE_OP_INPUT_SCHEMAS } from '@harnesys/contracts';
import { z } from 'zod';
import type { IssuePath } from './validation-utils.ts';

export interface IssueOpValidationIssue {
  path: IssuePath;
  message: string;
}

type JsonSchemaNode = Record<string, unknown>;

const schemaCache = new Map<string, JsonSchemaNode>();

function jsonSchemaFor(operation: keyof typeof WORKFLOW_ISSUE_OP_INPUT_SCHEMAS): JsonSchemaNode {
  const cached = schemaCache.get(operation);
  if (cached !== undefined) {
    return cached;
  }
  const schema = z.toJSONSchema(WORKFLOW_ISSUE_OP_INPUT_SCHEMAS[operation], {
    io: 'input',
  }) as JsonSchemaNode;
  schemaCache.set(operation, schema);
  return schema;
}

const WHOLE_TEMPLATE = /^\s*\{\{[\s\S]*\}\}\s*$/;

function referencesTemplate(value: unknown): value is string {
  return typeof value === 'string' && value.includes('{{') && value.includes('}}');
}

function isWholeTemplate(value: unknown): value is string {
  return typeof value === 'string' && WHOLE_TEMPLATE.test(value);
}

function matchesType(type: unknown, value: unknown): boolean {
  if (Array.isArray(type)) {
    return type.some((entry) => matchesType(entry, value));
  }
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function receivedTypeOf(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function expectedTypeMessage(type: unknown, value: unknown): string {
  const expected = Array.isArray(type) ? type.join(' | ') : String(type);
  return `expected ${expected}, received ${receivedTypeOf(value)}`;
}

function validateNode(
  schema: JsonSchemaNode,
  value: unknown,
  path: IssuePath,
  out: IssueOpValidationIssue[],
): void {
  if (isWholeTemplate(value)) {
    // A whole-string template can render to any JSON value; template
    // validation handles the reference itself and runtime validation checks
    // the rendered value.
    return;
  }
  if (referencesTemplate(value)) {
    // Mixed templates interpolate into a string; they satisfy string fields
    // (including uuid/enum string constraints) but not non-string types.
    let allowedTypes: unknown[] = [];
    if (Array.isArray(schema.type)) {
      allowedTypes = schema.type;
    } else if (schema.type !== undefined) {
      allowedTypes = [schema.type];
    }
    if (allowedTypes.length > 0 && !allowedTypes.includes('string')) {
      out.push({ path, message: 'template string cannot satisfy a non-string field' });
    }
    return;
  }
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf.filter(
      (entry): entry is JsonSchemaNode =>
        typeof entry === 'object' && entry !== null && !Array.isArray(entry),
    );
    if (branches.length > 0) {
      let best: IssueOpValidationIssue[] | undefined;
      for (const branch of branches) {
        const issues: IssueOpValidationIssue[] = [];
        validateNode(branch, value, path, issues);
        if (issues.length === 0) {
          return;
        }
        if (best === undefined || issues.length < best.length) {
          best = issues;
        }
      }
      out.push(...(best ?? [{ path, message: 'value does not match any allowed shape' }]));
      return;
    }
  }
  if (schema.type !== undefined && !matchesType(schema.type, value)) {
    out.push({ path, message: expectedTypeMessage(schema.type, value) });
    return;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((entry) => entry === value)) {
    out.push({
      path,
      message: `expected one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(', ')}`,
    });
  }
  if ('const' in schema && schema.const !== value) {
    out.push({ path, message: `expected ${JSON.stringify(schema.const)}` });
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      out.push({ path, message: `must be at least ${schema.minLength} characters` });
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      out.push({ path, message: `must be at most ${schema.maxLength} characters` });
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          out.push({ path, message: 'invalid format' });
        }
      } catch {
        // Ignore invalid pattern in generated schema.
      }
    }
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      out.push({ path, message: `must be >= ${schema.minimum}` });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      out.push({ path, message: `must be <= ${schema.maximum}` });
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      out.push({ path, message: `must contain at least ${schema.minItems} items` });
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      out.push({ path, message: `must contain at most ${schema.maxItems} items` });
    }
    const items =
      typeof schema.items === 'object' && schema.items !== null && !Array.isArray(schema.items)
        ? (schema.items as JsonSchemaNode)
        : undefined;
    if (items !== undefined) {
      for (const [index, entry] of value.entries()) {
        validateNode(items, entry, [...path, index], out);
      }
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    validateObjectNode(schema, value as Record<string, unknown>, path, out);
  }
}

function validateObjectNode(
  schema: JsonSchemaNode,
  record: Record<string, unknown>,
  path: IssuePath,
  out: IssueOpValidationIssue[],
): void {
  const properties =
    typeof schema.properties === 'object' && schema.properties !== null
      ? (schema.properties as Record<string, JsonSchemaNode>)
      : undefined;
  const required = Array.isArray(schema.required)
    ? schema.required.filter((entry): entry is string => typeof entry === 'string')
    : [];
  for (const key of required) {
    if (!Object.hasOwn(record, key)) {
      out.push({ path: [...path, key], message: 'required field is missing' });
    }
  }
  for (const [key, entry] of Object.entries(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    const propertySchema = properties?.[key];
    if (propertySchema !== undefined) {
      validateNode(propertySchema, entry, [...path, key], out);
      continue;
    }
    if (schema.additionalProperties === true) {
      continue;
    }
    out.push({
      path: [...path, key],
      message: `unknown field (allowed: ${Object.keys(properties ?? {}).join(', ') || 'none'})`,
    });
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkRequiredBoardIds(
  operation: keyof typeof WORKFLOW_ISSUE_OP_INPUT_SCHEMAS,
  input: unknown,
  out: IssueOpValidationIssue[],
): void {
  if (operation === 'create' && isObjectRecord(input)) {
    if (input.boardId === undefined) {
      out.push({
        path: ['boardId'],
        message: 'required field is missing (issueOp create needs boardId)',
      });
    }
    return;
  }
  if (operation === 'createMany' && isObjectRecord(input) && Array.isArray(input.items)) {
    for (const [index, item] of input.items.entries()) {
      if (isObjectRecord(item) && item.boardId === undefined) {
        out.push({
          path: ['items', index, 'boardId'],
          message: 'required field is missing (issueOp createMany items need boardId)',
        });
      }
    }
  }
}

export function validateIssueOpInput(
  operation: keyof typeof WORKFLOW_ISSUE_OP_INPUT_SCHEMAS,
  input: unknown,
): IssueOpValidationIssue[] {
  const out: IssueOpValidationIssue[] = [];
  validateNode(jsonSchemaFor(operation), input, [], out);
  checkRequiredBoardIds(operation, input, out);
  return out;
}
