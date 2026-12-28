import type { HarnessDriverInfo, HarnessDriverOptionField } from '@harnesys/contracts';
import { useEffect, useRef, useState } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { Checkbox } from '@/shared/ui/checkbox';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { executionRelevantHarnessOptions } from '../model/harness-engine';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

function formatOptionDefault(field: HarnessDriverOptionField): string | null {
  const value = field.defaultValue;
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value === 'boolean') {
    return value ? 'enabled' : 'disabled';
  }
  if (Array.isArray(value)) {
    return value.map(String).join(', ') || null;
  }
  if (field.type === 'select') {
    return field.choices?.find((choice) => choice.value === String(value))?.label ?? String(value);
  }
  return String(value);
}

function optionHint(field: HarnessDriverOptionField): string | null {
  const fallback = formatOptionDefault(field);
  const parts = [field.description, fallback ? `Default: ${fallback}` : null].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

function optionId(field: HarnessDriverOptionField): string {
  return `agent-engine-option-${field.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function HarnessOptionFields({
  form,
  driver,
}: {
  form: AgentFieldsForm;
  driver: HarnessDriverInfo;
}) {
  const options = useWatch({ control: form.control, name: 'engineOptions' }) ?? {};
  const fields = executionRelevantHarnessOptions(driver);
  if (fields.length === 0) {
    return null;
  }
  const setOption = (key: string, value: unknown) => {
    const current = form.getValues('engineOptions') ?? {};
    const next: Record<string, unknown> = { ...current };
    if (value === undefined) {
      delete next[key];
    } else {
      next[key] = value;
    }
    form.setValue('engineOptions', next, { shouldDirty: true });
  };
  return (
    <div className="flex flex-col gap-3" data-testid="agent-engine-options">
      {fields.map((field) => (
        <HarnessOptionField
          key={field.key}
          field={field}
          value={options[field.key]}
          onChange={(value) => setOption(field.key, value)}
        />
      ))}
    </div>
  );
}

function HarnessOptionField({
  field,
  value,
  onChange,
}: {
  field: HarnessDriverOptionField;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const id = optionId(field);
  const hint = optionHint(field);
  if (field.type === 'boolean') {
    return (
      <BooleanOptionField field={field} id={id} hint={hint} value={value} onChange={onChange} />
    );
  }
  if (field.type === 'select') {
    return (
      <SelectOptionField field={field} id={id} hint={hint} value={value} onChange={onChange} />
    );
  }
  if (field.type === 'string-list') {
    return (
      <StringListOptionField field={field} id={id} hint={hint} value={value} onChange={onChange} />
    );
  }
  return <TextOptionField field={field} id={id} hint={hint} value={value} onChange={onChange} />;
}

function BooleanOptionField({
  field,
  id,
  hint,
  value,
  onChange,
}: {
  field: HarnessDriverOptionField;
  id: string;
  hint: string | null;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const defaultValue = field.defaultValue === true;
  const checked = typeof value === 'boolean' ? value : defaultValue;
  return (
    <Field orientation="horizontal" className="items-start gap-2">
      <Checkbox
        id={id}
        checked={checked}
        className="mt-0.5"
        onCheckedChange={(next) => onChange(next === defaultValue ? undefined : next)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
        {hint ? <FieldDescription className="text-xs">{hint}</FieldDescription> : null}
      </div>
    </Field>
  );
}

function TextOptionField({
  field,
  id,
  hint,
  value,
  onChange,
}: {
  field: HarnessDriverOptionField;
  id: string;
  hint: string | null;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const text = typeof value === 'string' ? value : '';
  const fallback = typeof field.defaultValue === 'string' ? field.defaultValue : undefined;
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      <Input
        id={id}
        value={text}
        placeholder={field.placeholder ?? fallback}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
      />
      {hint ? <FieldDescription className="text-xs">{hint}</FieldDescription> : null}
    </Field>
  );
}

function SelectOptionField({
  field,
  id,
  hint,
  value,
  onChange,
}: {
  field: HarnessDriverOptionField;
  id: string;
  hint: string | null;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const choices = field.choices ?? [];
  const defaultValue = typeof field.defaultValue === 'string' ? field.defaultValue : undefined;
  const current = typeof value === 'string' ? value : '';
  const unmatched = current !== '' && !choices.some((choice) => choice.value === current);
  const defaultLabel = defaultValue
    ? (choices.find((choice) => choice.value === defaultValue)?.label ?? defaultValue)
    : undefined;
  const items = [
    { value: '', label: defaultLabel ? `Default (${defaultLabel})` : 'Default' },
    ...choices.map((choice) => ({ value: choice.value, label: choice.label })),
    ...(unmatched ? [{ value: current, label: `${current} (current)` }] : []),
  ];
  const selectedChoice = choices.find((choice) => choice.value === current);
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      <Select
        items={items}
        value={current}
        onValueChange={(next) => {
          if (next === null) {
            return;
          }
          if (next === '' || (defaultValue !== undefined && next === defaultValue)) {
            onChange(undefined);
            return;
          }
          onChange(next);
        }}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selectedChoice?.description ? (
        <p className="text-muted-foreground text-xs leading-snug">{selectedChoice.description}</p>
      ) : null}
      {hint ? <FieldDescription className="text-xs">{hint}</FieldDescription> : null}
    </Field>
  );
}

function stringListText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').join(', ');
  }
  return typeof value === 'string' ? value : '';
}

function parseStringList(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function StringListOptionField({
  field,
  id,
  hint,
  value,
  onChange,
}: {
  field: HarnessDriverOptionField;
  id: string;
  hint: string | null;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const [text, setText] = useState(() => stringListText(value));
  const lastExternalRef = useRef(stringListText(value));
  useEffect(() => {
    const external = stringListText(value);
    if (external !== lastExternalRef.current) {
      lastExternalRef.current = external;
      setText(external);
    }
  }, [value]);
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      <Input
        id={id}
        value={text}
        placeholder={field.placeholder ?? 'Comma-separated values'}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const list = parseStringList(next);
          lastExternalRef.current = list.join(', ');
          onChange(list.length > 0 ? list : undefined);
        }}
      />
      {hint ? <FieldDescription className="text-xs">{hint}</FieldDescription> : null}
    </Field>
  );
}
