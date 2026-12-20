export interface WorkflowJsonSchemaIssue {
  path: Array<string | number>;
  message: string;
}

const JSON_SCHEMA_TYPES = [
  'null',
  'boolean',
  'object',
  'array',
  'number',
  'string',
  'integer',
] as const;
const JSON_SCHEMA_TYPE_SET = new Set<string>(JSON_SCHEMA_TYPES);
const OBJECT_KEYWORDS = [
  'properties',
  'required',
  'additionalProperties',
  'minProperties',
  'maxProperties',
];
const ARRAY_KEYWORDS = ['items', 'prefixItems', 'minItems', 'maxItems', 'uniqueItems'];
const STRING_KEYWORDS = ['minLength', 'maxLength', 'pattern', 'format'];
const NUMBER_KEYWORDS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
];
export function isWorkflowJsonSchemaRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function isWorkflowJsonSchemaValue(
  value: unknown,
): value is boolean | Record<string, unknown> {
  return typeof value === 'boolean' || isWorkflowJsonSchemaRecord(value);
}
export function workflowJsonSchemaByteLength(value: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return null;
  }
}
function typeListOf(type: unknown): string[] | null {
  if (typeof type === 'string') {
    return [type];
  }
  if (Array.isArray(type) && type.every((entry): entry is string => typeof entry === 'string')) {
    return type;
  }
  return null;
}
function typeDeclares(typeList: string[] | null, expected: string): boolean {
  return typeList === null || typeList.includes(expected);
}
function addIssue(
  issues: WorkflowJsonSchemaIssue[],
  path: Array<string | number>,
  message: string,
): void {
  issues.push({ path, message });
}
function checkBounds(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
  minKey: string,
  maxKey: string,
): void {
  const min = schema[minKey];
  const max = schema[maxKey];
  if (typeof min === 'number' && typeof max === 'number' && min > max) {
    addIssue(issues, [...path, minKey], `${minKey} (${min}) is greater than ${maxKey} (${max})`);
  }
}
function checkEnum(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  if (schema.enum === undefined) {
    return;
  }
  if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
    addIssue(issues, [...path, 'enum'], 'enum must be a non-empty array');
    return;
  }
  const seen = new Set(schema.enum.map((entry) => JSON.stringify(entry)));
  if (seen.size !== schema.enum.length) {
    addIssue(issues, [...path, 'enum'], 'enum values must be unique');
  }
  if (
    schema.const !== undefined &&
    !schema.enum.some((entry) => JSON.stringify(entry) === JSON.stringify(schema.const))
  ) {
    addIssue(issues, [...path, 'const'], 'const value is not present in enum');
  }
}
function checkType(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  if (schema.type === undefined) {
    return;
  }
  const typeList = typeListOf(schema.type);
  if (typeList === null || typeList.length === 0) {
    addIssue(issues, [...path, 'type'], 'type must be a JSON Schema type or a non-empty array');
    return;
  }
  if (new Set(typeList).size !== typeList.length) {
    addIssue(issues, [...path, 'type'], 'type entries must be unique');
  }
  for (const entry of typeList) {
    if (!JSON_SCHEMA_TYPE_SET.has(entry)) {
      addIssue(issues, [...path, 'type'], `unknown JSON Schema type "${entry}"`);
    }
  }
}
function checkRequired(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  if (schema.required === undefined) {
    return;
  }
  if (
    !Array.isArray(schema.required) ||
    !schema.required.every(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0,
    )
  ) {
    addIssue(
      issues,
      [...path, 'required'],
      'required must be an array of non-empty property names',
    );
    return;
  }
  if (new Set(schema.required).size !== schema.required.length) {
    addIssue(issues, [...path, 'required'], 'required property names must be unique');
  }
  const properties = isWorkflowJsonSchemaRecord(schema.properties) ? schema.properties : {};
  if (schema.additionalProperties !== false) {
    return;
  }
  for (const key of schema.required) {
    if (!(key in properties)) {
      addIssue(
        issues,
        [...path, 'required'],
        `required property "${key}" is not declared in properties while additionalProperties is false`,
      );
    }
  }
}
interface TypeFamilyCheck {
  issues: WorkflowJsonSchemaIssue[];
  schema: Record<string, unknown>;
  path: Array<string | number>;
  keys: readonly string[];
  typeList: string[] | null;
  matches: (types: string[] | null, expected: string) => boolean;
  expected: string;
}
function checkTypeFamily(check: TypeFamilyCheck): void {
  for (const key of check.keys) {
    if (check.schema[key] !== undefined && !check.matches(check.typeList, check.expected)) {
      addIssue(
        check.issues,
        [...check.path, key],
        `${key} only applies to ${check.expected} schemas`,
      );
    }
  }
}
function checkKeywordTypeGuards(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  const typeList = typeListOf(schema.type);
  const base = { issues, schema, path, typeList, matches: typeDeclares };
  checkTypeFamily({ ...base, keys: OBJECT_KEYWORDS, expected: 'object' });
  checkTypeFamily({ ...base, keys: ARRAY_KEYWORDS, expected: 'array' });
  checkTypeFamily({ ...base, keys: STRING_KEYWORDS, expected: 'string' });
  const numberOrInteger = (types: string[] | null, _expected: string) =>
    typeDeclares(types, 'number') || typeDeclares(types, 'integer');
  checkTypeFamily({ ...base, keys: NUMBER_KEYWORDS, matches: numberOrInteger, expected: 'number' });
}
function checkPattern(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  if (typeof schema.pattern !== 'string') {
    if (schema.pattern !== undefined) {
      addIssue(issues, [...path, 'pattern'], 'pattern must be a string');
    }
    return;
  }
  try {
    new RegExp(schema.pattern);
  } catch {
    addIssue(issues, [...path, 'pattern'], 'pattern is not a valid regular expression');
  }
}
function checkObjectKeywords(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  if (schema.properties !== undefined) {
    if (!isWorkflowJsonSchemaRecord(schema.properties)) {
      addIssue(issues, [...path, 'properties'], 'properties must be an object of schemas');
    } else {
      for (const [key, child] of Object.entries(schema.properties)) {
        if (!isWorkflowJsonSchemaValue(child)) {
          addIssue(issues, [...path, 'properties', key], 'property value must be a JSON Schema');
        }
      }
    }
  }
  if (
    schema.additionalProperties !== undefined &&
    typeof schema.additionalProperties !== 'boolean' &&
    !isWorkflowJsonSchemaRecord(schema.additionalProperties)
  ) {
    addIssue(
      issues,
      [...path, 'additionalProperties'],
      'additionalProperties must be boolean or a schema',
    );
  }
  checkBounds(issues, schema, path, 'minProperties', 'maxProperties');
  checkRequired(issues, schema, path);
}
function checkArrayKeywords(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  checkBounds(issues, schema, path, 'minItems', 'maxItems');
  if (schema.uniqueItems !== undefined && typeof schema.uniqueItems !== 'boolean') {
    addIssue(issues, [...path, 'uniqueItems'], 'uniqueItems must be a boolean');
  }
  if (
    schema.prefixItems !== undefined &&
    (!Array.isArray(schema.prefixItems) ||
      !schema.prefixItems.every((entry) => isWorkflowJsonSchemaValue(entry)))
  ) {
    addIssue(issues, [...path, 'prefixItems'], 'prefixItems must be an array of schemas');
  }
  if (
    schema.items !== undefined &&
    typeof schema.items !== 'boolean' &&
    !isWorkflowJsonSchemaRecord(schema.items) &&
    !Array.isArray(schema.items)
  ) {
    addIssue(issues, [...path, 'items'], 'items must be a schema, boolean or schema array');
  }
}
function checkStringKeywords(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  checkBounds(issues, schema, path, 'minLength', 'maxLength');
  checkPattern(issues, schema, path);
  if (schema.format !== undefined && typeof schema.format !== 'string') {
    addIssue(issues, [...path, 'format'], 'format must be a string');
  }
}
function checkCompositeKeywords(
  issues: WorkflowJsonSchemaIssue[],
  schema: Record<string, unknown>,
  path: Array<string | number>,
): void {
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    const value = schema[key];
    if (value === undefined) {
      continue;
    }
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((entry) => isWorkflowJsonSchemaValue(entry))
    ) {
      addIssue(issues, [...path, key], `${key} must be a non-empty array of schemas`);
    }
  }
  if (schema.not !== undefined && !isWorkflowJsonSchemaValue(schema.not)) {
    addIssue(issues, [...path, 'not'], 'not must be a JSON Schema');
  }
  for (const key of ['$defs', 'definitions']) {
    const value = schema[key];
    if (value !== undefined && !isWorkflowJsonSchemaRecord(value)) {
      addIssue(issues, [...path, key], `${key} must be a map of schemas`);
    }
  }
}
export function checkWorkflowJsonSchemaKeywords(
  schema: Record<string, unknown>,
  path: Array<string | number>,
  issues: WorkflowJsonSchemaIssue[],
): void {
  checkEnum(issues, schema, path);
  checkType(issues, schema, path);
  checkKeywordTypeGuards(issues, schema, path);
  checkObjectKeywords(issues, schema, path);
  checkArrayKeywords(issues, schema, path);
  checkStringKeywords(issues, schema, path);
  checkCompositeKeywords(issues, schema, path);
}
