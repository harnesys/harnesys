import { useQuery } from '@tanstack/react-query';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { harnessDriverModelsQuery, harnessDriversQuery } from '@/shared/api';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import type { AgentToolsDraft } from '../model/agent-tools-payload';
import type { PackAssignmentMap } from '../model/draft-overrides';
import { harnessEffortsFor, selectedHarnessModel } from '../model/harness-engine';
import { effortLabel } from './effort-label';
import { HarnessDriverField } from './harness-driver-field';
import { HarnessModelField } from './harness-model-field';
import { HarnessOptionFields } from './harness-option-fields';
import { HarnessToolPolicyFields } from './harness-tool-policy-fields';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

interface SelectChoice {
  value: string;
  label: string;
}

function HarnessSelectField({
  id,
  label,
  value,
  options,
  hint,
  testId,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: SelectChoice[];
  hint: string;
  testId?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription className="text-xs">{hint}</FieldDescription>
    </Field>
  );
}

function errorMessageOf(error: unknown): string | null {
  if (error instanceof Error) {
    return error.message;
  }
  return error ? String(error) : null;
}

export function AgentHarnessFields({
  form,
  orgId,
  agentId,
  capabilities,
  tools,
}: {
  form: AgentFieldsForm;
  orgId: string;
  agentId: string | null;
  capabilities: PackAssignmentMap;
  tools: AgentToolsDraft;
}) {
  const driversQuery = useQuery(harnessDriversQuery(orgId));
  const driverValue = useWatch({ control: form.control, name: 'engineDriver' }) ?? '';
  const modelValue = useWatch({ control: form.control, name: 'engineModel' }) ?? '';
  const effortValue = useWatch({ control: form.control, name: 'engineEffort' }) ?? '';
  const modeValue = useWatch({ control: form.control, name: 'engineMode' }) ?? '';
  const drivers = driversQuery.data?.drivers ?? [];
  const driverInfo = drivers.find((driver) => driver.id === driverValue) ?? null;
  const modelsQuery = useQuery({
    ...harnessDriverModelsQuery(orgId, driverValue),
    enabled: Boolean(orgId && driverValue && driversQuery.isSuccess),
  });
  const selectedModel = selectedHarnessModel(modelsQuery.data, modelValue);
  const efforts = harnessEffortsFor(driverInfo, selectedModel);
  const showEffort =
    Boolean(driverInfo?.supportsEffort) && (efforts.length > 0 || effortValue !== '');
  const modes = driverInfo?.modes ?? [];
  const showMode = modes.length > 0;

  const changeDriver = (next: string) => {
    if (next === driverValue) {
      return;
    }
    form.setValue('engineDriver', next, { shouldDirty: true });
    form.setValue('engineModel', '', { shouldDirty: true });
    form.setValue('engineEffort', '', { shouldDirty: true });
    form.setValue('engineMode', '', { shouldDirty: true });
    form.setValue('engineOptions', {}, { shouldDirty: true });
  };
  const changeModel = (next: string) => {
    form.setValue('engineModel', next, { shouldDirty: true });
    const nextModel = selectedHarnessModel(modelsQuery.data, next);
    const supportedEfforts = harnessEffortsFor(driverInfo, nextModel);
    if (effortValue !== '' && !supportedEfforts.includes(effortValue)) {
      form.setValue('engineEffort', '', { shouldDirty: true });
    }
  };

  const effortOptions: SelectChoice[] = [
    { value: '', label: 'Default' },
    ...efforts.map((effort) => ({ value: effort, label: effortLabel(effort) })),
    ...(effortValue !== '' && !efforts.includes(effortValue)
      ? [{ value: effortValue, label: `${effortValue} (current)` }]
      : []),
  ];
  const modeOptions: SelectChoice[] = [
    { value: '', label: 'Default' },
    ...modes.map((mode) => ({ value: mode.id, label: mode.label })),
    ...(modeValue !== '' && !modes.some((mode) => mode.id === modeValue)
      ? [{ value: modeValue, label: `${modeValue} (current)` }]
      : []),
  ];
  const selectedMode = modes.find((mode) => mode.id === modeValue);
  const modeHint =
    selectedMode?.description ?? "Leave on Default to use the driver's default mode.";

  return (
    <div className="flex flex-col gap-3" data-testid="agent-harness-fields">
      <p className="text-muted-foreground text-xs leading-snug">
        Runs the agent on an installed external CLI; Harnesys stores the native session and forwards
        permissions. Messages stream into the Harnesys thread, and the CLI's native session stays
        attached to that thread.
      </p>
      <HarnessDriverField
        drivers={drivers}
        value={driverValue}
        isLoading={driversQuery.isLoading}
        isError={driversQuery.isError}
        isFetching={driversQuery.isFetching}
        errorMessage={errorMessageOf(driversQuery.error)}
        onRetry={() => void driversQuery.refetch()}
        onChange={changeDriver}
      />
      {driversQuery.isSuccess && driverValue !== '' ? (
        <HarnessModelField
          key={driverValue}
          form={form}
          data={modelsQuery.data}
          isLoading={modelsQuery.isLoading}
          isError={modelsQuery.isError}
          isFetching={modelsQuery.isFetching}
          errorMessage={errorMessageOf(modelsQuery.error)}
          onRetry={() => void modelsQuery.refetch()}
          onChange={changeModel}
        />
      ) : null}
      {showEffort ? (
        <HarnessSelectField
          id="agent-engine-effort"
          label="Reasoning effort"
          value={effortValue}
          options={effortOptions}
          hint="Leave on Default to use the model or CLI default."
          testId="agent-engine-effort"
          onChange={(next) => form.setValue('engineEffort', next, { shouldDirty: true })}
        />
      ) : null}
      {showMode ? (
        <HarnessSelectField
          id="agent-engine-mode"
          label="Harness mode"
          value={modeValue}
          options={modeOptions}
          hint={modeHint}
          testId="agent-engine-mode"
          onChange={(next) => form.setValue('engineMode', next, { shouldDirty: true })}
        />
      ) : null}
      <HarnessToolPolicyFields
        form={form}
        orgId={orgId}
        agentId={agentId}
        capabilities={capabilities}
        tools={tools}
        driver={driverInfo}
      />
      {driverInfo ? <HarnessOptionFields form={form} driver={driverInfo} /> : null}
    </div>
  );
}
