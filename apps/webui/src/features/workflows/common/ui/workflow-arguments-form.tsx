import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Spinner } from '@/shared/ui/spinner';
import {
  errorsFromJsonSchemaIssues,
  hasJsonSchemaErrors,
  initialWorkflowInputs,
} from '../model/json-schema-form-model';
import { jsonSchemaKind } from '../model/json-schema-resolve';
import type { JsonSchema, JsonSchemaFormErrors } from '../model/json-schema-types';
import { isPlainJsonObject } from '../model/json-schema-types';
import { validateWorkflowInputs } from '../model/json-schema-validate';
import { JsonSchemaForm } from './json-schema-form';

export interface WorkflowArgumentsFormProps {
  schema: JsonSchema;
  initialValues?: Readonly<Record<string, unknown>>;
  disabled?: boolean;
  submitting?: boolean;
  submitError?: string | null;
  submitLabel?: string;
  submitTestId?: string;
  testId?: string;
  formId?: string;
  idPrefix?: string;
  showSubmit?: boolean;
  onSubmit: (inputs: Record<string, unknown>) => void | Promise<void>;
  onValuesChange?: (inputs: Record<string, unknown>) => void;
}

export function WorkflowArgumentsForm({
  schema,
  initialValues,
  disabled = false,
  submitting = false,
  submitError,
  submitLabel = 'Run',
  submitTestId,
  testId = 'workflow-arguments-form',
  formId,
  idPrefix,
  showSubmit = true,
  onSubmit,
  onValuesChange,
}: WorkflowArgumentsFormProps) {
  const [value, setValue] = useState<unknown>(() => initialWorkflowInputs(schema, initialValues));
  const [errors, setErrors] = useState<JsonSchemaFormErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootKind = jsonSchemaKind(schema);
  const rootIsObjectSchema = rootKind === 'object' || rootKind === 'unknown';
  const isBusy = busy || submitting;
  const validate = (next: unknown) =>
    errorsFromJsonSchemaIssues(validateWorkflowInputs(schema, next));
  const handleChange = (next: unknown) => {
    setValue(next);
    if (isPlainJsonObject(next)) {
      onValuesChange?.(next);
    }
    if (attempted) {
      setErrors(validate(next));
    }
  };
  const handleSubmit = async () => {
    const nextErrors = validate(value);
    setAttempted(true);
    setErrors(nextErrors);
    if (hasJsonSchemaErrors(nextErrors) || !isPlainJsonObject(value)) {
      return;
    }
    setBusy(true);
    try {
      await onSubmit(value);
    } finally {
      setBusy(false);
    }
  };
  if (!rootIsObjectSchema) {
    return (
      <ErrorNotice
        title="Invalid input schema"
        message="The workflow input schema must describe an object at the top level."
        testId={`${testId}-invalid-schema`}
      />
    );
  }
  return (
    <form
      id={formId}
      className="flex min-w-0 flex-col gap-3"
      data-testid={testId}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <JsonSchemaForm
        schema={schema}
        value={value}
        onChange={handleChange}
        errors={errors}
        disabled={disabled || isBusy}
        readOnly={disabled}
        idPrefix={idPrefix ?? `${testId}-field`}
        testId={`${testId}-schema`}
      />
      {submitError === undefined || submitError === null || submitError.length === 0 ? null : (
        <ErrorNotice title="Could not start" message={submitError} testId={`${testId}-error`} />
      )}
      {showSubmit ? (
        <div className="flex items-center justify-end gap-2">
          <Button
            type="submit"
            disabled={disabled || isBusy}
            data-testid={submitTestId ?? `${testId}-submit`}
          >
            {isBusy ? <Spinner className="size-3.5" /> : null}
            {submitLabel}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
