import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { enumOptionKey, enumOptionLabel } from '../model/json-schema-form-model';
import { jsonSchemaEnumValues, resolvedJsonSchemaObject } from '../model/json-schema-resolve';
import type { JsonSchema, JsonSchemaKind } from '../model/json-schema-types';
import { deepJsonEqual } from '../model/json-schema-validate';

export interface JsonSchemaPrimitiveControlProps {
  schema: JsonSchema;
  root: JsonSchema;
  kind: JsonSchemaKind;
  value: unknown;
  onChange: (value: unknown) => void;
  id: string;
  disabled?: boolean;
  testId?: string;
  hasError?: boolean;
}

interface ControlProps {
  schema: Record<string, unknown>;
  value: unknown;
  onChange: (value: unknown) => void;
  id: string;
  disabled: boolean;
  testId?: string;
  hasError: boolean;
}

function stringInputType(
  format: unknown,
): 'date' | 'datetime-local' | 'email' | 'password' | 'text' | 'time' | 'url' {
  switch (format) {
    case 'password':
      return 'password';
    case 'email':
      return 'email';
    case 'uri':
      return 'url';
    case 'date':
      return 'date';
    case 'time':
      return 'time';
    case 'datetime-local':
      return 'datetime-local';
    default:
      return 'text';
  }
}

function stringText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined || value === null) {
    return '';
  }
  return String(value);
}

function StringControl({ schema, value, onChange, id, disabled, testId, hasError }: ControlProps) {
  const format = schema.format;
  const multiline =
    format === 'textarea' ||
    format === 'multiline' ||
    (typeof schema.maxLength === 'number' && schema.maxLength > 200);
  const text = stringText(value);
  if (multiline) {
    return (
      <Textarea
        id={id}
        rows={4}
        value={text}
        disabled={disabled}
        aria-invalid={hasError ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      />
    );
  }
  return (
    <Input
      id={id}
      type={stringInputType(format)}
      autoComplete="off"
      value={text}
      disabled={disabled}
      aria-invalid={hasError ? true : undefined}
      onChange={(event) => onChange(event.target.value)}
      data-testid={testId}
    />
  );
}

function NumberControl({
  schema,
  kind,
  value,
  onChange,
  id,
  disabled,
  testId,
  hasError,
}: ControlProps & { kind: 'integer' | 'number' }) {
  const min = typeof schema.minimum === 'number' ? schema.minimum : undefined;
  const max = typeof schema.maximum === 'number' ? schema.maximum : undefined;
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  return (
    <Input
      id={id}
      type="number"
      inputMode={kind === 'integer' ? 'numeric' : 'decimal'}
      step={kind === 'integer' ? 1 : 'any'}
      min={min}
      max={max}
      autoComplete="off"
      value={text}
      disabled={disabled}
      aria-invalid={hasError ? true : undefined}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === '') {
          onChange(undefined);
          return;
        }
        const parsed = Number(raw);
        onChange(Number.isFinite(parsed) ? parsed : raw);
      }}
      data-testid={testId}
    />
  );
}

function BooleanControl({ value, onChange, id, disabled, testId, hasError }: ControlProps) {
  return (
    <div className="flex items-center pt-1">
      <Checkbox
        id={id}
        checked={value === true}
        disabled={disabled}
        aria-invalid={hasError ? true : undefined}
        onCheckedChange={(checked) => onChange(checked === true)}
        data-testid={testId}
      />
    </div>
  );
}

function EnumControl({
  schema,
  root,
  value,
  onChange,
  id,
  disabled,
  testId,
  hasError,
}: ControlProps & { root: JsonSchema }) {
  const options = jsonSchemaEnumValues(schema, root) ?? [];
  const selectedIndex =
    value === undefined ? -1 : options.findIndex((option) => deepJsonEqual(option, value));
  const selectedKey = selectedIndex >= 0 ? enumOptionKey(options[selectedIndex]) : null;
  return (
    <Select
      items={options.map((option) => ({
        value: enumOptionKey(option),
        label: enumOptionLabel(option),
      }))}
      value={selectedKey}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next !== 'string') {
          return;
        }
        const index = options.findIndex((option) => enumOptionKey(option) === next);
        if (index >= 0) {
          onChange(options[index]);
        }
      }}
    >
      <SelectTrigger
        id={id}
        className="w-full"
        aria-invalid={hasError ? true : undefined}
        data-testid={testId}
      >
        <SelectValue placeholder="Select..." />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={enumOptionKey(option)} value={enumOptionKey(option)}>
              {enumOptionLabel(option)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function JsonSchemaPrimitiveControl(props: JsonSchemaPrimitiveControlProps) {
  const resolved = resolvedJsonSchemaObject(props.schema, props.root) ?? {};
  const controlProps: ControlProps = {
    schema: resolved,
    value: props.value,
    onChange: props.onChange,
    id: props.id,
    disabled: props.disabled === true,
    testId: props.testId,
    hasError: props.hasError === true,
  };
  if (props.kind === 'enum') {
    return <EnumControl {...controlProps} root={props.root} />;
  }
  if (props.kind === 'boolean') {
    return <BooleanControl {...controlProps} />;
  }
  if (props.kind === 'number' || props.kind === 'integer') {
    return <NumberControl {...controlProps} kind={props.kind} />;
  }
  if (props.kind === 'string') {
    return <StringControl {...controlProps} />;
  }
  return (
    <Input
      id={props.id}
      type="text"
      value={props.value === undefined || props.value === null ? '' : String(props.value)}
      disabled={props.disabled === true}
      aria-invalid={props.hasError === true ? true : undefined}
      onChange={(event) => props.onChange(event.target.value)}
      data-testid={props.testId}
    />
  );
}
