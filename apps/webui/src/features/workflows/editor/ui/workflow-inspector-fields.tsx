import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';

export interface InspectorFieldProps {
  label: string;
  htmlFor?: string;
  description?: ReactNode;
  children: ReactNode;
}

export function InspectorSection({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex h-5 items-center gap-2 px-0.5">
        <h3 className="truncate font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          {label}
        </h3>
        {hint === undefined ? null : (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/60 tabular-nums">
            {hint}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

export function InspectorField({ label, htmlFor, description, children }: InspectorFieldProps) {
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={htmlFor} className="text-[11px]">
        {label}
      </FieldLabel>
      {children}
      {description === undefined ? null : (
        <FieldDescription className="text-[10px]">{description}</FieldDescription>
      )}
    </Field>
  );
}

export interface TextInspectorFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  description?: ReactNode;
  mono?: boolean;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
}

export function TextInspectorField({
  id,
  label,
  value,
  onChange,
  placeholder,
  description,
  mono = false,
  multiline = false,
  rows = 3,
  disabled = false,
}: TextInspectorFieldProps) {
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      {multiline ? (
        <Textarea
          id={id}
          rows={rows}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          className={mono ? 'font-mono text-xs' : 'text-xs'}
          onChange={(event) => onChange(event.target.value)}
          data-testid={id}
        />
      ) : (
        <Input
          id={id}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          className={mono ? 'h-7 font-mono text-xs' : 'h-7 text-xs'}
          onChange={(event) => onChange(event.target.value)}
          data-testid={id}
        />
      )}
    </InspectorField>
  );
}

export interface NumberInspectorFieldProps {
  id: string;
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  description?: ReactNode;
  placeholder?: string;
}

export function NumberInspectorField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  description,
  placeholder,
}: NumberInspectorFieldProps) {
  const [text, setText] = useState(() => (value === undefined ? '' : String(value)));
  const inputRef = useRef<HTMLInputElement>(null);
  const lastValueRef = useRef(value);

  useEffect(() => {
    if (Object.is(value, lastValueRef.current)) {
      return;
    }
    lastValueRef.current = value;
    if (inputRef.current !== null && document.activeElement === inputRef.current && text === '') {
      return;
    }
    setText(value === undefined ? '' : String(value));
  }, [value, text]);

  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <Input
        ref={inputRef}
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={text}
        placeholder={placeholder}
        className="h-7 text-xs"
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          if (raw === '') {
            onChange(undefined);
            return;
          }
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        onBlur={() => {
          const settled = value === undefined ? '' : String(value);
          if (text !== settled) {
            setText(settled);
          }
        }}
        data-testid={id}
      />
    </InspectorField>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectInspectorFieldProps {
  id: string;
  label: string;
  value: string | undefined;
  items: readonly SelectOption[];
  onChange: (value: string) => void;
  description?: ReactNode;
  placeholder?: string;
}

export function SelectInspectorField({
  id,
  label,
  value,
  items,
  onChange,
  description,
  placeholder = 'Select…',
}: SelectInspectorFieldProps) {
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <Select
        items={[...items]}
        value={value ?? null}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="h-7 w-full text-xs" data-testid={id}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </InspectorField>
  );
}

export function SwitchInspectorField({
  label,
  checked,
  onCheckedChange,
  description,
  testId,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  description?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-2" data-testid={testId}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium text-[11px] leading-4">{label}</span>
        {description === undefined ? null : (
          <span className="text-[10px] text-muted-foreground leading-snug">{description}</span>
        )}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export interface ListTextInspectorFieldProps {
  id: string;
  label: string;
  value: readonly string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  description?: ReactNode;
  mono?: boolean;
}

export function ListTextInspectorField({
  id,
  label,
  value,
  onChange,
  placeholder,
  description,
  mono = false,
}: ListTextInspectorFieldProps) {
  const [text, setText] = useState(() => value.join(', '));
  const lastValueRef = useRef(JSON.stringify(value));
  const lastEmittedRef = useRef(lastValueRef.current);

  useEffect(() => {
    const key = JSON.stringify(value);
    if (key === lastValueRef.current) {
      return;
    }
    lastValueRef.current = key;
    if (key === lastEmittedRef.current) {
      return;
    }
    setText(value.join(', '));
  }, [value]);

  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <Input
        id={id}
        value={text}
        placeholder={placeholder}
        className={mono ? 'h-7 font-mono text-xs' : 'h-7 text-xs'}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = next
            .split(',')
            .map((entry) => entry.trim())
            .filter((entry) => entry.length > 0);
          lastEmittedRef.current = JSON.stringify(parsed);
          onChange(parsed);
        }}
        data-testid={id}
      />
    </InspectorField>
  );
}

export interface ExpressionInspectorFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  variables?: readonly string[];
  placeholder?: string;
  description?: ReactNode;
  multiline?: boolean;
  rows?: number;
}

export function ExpressionInspectorField({
  id,
  label,
  value,
  onChange,
  variables = [],
  placeholder,
  description,
  multiline = false,
  rows = 2,
}: ExpressionInspectorFieldProps) {
  return (
    <InspectorField
      label={label}
      htmlFor={id}
      description={description ?? 'Available variables are listed below.'}
    >
      {multiline ? (
        <Textarea
          id={id}
          rows={rows}
          value={value}
          placeholder={placeholder}
          className="font-mono text-xs"
          onChange={(event) => onChange(event.target.value)}
          data-testid={id}
        />
      ) : (
        <Input
          id={id}
          value={value}
          placeholder={placeholder}
          className="h-7 font-mono text-xs"
          onChange={(event) => onChange(event.target.value)}
          data-testid={id}
        />
      )}
      {variables.length === 0 ? null : (
        <div className="flex flex-wrap gap-1">
          {variables.slice(0, 12).map((variable) => (
            <Button
              key={variable}
              type="button"
              variant="outline"
              size="xs"
              className="h-5 px-1 font-mono text-[9px]"
              title={`Insert ${variable}`}
              onClick={() => onChange(value.length === 0 ? variable : `${value} ${variable}`)}
            >
              {variable}
            </Button>
          ))}
        </div>
      )}
    </InspectorField>
  );
}
