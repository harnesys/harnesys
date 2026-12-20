import type { ReactNode } from 'react';
import type { JsonSchema, JsonSchemaFormErrors } from '../model/json-schema-types';

export interface JsonSchemaFieldProps {
  schema: JsonSchema;
  root: JsonSchema;
  value: unknown;
  onChange: (value: unknown) => void;
  path: readonly (string | number)[];
  errors?: JsonSchemaFormErrors;
  disabled?: boolean;
  readOnly?: boolean;
  idPrefix: string;
  testIdPrefix: string;
  label?: string;
  required?: boolean;
  hideLabel?: boolean;
  depth?: number;
}

export type JsonSchemaFieldRenderer = (props: JsonSchemaFieldProps) => ReactNode;
