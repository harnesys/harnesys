import type { HarnessDriverModelsResponse } from '@harnesys/contracts';
import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { ErrorNotice, ErrorNoticeAction } from '@/shared/ui/error-notice';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { HarnessModelCombobox } from './harness-model-combobox';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export interface HarnessModelFieldProps {
  form: AgentFieldsForm;
  data: HarnessDriverModelsResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  onChange: (value: string) => void;
}

function ModelNotice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-muted/60 px-2 py-1.5 text-muted-foreground text-xs leading-snug">
      {children}
    </p>
  );
}

function ManualModelInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      id="agent-engine-model"
      value={value}
      placeholder="provider/model (optional)"
      aria-label="Harness model id"
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function HarnessModelField({
  form,
  data,
  isLoading,
  isError,
  isFetching,
  errorMessage,
  onRetry,
  onChange,
}: HarnessModelFieldProps) {
  const value = useWatch({ control: form.control, name: 'engineModel' }) ?? '';
  const [manual, setManual] = useState(false);
  const supported = data?.supported === true;
  const models = supported ? (data?.models ?? []) : [];
  const catalogEmpty = supported && models.length === 0;
  const cannotUseCatalog = isError || (data !== undefined && !supported) || catalogEmpty;
  const showManual = manual || cannotUseCatalog;
  const showCatalogToggle = supported && models.length > 0 && !isError;

  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="agent-engine-model">Harness model</FieldLabel>
      {isLoading ? (
        <HarnessModelCombobox options={[]} value={value} disabled onChange={onChange} />
      ) : null}
      {isError ? (
        <ErrorNotice
          title="Could not load models"
          message={errorMessage ?? undefined}
          actions={
            <ErrorNoticeAction icon={RefreshCwIcon} disabled={isFetching} onClick={onRetry}>
              Retry
            </ErrorNoticeAction>
          }
        />
      ) : null}
      {data !== undefined && !supported ? (
        <ModelNotice>
          {data.reason ?? 'This driver does not expose a model catalog.'} You can still enter a
          model id manually.
        </ModelNotice>
      ) : null}
      {catalogEmpty ? (
        <ModelNotice>
          No models reported by this driver. Enter a model id manually or leave empty to use the CLI
          default.
        </ModelNotice>
      ) : null}
      {supported && models.length > 0 && !showManual ? (
        <HarnessModelCombobox options={models} value={value} onChange={onChange} />
      ) : null}
      {showManual && !isLoading ? <ManualModelInput value={value} onChange={onChange} /> : null}
      {showCatalogToggle ? (
        <button
          type="button"
          className="w-fit text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => setManual((current) => !current)}
        >
          {manual ? 'Choose from catalog' : 'Enter model manually'}
        </button>
      ) : null}
      <FieldDescription className="text-xs">
        Leave empty to use the CLI's own default model.
      </FieldDescription>
      {!isLoading && value.trim() === '' ? (
        <p className="flex items-start gap-1.5 rounded-md bg-status-warn/10 px-2 py-1.5 text-status-warn text-xs leading-snug">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>No model override — the CLI's own default model and credentials will be used.</span>
        </p>
      ) : null}
    </Field>
  );
}
