import { type WorkflowJsonSchema, WorkflowJsonSchemaSchema } from '@harnesys/contracts';
import { useState } from 'react';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { FieldError } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import { InspectorField } from './workflow-inspector-fields';

function parseJsonValue(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const parsed = parseJsonText(text);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (parsed.value === undefined) {
    return { ok: false, error: 'Value is required' };
  }
  return { ok: true, value: parsed.value };
}

export function JsonInspectorField({
  id,
  label,
  value,
  onChange,
  rows = 4,
  description,
  validate,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  rows?: number;
  description?: string;
  validate?: (value: unknown) => string | null;
}) {
  const [text, setText] = useState(() => formatJsonText(value));
  const [error, setError] = useState<string | null>(null);
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <Textarea
        id={id}
        rows={rows}
        className="font-mono text-xs"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = parseJsonValue(next);
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          const validation = validate?.(parsed.value) ?? null;
          if (validation !== null) {
            setError(validation);
            return;
          }
          setError(null);
          onChange(parsed.value);
        }}
        data-testid={id}
      />
      {error === null ? null : <FieldError className="text-[10px]">{error}</FieldError>}
    </InspectorField>
  );
}

export function SchemaInspectorField({
  id,
  label,
  value,
  onChange,
  description,
}: {
  id: string;
  label: string;
  value: WorkflowJsonSchema | undefined;
  onChange: (value: WorkflowJsonSchema | undefined) => void;
  description?: string;
}) {
  return (
    <JsonInspectorField
      id={id}
      label={label}
      value={value}
      rows={5}
      description={description ?? 'JSON Schema draft 2020-12. Leave empty for an untyped value.'}
      validate={(parsed) => {
        const result = WorkflowJsonSchemaSchema.safeParse(parsed);
        if (result.success) {
          return null;
        }
        const issue = result.error.issues[0];
        return issue ? issue.message : 'Invalid JSON Schema';
      }}
      onChange={(parsed) => {
        if (typeof parsed === 'boolean' || (parsed !== null && typeof parsed === 'object')) {
          onChange(parsed as WorkflowJsonSchema);
        }
      }}
    />
  );
}
