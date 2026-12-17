import type { EvalJsonSchema, EvalJsonValue } from '@harnesys/contracts';

export interface EvalJsonSchemaError {
  path: string;
  message: string;
}

type EvalJsonType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

function isObjectValue(value: EvalJsonValue): value is { [key: string]: EvalJsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typeMatches(value: EvalJsonValue, type: EvalJsonType): boolean {
  switch (type) {
    case 'object':
      return isObjectValue(value);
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
  }
}

function validateRequiredProperties(
  value: { [key: string]: EvalJsonValue },
  schema: EvalJsonSchema,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  for (const key of schema.required ?? []) {
    if (!Object.hasOwn(value, key)) {
      errors.push({ path: `${path}.${key}`, message: 'required_missing' });
    }
  }
}

function validateKnownProperties(
  value: { [key: string]: EvalJsonValue },
  properties: Record<string, EvalJsonSchema>,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  for (const [key, propertySchema] of Object.entries(properties)) {
    if (Object.hasOwn(value, key)) {
      const entry = value[key];
      if (entry !== undefined) {
        validateInner(entry, propertySchema, `${path}.${key}`, errors);
      }
    }
  }
}

function validateUnknownProperties(
  value: { [key: string]: EvalJsonValue },
  properties: Record<string, EvalJsonSchema>,
  schema: EvalJsonSchema,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  for (const [key, entry] of Object.entries(value)) {
    if (Object.hasOwn(properties, key)) {
      continue;
    }
    if (schema.additionalProperties === false) {
      errors.push({ path: `${path}.${key}`, message: 'additional_property' });
    } else if (
      typeof schema.additionalProperties === 'object' &&
      schema.additionalProperties !== null
    ) {
      validateInner(entry, schema.additionalProperties, `${path}.${key}`, errors);
    }
  }
}

function validateObjectSchema(
  value: { [key: string]: EvalJsonValue },
  schema: EvalJsonSchema,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  const properties = schema.properties ?? {};
  validateRequiredProperties(value, schema, path, errors);
  validateKnownProperties(value, properties, path, errors);
  validateUnknownProperties(value, properties, schema, path, errors);
}

function validateArraySchema(
  value: EvalJsonValue[],
  schema: EvalJsonSchema,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  if (schema.items === undefined) {
    return;
  }
  value.forEach((item, index) => {
    validateInner(item, schema.items as EvalJsonSchema, `${path}[${index}]`, errors);
  });
}

function validateInner(
  value: EvalJsonValue,
  schema: EvalJsonSchema,
  path: string,
  errors: EvalJsonSchemaError[],
): void {
  if (errors.length >= 20) {
    return;
  }
  if (schema.enum !== undefined && !schema.enum.some((item) => item === value)) {
    errors.push({ path, message: 'enum_mismatch' });
    return;
  }
  if (schema.type !== undefined && !typeMatches(value, schema.type)) {
    errors.push({ path, message: `expected_${schema.type}` });
    return;
  }
  if (isObjectValue(value)) {
    validateObjectSchema(value, schema, path, errors);
  }
  if (Array.isArray(value)) {
    validateArraySchema(value, schema, path, errors);
  }
}

export function validateEvalJsonSchema(
  value: EvalJsonValue,
  schema: EvalJsonSchema,
): EvalJsonSchemaError[] {
  const errors: EvalJsonSchemaError[] = [];
  validateInner(value, schema, '$', errors);
  return errors.slice(0, 5);
}
