import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { effortLabel, modelEfforts, modelGroups } from '@/features/manage-agent';
import { providersQuery } from '@/shared/api';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { VariantPatchDraft } from '../model/lab-patch';
import { EvalLabGenerationFields, ModelCatalogNotice, ModelLabel } from './eval-lab-model-parts';

const CURRENT_VALUE = '__current_model__';
const DEFAULT_EFFORT = '__default_effort__';

interface ModelChoice {
  value: string;
  provider: string;
  modelName: string;
  modelId: string;
  usable: boolean;
  reason: string;
}

function choiceKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`;
}

function splitChoiceKey(value: string): { provider: string; model: string } {
  const index = value.indexOf('\u0000');
  if (index < 0) {
    return { provider: '', model: '' };
  }
  return { provider: value.slice(0, index), model: value.slice(index + 1) };
}

function modelChoices(providers: Parameters<typeof modelGroups>[0]): ModelChoice[] {
  const groups = modelGroups(providers, ['chat']);
  const choices: ModelChoice[] = [];
  for (const group of groups) {
    for (const model of group.models) {
      choices.push({
        value: choiceKey(group.provider, model.name),
        provider: group.provider,
        modelName: model.name,
        modelId: model.value,
        usable: model.usable,
        reason: model.reason,
      });
    }
  }
  return choices;
}

export function EvalLabModelSection({
  orgId,
  draft,
  baseModelText,
  disabled,
  onChange,
}: {
  orgId: string;
  draft: VariantPatchDraft;
  baseModelText?: string;
  disabled?: boolean;
  onChange: (field: keyof VariantPatchDraft, value: string) => void;
}) {
  const providersRequest = useQuery(providersQuery(orgId));
  const providers = providersRequest.data ?? [];
  const groups = modelGroups(providers, ['chat']);
  const choices = modelChoices(providers);
  const currentKey =
    draft.modelProvider.length > 0 && draft.modelModel.length > 0
      ? choiceKey(draft.modelProvider, draft.modelModel)
      : null;
  const selectedChoice = currentKey
    ? choices.find((choice) => choice.value === currentKey)
    : undefined;
  const currentMissing = Boolean(currentKey && !selectedChoice);
  const selectValue = selectedChoice?.value ?? (currentMissing ? CURRENT_VALUE : null);
  const items = [
    ...choices.map((choice) => ({
      value: choice.value,
      label: choice.usable ? choice.modelName : `${choice.modelName} — ${choice.reason}`,
    })),
    ...(currentMissing
      ? [{ value: CURRENT_VALUE, label: `${draft.modelProvider} / ${draft.modelModel}` }]
      : []),
  ];
  let effortLevels: string[] = selectedChoice
    ? modelEfforts(selectedChoice.modelId, providers)
    : [];
  if (draft.modelEffort && !effortLevels.includes(draft.modelEffort)) {
    effortLevels = [draft.modelEffort, ...effortLevels];
  }
  const effortItems = [
    { value: DEFAULT_EFFORT, label: 'Provider default' },
    ...effortLevels.map((item) => ({ value: item, label: effortLabel(item) })),
  ];
  const modelSelectId = useId();
  const effortSelectId = useId();
  const effortInputId = useId();

  const selectModel = (next: string) => {
    if (next === CURRENT_VALUE) {
      return;
    }
    const { provider, model } = splitChoiceKey(next);
    if (provider.length === 0 || model.length === 0) {
      return;
    }
    const choice = choices.find((item) => item.value === next);
    onChange('modelProvider', provider);
    onChange('modelModel', model);
    const levels: string[] = choice ? modelEfforts(choice.modelId, providers) : [];
    if (draft.modelEffort.length > 0 && !levels.includes(draft.modelEffort)) {
      onChange('modelEffort', '');
    }
  };

  let modelTrigger: ReactNode = <SelectValue placeholder="Select model" />;
  if (selectedChoice || currentMissing) {
    modelTrigger = (
      <span className="min-w-0 flex-1 whitespace-normal break-words text-left font-mono text-xs leading-snug">
        {draft.modelProvider} / {draft.modelModel}
      </span>
    );
  }

  return (
    <section
      className="flex flex-col gap-4 rounded-lg border border-border/60 bg-muted/10 p-3"
      data-testid="lab-model-section"
    >
      <div className="flex flex-col gap-1">
        <span className="font-medium text-sm">Model &amp; generation</span>
        <span className="break-words text-muted-foreground text-xs">
          Base model: <span className="text-foreground/80">{baseModelText ?? 'Not set'}</span>
        </span>
      </div>
      <ModelCatalogNotice
        pending={providersRequest.isPending}
        errorMessage={providersRequest.isError ? providersRequest.error.message : null}
        empty={providersRequest.isSuccess && choices.length === 0}
        onRetry={() => void providersRequest.refetch()}
      />
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <label htmlFor={modelSelectId}>
          <ModelLabel>Model</ModelLabel>
        </label>
        <Select
          items={items}
          value={selectValue}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              selectModel(next);
            }
          }}
          disabled={disabled || providersRequest.isPending || choices.length === 0 || !selectValue}
        >
          <SelectTrigger
            id={modelSelectId}
            className="h-auto min-h-7 w-full justify-between gap-2 py-1"
            data-testid="lab-variant-model-select"
          >
            {modelTrigger}
          </SelectTrigger>
          <SelectContent align="start">
            {currentMissing ? (
              <>
                <SelectItem value={CURRENT_VALUE}>
                  {draft.modelProvider} / {draft.modelModel} (not in catalog)
                </SelectItem>
                <SelectSeparator />
              </>
            ) : null}
            {groups.map((group) => (
              <SelectGroup key={group.provider}>
                <SelectLabel>{group.provider}</SelectLabel>
                {group.models.map((model) => (
                  <SelectItem
                    key={`${group.provider}-${model.value}`}
                    value={choiceKey(group.provider, model.name)}
                    disabled={!model.usable}
                    className="font-mono"
                  >
                    {model.usable ? model.name : `${model.name} — ${model.reason}`}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <span className="text-[11px] text-muted-foreground">
          {currentMissing
            ? 'The base model is not in the current catalog. Pick a catalog model to override it.'
            : 'Changes apply only to this participant.'}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        {effortLevels.length > 0 ? (
          <>
            <label htmlFor={effortSelectId}>
              <ModelLabel>Effort</ModelLabel>
            </label>
            <Select
              items={effortItems}
              value={draft.modelEffort.length > 0 ? draft.modelEffort : DEFAULT_EFFORT}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  onChange('modelEffort', next === DEFAULT_EFFORT ? '' : next);
                }
              }}
              disabled={disabled}
            >
              <SelectTrigger
                id={effortSelectId}
                className="w-full"
                data-testid="lab-variant-effort-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                {effortItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-[11px] text-muted-foreground">
              Leave on provider default to inherit.
            </span>
          </>
        ) : (
          <>
            <label htmlFor={effortInputId}>
              <ModelLabel>Effort</ModelLabel>
            </label>
            <Input
              id={effortInputId}
              value={draft.modelEffort}
              onChange={(event) => onChange('modelEffort', event.target.value)}
              placeholder="Provider default (e.g. low, medium, high)"
              disabled={disabled}
              className="w-full"
              data-testid="lab-variant-effort-input"
            />
            <span className="text-[11px] text-muted-foreground">
              Effort levels are unavailable for this model in the catalog; enter a value only if the
              provider supports it.
            </span>
          </>
        )}
      </div>
      <EvalLabGenerationFields draft={draft} disabled={disabled} onChange={onChange} />
    </section>
  );
}
