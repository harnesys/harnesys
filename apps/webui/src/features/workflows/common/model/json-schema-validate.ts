import { resolveJsonSchema } from './json-schema-resolve';
import {
  isJsonSchemaObject,
  isPlainJsonObject,
  type JsonSchema,
  type JsonSchemaIssue,
  type JsonSchemaPath,
} from './json-schema-types';
import {
  checkEnum,
  checkNumber,
  checkString,
  checkType,
  deepJsonEqual,
} from './json-schema-validate-primitives';

export type { JsonParseResult } from './json-schema-validate-primitives';
export {
  checkEnum,
  checkNumber,
  checkString,
  checkType,
  deepJsonEqual,
  parseJsonText,
} from './json-schema-validate-primitives';

interface ValidationContext {
  root: JsonSchema;
  issues: JsonSchemaIssue[];
  depth: number;
}

function childContext(context: ValidationContext): ValidationContext {
  return { root: context.root, issues: context.issues, depth: context.depth + 1 };
}

function validateAt(
  rawSchema: JsonSchema,
  value: unknown,
  path: JsonSchemaPath,
  context: ValidationContext,
): void {
  if (context.depth > 64) {
    context.issues.push({ path, message: 'Schema nesting is too deep' });
    return;
  }
  const schema = resolveJsonSchema(rawSchema, context.root);
  if (typeof schema === 'boolean') {
    if (!schema) {
      context.issues.push({ path, message: 'Value is not allowed' });
    }
    return;
  }
  if (value === undefined) {
    context.issues.push({ path, message: 'Value is required' });
    return;
  }
  if (value === null && schema.nullable === true) {
    return;
  }
  checkType(schema, value, path, context.issues);
  checkEnum(schema, value, path, context.issues);
  if (typeof value === 'string') {
    checkString(schema, value, path, context.issues);
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    checkNumber(schema, value, path, context.issues);
  } else if (Array.isArray(value)) {
    checkArray(schema, value, path, context);
  } else if (isPlainJsonObject(value)) {
    checkObject(schema, value, path, context);
  }
  checkCombinators(schema, value, path, context);
}

function checkArray(
  schema: Record<string, unknown>,
  value: unknown[],
  path: JsonSchemaPath,
  context: ValidationContext,
): void {
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
    context.issues.push({ path, message: `Must have at least ${schema.minItems} items` });
  }
  if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
    context.issues.push({ path, message: `Must have at most ${schema.maxItems} items` });
  }
  if (schema.uniqueItems === true) {
    for (let left = 0; left < value.length; left += 1) {
      for (let right = left + 1; right < value.length; right += 1) {
        if (deepJsonEqual(value[left], value[right])) {
          context.issues.push({ path: [...path, right], message: 'Items must be unique' });
        }
      }
    }
  }
  validateArrayItems(schema, value, path, context);
}

function validateArrayItems(
  schema: Record<string, unknown>,
  value: unknown[],
  path: JsonSchemaPath,
  context: ValidationContext,
): void {
  let prefix: unknown[] = [];
  let rest: unknown;
  if (Array.isArray(schema.prefixItems)) {
    prefix = schema.prefixItems;
    rest = schema.items;
  } else if (Array.isArray(schema.items)) {
    prefix = schema.items;
    rest = schema.additionalItems;
  } else {
    rest = schema.items;
  }
  const nested = childContext(context);
  for (let index = 0; index < prefix.length && index < value.length; index += 1) {
    const itemSchema = prefix[index];
    if (typeof itemSchema === 'boolean' || isJsonSchemaObject(itemSchema)) {
      validateAt(itemSchema, value[index], [...path, index], nested);
    }
  }
  if (typeof rest === 'boolean' || isJsonSchemaObject(rest)) {
    for (let index = prefix.length; index < value.length; index += 1) {
      validateAt(rest, value[index], [...path, index], nested);
    }
  }
}

function checkObject(
  schema: Record<string, unknown>,
  value: Record<string, unknown>,
  path: JsonSchemaPath,
  context: ValidationContext,
): void {
  const keys = Object.keys(value);
  if (typeof schema.minProperties === 'number' && keys.length < schema.minProperties) {
    context.issues.push({
      path,
      message: `Must have at least ${schema.minProperties} properties`,
    });
  }
  if (typeof schema.maxProperties === 'number' && keys.length > schema.maxProperties) {
    context.issues.push({
      path,
      message: `Must have at most ${schema.maxProperties} properties`,
    });
  }
  const properties = isJsonSchemaObject(schema.properties) ? schema.properties : {};
  if (Array.isArray(schema.required)) {
    for (const key of schema.required) {
      if (typeof key === 'string' && value[key] === undefined) {
        context.issues.push({ path: [...path, key], message: 'Value is required' });
      }
    }
  }
  const nested = childContext(context);
  for (const [key, childSchema] of Object.entries(properties)) {
    if (
      value[key] !== undefined &&
      (typeof childSchema === 'boolean' || isJsonSchemaObject(childSchema))
    ) {
      validateAt(childSchema, value[key], [...path, key], nested);
    }
  }
  const additional = schema.additionalProperties;
  for (const key of keys) {
    if (key in properties) {
      continue;
    }
    if (additional === false) {
      context.issues.push({ path: [...path, key], message: 'Additional property is not allowed' });
    } else if (isJsonSchemaObject(additional)) {
      validateAt(additional, value[key], [...path, key], nested);
    }
  }
}

function validateBranch(
  branch: unknown,
  value: unknown,
  path: JsonSchemaPath,
  context: ValidationContext,
): JsonSchemaIssue[] {
  if (typeof branch !== 'boolean' && !isJsonSchemaObject(branch)) {
    return [];
  }
  const issues: JsonSchemaIssue[] = [];
  validateAt(branch, value, path, {
    root: context.root,
    issues,
    depth: context.depth + 1,
  });
  return issues;
}

function checkCombinators(
  schema: Record<string, unknown>,
  value: unknown,
  path: JsonSchemaPath,
  context: ValidationContext,
): void {
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) {
      for (const issue of validateBranch(branch, value, path, context)) {
        context.issues.push(issue);
      }
    }
  }
  if (Array.isArray(schema.anyOf)) {
    const matched = schema.anyOf.some(
      (branch) => validateBranch(branch, value, path, context).length === 0,
    );
    if (!matched) {
      context.issues.push({ path, message: 'Must match at least one schema' });
    }
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter(
      (branch) => validateBranch(branch, value, path, context).length === 0,
    ).length;
    if (matches === 0) {
      context.issues.push({ path, message: 'Must match at least one schema' });
    } else if (matches > 1) {
      context.issues.push({ path, message: 'Must match only one schema' });
    }
  }
  if (schema.not !== undefined) {
    if (validateBranch(schema.not, value, path, context).length === 0) {
      context.issues.push({ path, message: 'Value is not allowed' });
    }
  }
  if (schema.if !== undefined) {
    const condition = validateBranch(schema.if, value, path, context).length === 0;
    const branch = condition ? schema.then : schema.else;
    if (branch !== undefined) {
      for (const issue of validateBranch(branch, value, path, context)) {
        context.issues.push(issue);
      }
    }
  }
}

export function validateJsonSchemaValue(
  schema: JsonSchema,
  value: unknown,
  root: JsonSchema = schema,
): JsonSchemaIssue[] {
  const issues: JsonSchemaIssue[] = [];
  validateAt(schema, value, [], { root, issues, depth: 0 });
  return issues;
}

export function validateWorkflowInputs(schema: JsonSchema, value: unknown): JsonSchemaIssue[] {
  const issues = validateJsonSchemaValue(schema, value);
  if (!isPlainJsonObject(value)) {
    issues.push({ path: [], message: 'Inputs must be a JSON object' });
  }
  return issues;
}
