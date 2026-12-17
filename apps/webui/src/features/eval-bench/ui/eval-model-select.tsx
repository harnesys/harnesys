import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { evalRunnerModelsQuery } from '@/shared/api/eval-bench';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import {
  type ExternalRunnerKind,
  type ExternalTargetValues,
  runnerKind,
} from '../model/eval-model';
import {
  CodexModelCombobox,
  type ModelOption,
  SearchableModelCombobox,
} from './eval-model-combobox';

export function EvalExternalTargetFields({
  orgId,
  runnerId,
  values,
  disabled,
  onChange,
}: {
  orgId: string;
  runnerId: string;
  values: ExternalTargetValues;
  disabled?: boolean;
  onChange: (next: ExternalTargetValues) => void;
}) {
  const kind: ExternalRunnerKind = runnerKind(runnerId);
  const opencode = kind === 'opencode';
  const codex = kind === 'codex';
  const modelsQuery = useQuery({
    ...evalRunnerModelsQuery(orgId, runnerId, opencode || codex),
    enabled: (opencode || codex) && Boolean(orgId),
  });
  const effortId = useId();
  const variantId = useId();

  const models = modelsQuery.data?.models ?? [];
  const selectedModel = models.find((model) => model.id === values.model);
  const opencodeEfforts = selectedModel?.efforts ?? [];
  const codexEfforts = selectedModel?.efforts ?? [];
  const modelOptions: ModelOption[] = models.map((model) => ({
    id: model.id,
    label: model.label,
    provider: model.provider,
    providerLabel: (model as ModelOption).providerLabel,
  }));

  let modelField: ReactNode;
  if (opencode) {
    if (modelsQuery.isPending) {
      modelField = (
        <div className="flex h-8 items-center gap-2 text-muted-foreground text-xs">
          <Spinner className="size-3.5" /> Loading OpenCode models…
        </div>
      );
    } else if (modelsQuery.isError) {
      modelField = (
        <div className="flex flex-wrap items-center gap-2 text-destructive text-xs" role="alert">
          Could not load OpenCode models: {modelsQuery.error.message}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => void modelsQuery.refetch()}
          >
            <RefreshCwIcon />
            Retry
          </Button>
        </div>
      );
    } else if (modelsQuery.data && !modelsQuery.data.supported) {
      modelField = (
        <div className="flex flex-col gap-1">
          <p className="text-status-warn text-xs">
            OpenCode model catalog is unavailable:{' '}
            {modelsQuery.data.reason ?? 'not supported by the server host'}.
          </p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => void modelsQuery.refetch()}
          >
            <RefreshCwIcon />
            Retry catalog
          </Button>
        </div>
      );
    } else {
      modelField = (
        <div className="flex min-w-0 flex-col gap-1.5">
          <SearchableModelCombobox
            options={modelOptions}
            value={values.model}
            placeholder="Select a provider / model"
            ariaLabel="OpenCode model"
            testId="eval-external-model-select"
            disabled={disabled || models.length === 0}
            onChange={(model) => onChange({ ...values, model, variant: '' })}
          />
          {models.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              The OpenCode catalog returned no models. Check the OpenCode installation or pick a
              different runner.
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">
              {models.length} models from the OpenCode catalog.
            </p>
          )}
        </div>
      );
    }
  } else if (codex) {
    if (modelsQuery.isPending) {
      modelField = (
        <div className="flex h-8 items-center gap-2 text-muted-foreground text-xs">
          <Spinner className="size-3.5" /> Loading Codex models…
        </div>
      );
    } else if (modelsQuery.isError) {
      modelField = (
        <div className="flex flex-wrap items-center gap-2 text-destructive text-xs" role="alert">
          Could not load Codex models: {modelsQuery.error.message}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => void modelsQuery.refetch()}
          >
            <RefreshCwIcon />
            Retry
          </Button>
        </div>
      );
    } else if (modelsQuery.data && !modelsQuery.data.supported) {
      modelField = (
        <div className="flex flex-col gap-1">
          <p className="text-status-warn text-xs">
            Codex model catalog is unavailable:{' '}
            {modelsQuery.data.reason ?? 'not supported by the server host'}.
          </p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => void modelsQuery.refetch()}
          >
            <RefreshCwIcon />
            Retry catalog
          </Button>
        </div>
      );
    } else if (modelOptions.length === 0) {
      modelField = (
        <p className="text-muted-foreground text-xs">
          The Codex catalog returned no models. Check the Codex installation and sign-in.
        </p>
      );
    } else {
      modelField = (
        <CodexModelCombobox
          value={values.model}
          catalogModels={modelOptions}
          disabled={disabled}
          onChange={(model) => onChange({ ...values, model, effort: '' })}
        />
      );
    }
  } else {
    modelField = (
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-medium text-muted-foreground text-xs">Model</span>
        <Input
          value={values.model}
          onChange={(event) => onChange({ ...values, model: event.target.value })}
          placeholder="Runner model id"
          disabled={disabled}
          aria-label="Runner model"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-medium text-muted-foreground text-xs">Model</span>
        {modelField}
      </div>
      {codex && codexEfforts.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={effortId} className="font-medium text-muted-foreground text-xs">
            Effort
          </label>
          <Select
            items={[
              { value: '__default__', label: 'Default' },
              ...codexEfforts.map((effort) => ({ value: effort, label: effort })),
              ...(values.effort.length > 0 && !codexEfforts.includes(values.effort)
                ? [{ value: values.effort, label: `${values.effort} (current)` }]
                : []),
            ]}
            value={values.effort.length > 0 ? values.effort : '__default__'}
            disabled={disabled}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                onChange({ ...values, effort: next === '__default__' ? '' : next });
              }
            }}
          >
            <SelectTrigger id={effortId} className="w-full" aria-label="Codex effort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="__default__">Default</SelectItem>
              {codexEfforts.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effort}
                </SelectItem>
              ))}
              {values.effort.length > 0 && !codexEfforts.includes(values.effort) ? (
                <SelectItem value={values.effort}>{values.effort} (current)</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {opencode && opencodeEfforts.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={variantId} className="font-medium text-muted-foreground text-xs">
            Effort
          </label>
          <Select
            items={[
              { value: '__default__', label: 'Default' },
              ...opencodeEfforts.map((effort) => ({ value: effort, label: effort })),
              ...(values.variant.length > 0 && !opencodeEfforts.includes(values.variant)
                ? [{ value: values.variant, label: `${values.variant} (current)` }]
                : []),
            ]}
            value={values.variant.length > 0 ? values.variant : '__default__'}
            disabled={disabled}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                onChange({ ...values, variant: next === '__default__' ? '' : next });
              }
            }}
          >
            <SelectTrigger id={variantId} className="w-full" aria-label="OpenCode effort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="__default__">Default</SelectItem>
              {opencodeEfforts.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effort}
                </SelectItem>
              ))}
              {values.variant.length > 0 && !opencodeEfforts.includes(values.variant) ? (
                <SelectItem value={values.variant}>{values.variant} (current)</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </div>
  );
}
