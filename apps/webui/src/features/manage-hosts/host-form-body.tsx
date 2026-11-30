import type { GenerateHostKeyResult } from '@harnesys/contracts';
import { useState } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { Row, RowList } from '@/shared/ui/capability-rows';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { HostAuthFields } from './host-auth-fields';
import type { HostFormInput, HostFormOutput } from './host-form-fields';
import { HostImportMenu } from './host-import-menu';

interface HostFormBodyProps {
  orgId: string;
  form: UseFormReturn<HostFormInput, unknown, HostFormOutput>;
  generated: GenerateHostKeyResult | null;
  onGenerated: (result: GenerateHostKeyResult) => void;
}

export function HostFormBody({ orgId, form, generated, onGenerated }: HostFormBodyProps) {
  const [advanced, setAdvanced] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <HostImportMenu orgId={orgId} form={form} />

      <FieldGroup>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="host-field-name">Name</FieldLabel>
              <Input
                {...field}
                id="host-field-name"
                placeholder="Production VPS"
                autoFocus
                aria-invalid={fieldState.invalid || undefined}
                data-testid="host-field-name"
              />
              {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
            </Field>
          )}
        />

        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="host-field-description">Description</FieldLabel>
              <Textarea
                {...field}
                id="host-field-description"
                placeholder="What runs on this machine"
                rows={2}
                data-testid="host-field-description"
              />
              {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
            </Field>
          )}
        />

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Controller
            control={form.control}
            name="host"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="host-field-host">Host</FieldLabel>
                <Input
                  {...field}
                  id="host-field-host"
                  placeholder="203.0.113.10 or vps.example.com"
                  aria-invalid={fieldState.invalid || undefined}
                  data-testid="host-field-host"
                  onChange={(event) => {
                    field.onChange(event);
                    if (!form.getValues('name').trim()) {
                      form.setValue('name', event.target.value);
                    }
                  }}
                />
                {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name="port"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="host-field-port">Port</FieldLabel>
                <Input
                  {...field}
                  id="host-field-port"
                  inputMode="numeric"
                  aria-invalid={fieldState.invalid || undefined}
                  data-testid="host-field-port"
                />
                {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
              </Field>
            )}
          />
        </div>

        <Controller
          control={form.control}
          name="username"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="host-field-username">Username</FieldLabel>
              <Input
                {...field}
                id="host-field-username"
                placeholder="root"
                autoComplete="username"
                aria-invalid={fieldState.invalid || undefined}
                data-testid="host-field-username"
              />
              {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
            </Field>
          )}
        />
      </FieldGroup>

      <HostAuthFields orgId={orgId} form={form} generated={generated} onGenerated={onGenerated} />

      <RowList>
        <Row
          title="Advanced"
          mono={false}
          summary="Keep-alive and proxy jump"
          expanded={advanced}
          onToggle={() => setAdvanced((current) => !current)}
          testId="host-advanced"
        >
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="keepAliveSec"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="host-field-keep-alive">Keep-alive seconds</FieldLabel>
                    <Input
                      {...field}
                      id="host-field-keep-alive"
                      inputMode="numeric"
                      aria-invalid={fieldState.invalid || undefined}
                      data-testid="host-field-keep-alive"
                    />
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="proxyJump"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="host-field-proxy-jump">Proxy jump</FieldLabel>
                    <Input
                      {...field}
                      id="host-field-proxy-jump"
                      placeholder="bastion.example.com"
                      aria-invalid={fieldState.invalid || undefined}
                      data-testid="host-field-proxy-jump"
                    />
                    <FieldDescription>user@host:port entries separated by commas.</FieldDescription>
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
            </div>
          </div>
        </Row>
      </RowList>
    </div>
  );
}
