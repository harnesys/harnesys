import { type WorkflowJsonSchema, WorkflowJsonSchemaSchema } from '@harnesys/contracts';
import { useEffect, useRef, useState } from 'react';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { FieldError } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import { InspectorField } from './workflow-inspector-fields';

export function parseJsonInspectorText(
  text: string,
  options: { allowEmpty?: boolean } = {},
): { ok: true; value: unknown } | { ok: false; error: string } {
  const parsed = parseJsonText(text);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (parsed.value === undefined && options.allowEmpty !== true) {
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
  allowEmpty = false,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  rows?: number;
  description?: string;
  validate?: (value: unknown) => string | null;
  allowEmpty?: boolean;
}) {
  const [text, setText] = useState(() => formatJsonText(value));
  const [error, setError] = useState<string | null>(null);
  const lastValueRef = useRef(formatJsonText(value));
  const lastEmittedRef = useRef(formatJsonText(value));

  useEffect(() => {
    const formatted = formatJsonText(value);
    if (formatted === lastValueRef.current) {
      return;
    }
    lastValueRef.current = formatted;
    if (formatted === lastEmittedRef.current) {
      return;
    }
    setText(formatted);
    setError(null);
  }, [value]);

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
          const parsed = parseJsonInspectorText(next, { allowEmpty });
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          if (parsed.value === undefined) {
            setError(null);
            lastEmittedRef.current = formatJsonText(undefined);
            onChange(undefined);
            return;
          }
          const validation = validate?.(parsed.value) ?? null;
          if (validation !== null) {
            setError(validation);
            return;
          }
          setError(null);
          lastEmittedRef.current = formatJsonText(parsed.value);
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
      value={value === true ? undefined : value}
      rows={5}
      allowEmpty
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
        if (parsed === undefined) {
          onChange(undefined);
          return;
        }
        if (typeof parsed === 'boolean' || (parsed !== null && typeof parsed === 'object')) {
          onChange(parsed as WorkflowJsonSchema);
        }
      }}
    />
  );
}
