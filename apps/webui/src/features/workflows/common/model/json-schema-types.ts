export type JsonSchema = boolean | Record<string, unknown>;

export type JsonSchemaPath = Array<string | number>;

export interface JsonSchemaIssue {
  path: JsonSchemaPath;
  message: string;
}

export type JsonSchemaKind =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'object'
  | 'array'
  | 'enum'
  | 'unknown';

export interface JsonSchemaObjectProperty {
  key: string;
  schema: JsonSchema;
  required: boolean;
}

export type JsonSchemaFormErrors = Readonly<Record<string, readonly string[]>>;

export function isJsonSchemaObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return isJsonSchemaObject(value);
}

export function toJsonSchema(value: unknown): JsonSchema {
  if (typeof value === 'boolean') {
    return value;
  }
  if (isJsonSchemaObject(value)) {
    return value;
  }
  return true;
}
