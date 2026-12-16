import type { FieldSpec } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import { RequiredMark } from '@/shared/descriptor-forms';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsField } from '@/shared/ui/settings-kit';

function kebabCase(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function ConfigInput({
  id,
  type,
  step,
  placeholder,
  value,
  disabled,
  onChange,
}: {
  id: string;
  type: 'text' | 'url' | 'number';
  step?: string;
  placeholder?: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      id={id}
      type={type}
      step={step}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      data-testid={id}
    />
  );
}

function ChannelField({
  channelKind,
  field,
  value,
  error,
  disabled,
  onChange,
}: {
  channelKind: string;
  field: FieldSpec;
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = `channel-config-${kebabCase(channelKind)}-${kebabCase(field.key)}`;
  let control: ReactNode;
  switch (field.type) {
    case 'boolean':
      control = (
        <div className="flex pt-1">
          <Checkbox
            id={id}
            checked={value === 'true'}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked === true ? 'true' : 'false')}
            data-testid={id}
          />
        </div>
      );
      break;
    case 'select': {
      const options = field.options ?? [];
      control =
        options.length === 0 ? (
          <span className="text-muted-foreground text-xs">No options configured.</span>
        ) : (
          <Select
            items={options.map((option) => ({ value: option.value, label: option.label }))}
            value={value === '' ? null : value}
            disabled={disabled}
            onValueChange={(next) => {
              if (next !== null) {
                onChange(next);
              }
            }}
          >
            <SelectTrigger id={id} size="sm" className="w-full" data-testid={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start" className="w-full">
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      break;
    }
    case 'url':
      control = (
        <ConfigInput
          id={id}
          type="url"
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={onChange}
        />
      );
      break;
    case 'number':
      control = (
        <ConfigInput
          id={id}
          type="number"
          step="any"
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={onChange}
        />
      );
      break;
    case 'text':
      control = (
        <ConfigInput
          id={id}
          type="text"
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={onChange}
        />
      );
      break;
    default:
      return null;
  }
  return (
    <SettingsField
      label={
        <>
          {field.label}
          {field.required ? <RequiredMark /> : null}
        </>
      }
      description={field.help}
      error={error}
      htmlFor={id}
      testId={`${id}-field`}
    >
      {control}
    </SettingsField>
  );
}

export function ChannelConfigFields({
  channelKind,
  fields,
  values,
  errors,
  disabled,
  onChange,
}: {
  channelKind: string;
  fields: readonly FieldSpec[];
  values: Record<string, string>;
  errors: Record<string, string>;
  disabled: boolean;
  onChange: (key: string, value: string) => void;
}) {
  if (fields.length === 0) {
    return null;
  }
  return (
    <>
      {fields.map((field) => (
        <ChannelField
          key={field.key}
          channelKind={channelKind}
          field={field}
          value={values[field.key] ?? ''}
          error={errors[field.key]}
          disabled={disabled}
          onChange={(next) => onChange(field.key, next)}
        />
      ))}
    </>
  );
}
