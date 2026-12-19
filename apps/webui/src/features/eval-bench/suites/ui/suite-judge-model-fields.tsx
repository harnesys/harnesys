import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { providersQuery } from '@/shared/api/providers';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { EditableScoring } from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';

export function SuiteJudgeModelFields({
  orgId,
  scoring,
  onChange,
}: {
  orgId: string;
  scoring: EditableScoring;
  onChange: (patch: Partial<EditableScoring>) => void;
}) {
  const providerId = useId();
  const modelId = useId();
  const providers = useQuery({ ...providersQuery(orgId), enabled: Boolean(orgId) });
  const providerList = providers.data ?? [];
  const enabledProviders = providerList.filter((provider) => provider.enabled);
  const selectedProvider = providerList.find((provider) => provider.id === scoring.judgeProviderId);
  const chatModels = (selectedProvider?.models ?? []).filter((model) => model.kind === 'chat');

  const providerItems = [
    { value: '__default__', label: 'Org default' },
    ...enabledProviders.map((provider) => ({ value: provider.id, label: provider.name })),
    ...(scoring.judgeProviderId &&
    !enabledProviders.some((provider) => provider.id === scoring.judgeProviderId)
      ? [
          {
            value: scoring.judgeProviderId,
            label: `${selectedProvider?.name ?? scoring.judgeProviderId} (saved value)`,
          },
        ]
      : []),
  ];
  const modelItems = [
    ...chatModels.map((model) => ({ value: model.id, label: model.name })),
    ...(scoring.judgeModelId && !chatModels.some((model) => model.id === scoring.judgeModelId)
      ? [
          {
            value: scoring.judgeModelId,
            label: `${selectedProvider?.models.find((model) => model.id === scoring.judgeModelId)?.name ?? scoring.judgeModelId} (saved value)`,
          },
        ]
      : []),
  ];
  const useProviderSelect = providers.isSuccess && providerItems.length > 0;
  const useModelSelect = providers.isSuccess && modelItems.length > 0;

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <span className="font-medium text-sm">Judge model</span>
      <span className="text-muted-foreground text-xs">
        Optional. Used only for Judge rubric checks. Leave both fields empty to use the org default
        model.
      </span>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5 text-sm">
          <label htmlFor={providerId}>
            <FieldLabel>Provider</FieldLabel>
          </label>
          {useProviderSelect ? (
            <Select
              items={providerItems}
              value={scoring.judgeProviderId || '__default__'}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  onChange({
                    judgeProviderId: value === '__default__' ? '' : value,
                    judgeModelId: '',
                  });
                }
              }}
            >
              <SelectTrigger id={providerId} className="w-full" aria-label="Judge provider">
                <SelectValue placeholder="Org default" />
              </SelectTrigger>
              <SelectContent align="start">
                {providerItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              id={providerId}
              value={scoring.judgeProviderId}
              onChange={(event) => onChange({ judgeProviderId: event.target.value })}
              placeholder="Org default"
            />
          )}
          {providers.isError ? (
            <span className="text-muted-foreground text-xs">
              Could not load providers; enter ids manually if needed.
            </span>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          <label htmlFor={modelId}>
            <FieldLabel>Model</FieldLabel>
          </label>
          {useModelSelect ? (
            <Select
              items={modelItems}
              value={scoring.judgeModelId || null}
              disabled={!scoring.judgeProviderId}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  onChange({ judgeModelId: value });
                }
              }}
            >
              <SelectTrigger id={modelId} className="w-full" aria-label="Judge model">
                <SelectValue
                  placeholder={scoring.judgeProviderId ? 'Select a model' : 'Uses org default'}
                />
              </SelectTrigger>
              <SelectContent align="start">
                {modelItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              id={modelId}
              value={scoring.judgeModelId}
              disabled={providers.isSuccess && !scoring.judgeProviderId}
              onChange={(event) => onChange({ judgeModelId: event.target.value })}
              placeholder={
                providers.isSuccess && !scoring.judgeProviderId ? 'Uses org default' : 'Org default'
              }
            />
          )}
          {scoring.judgeProviderId && !useModelSelect && providers.isSuccess ? (
            <span className="text-muted-foreground text-xs">
              No chat models found for this provider.
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
