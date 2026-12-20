import { cn } from '@/shared/lib/utils';
import type { JsonSchema, JsonSchemaFormErrors } from '../model/json-schema-types';
import { JsonSchemaField } from './json-schema-field';

export interface JsonSchemaFormProps {
  schema: JsonSchema;
  value: unknown;
  onChange: (value: unknown) => void;
  errors?: JsonSchemaFormErrors;
  disabled?: boolean;
  readOnly?: boolean;
  idPrefix?: string;
  testId?: string;
  className?: string;
}

export function JsonSchemaForm({
  schema,
  value,
  onChange,
  errors,
  disabled = false,
  readOnly = false,
  idPrefix = 'json-schema',
  testId = 'json-schema-form',
  className,
}: JsonSchemaFormProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)} data-testid={testId}>
      <JsonSchemaField
        schema={schema}
        root={schema}
        value={value}
        onChange={onChange}
        path={[]}
        errors={errors}
        disabled={disabled}
        readOnly={readOnly}
        idPrefix={idPrefix}
        testIdPrefix={testId}
        depth={0}
      />
    </div>
  );
}
