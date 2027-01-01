import { type WorkflowJsonSchema, WorkflowJsonSchemaSchema } from '@harnesys/contracts';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { CodePreviewField } from './workflow-code-field';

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
  return (
    <CodePreviewField
      id={id}
      label={label}
      value={formatJsonText(value)}
      language="json"
      path={`inmemory://workflow/${encodeURIComponent(id)}.json`}
      description={description}
      placeholder={allowEmpty ? 'Empty (untyped value)' : undefined}
      modalDescription={description ?? 'Edit the JSON value and apply to update the node.'}
      onApply={(draft) => {
        const parsed = parseJsonInspectorText(draft, { allowEmpty });
        if (!parsed.ok) {
          return parsed.error;
        }
        if (parsed.value === undefined) {
          onChange(undefined);
          return null;
        }
        const validation = validate?.(parsed.value) ?? null;
        if (validation !== null) {
          return validation;
        }
        onChange(parsed.value);
        return null;
      }}
    />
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
