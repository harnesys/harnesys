import type { LlmNode } from '@harnesys/contracts';
import type { AgentGenerationSettings } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import {
  AgentEffortField,
  type AgentFieldsInput,
  type AgentFieldsOutput,
  AgentGenerationFields,
  emptyAgentFields,
  ModelSelect,
  modelEfforts,
  modelSummary,
  refOfModelId,
  sanitizeForModel,
} from '@/features/manage-agent';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgSettingsQuery } from '@/shared/api/org-skills';
import { providersQuery } from '@/shared/api/providers';
import { findProviderModel, matchingWorkflowModelId } from './workflow-agent-model-fields';
import { InspectorField } from './workflow-inspector-fields';

function numberString(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

function numberOrNull(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function seedValues(node: LlmNode, modelId: string | null): AgentFieldsInput {
  const generation = node.generation;
  return {
    ...emptyAgentFields(),
    modelId,
    effort: node.effort ?? null,
    temperature: numberString(generation?.temperature),
    topP: numberString(generation?.topP),
    frequencyPenalty: numberString(generation?.frequencyPenalty),
    presencePenalty: numberString(generation?.presencePenalty),
    seed: numberString(generation?.seed),
    maxTokens: numberString(generation?.maxTokens),
    contextWindowTokens: numberString(generation?.contextWindowTokens),
  };
}

function generationOf(values: AgentFieldsInput): AgentGenerationSettings | null {
  const generation: AgentGenerationSettings = {
    temperature: numberOrNull(values.temperature),
    topP: numberOrNull(values.topP),
    frequencyPenalty: numberOrNull(values.frequencyPenalty),
    presencePenalty: numberOrNull(values.presencePenalty),
    seed: numberOrNull(values.seed),
    maxTokens: numberOrNull(values.maxTokens),
    contextWindowTokens: numberOrNull(values.contextWindowTokens),
  };
  const wrote = Object.values(generation).some((value) => value !== undefined);
  return wrote ? generation : null;
}

function applyTuning(
  node: LlmNode,
  sanitized: {
    effort: string | null;
    generation: AgentGenerationSettings | null;
  },
): LlmNode {
  const updated: LlmNode = { ...node };
  if (sanitized.effort === null) {
    delete updated.effort;
  } else {
    updated.effort = sanitized.effort;
  }
  if (sanitized.generation === null) {
    delete updated.generation;
  } else {
    updated.generation = sanitized.generation;
  }
  return updated;
}

export function LlmModelFields({
  node,
  orgId,
  onChange,
}: {
  node: LlmNode;
  orgId?: string;
  onChange: (node: LlmNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const providers =
    useQuery({
      ...providersQuery(activeOrgId),
      enabled: Boolean(activeOrgId),
    }).data ?? [];
  const settings = useQuery({
    ...orgSettingsQuery(activeOrgId),
    enabled: Boolean(activeOrgId),
  }).data;
  const defaultModelId = settings?.defaultModelId?.trim() || null;
  const matchedModelId = matchingWorkflowModelId(node.model, providers);
  const effectiveModelId = node.model === undefined ? defaultModelId : (matchedModelId ?? null);
  const effectiveModel = findProviderModel(effectiveModelId, providers);
  const levels = modelEfforts(effectiveModelId, providers);
  const form = useForm<AgentFieldsInput, unknown, AgentFieldsOutput>({
    defaultValues: seedValues(node, effectiveModelId),
  });

  useEffect(() => {
    if (providers.length === 0 || form.formState.isDirty) {
      return;
    }
    form.reset(seedValues(node, effectiveModelId));
  }, [effectiveModelId, form, node, providers]);

  const commitTuning = () => {
    const values = form.getValues();
    const sanitized = sanitizeForModel(
      values.modelId,
      values.effort ?? null,
      generationOf(values),
      providers,
    );
    onChange(applyTuning(node, sanitized));
  };

  const updateModel = (next: string | null) => {
    if (next === null) {
      const { model: _model, ...rest } = node;
      const sanitized = sanitizeForModel(
        defaultModelId,
        node.effort ?? null,
        node.generation ?? null,
        providers,
      );
      const updated = applyTuning(rest as LlmNode, sanitized);
      form.reset(seedValues(updated, defaultModelId));
      onChange(updated);
      return;
    }
    const mapped = refOfModelId(next, providers);
    if (!mapped) {
      return;
    }
    const values = form.getValues();
    const sanitized = sanitizeForModel(
      next,
      values.effort ?? null,
      generationOf(values),
      providers,
    );
    const withModel: LlmNode = {
      ...node,
      model: `${mapped.provider}/${mapped.model}`,
    };
    const updated = applyTuning(withModel, sanitized);
    form.reset(seedValues(updated, next));
    onChange(updated);
  };

  const clearEffort = () => {
    const { effort: _effort, ...rest } = node;
    form.setValue('effort', null);
    onChange(rest as LlmNode);
  };

  const selectValue = node.model === undefined ? null : (matchedModelId ?? node.model);
  const unmatchedLabel =
    node.model !== undefined && matchedModelId === null
      ? `${node.model} — not attached`
      : undefined;
  let sourceLabel: string;
  if (node.model === undefined) {
    if (effectiveModel === undefined) {
      sourceLabel =
        defaultModelId === null
          ? 'No project default model'
          : `Inherits project default (${defaultModelId})`;
    } else {
      sourceLabel = 'Inherits project default model';
    }
  } else {
    sourceLabel = matchedModelId === null ? 'Not in the model catalog' : 'Pinned for this step';
  }
  const modelInfo = effectiveModel === undefined ? undefined : modelSummary(effectiveModel);
  const summaryParts = [sourceLabel, modelInfo].filter(
    (part): part is string => part !== undefined && part.length > 0,
  );
  const noDefaultWarning =
    node.model === undefined && settings !== undefined && defaultModelId === null;

  let effortControl: ReactNode = null;
  if (levels.length > 0) {
    effortControl = (
      <AgentEffortField
        control={form.control}
        idPrefix="wf-node-llm"
        onCommit={commitTuning}
        orgId={activeOrgId}
      />
    );
  } else if (node.effort !== undefined) {
    effortControl = (
      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
        <span className="text-muted-foreground">Effort</span>
        <span className="flex items-center gap-2">
          <span className="font-mono text-foreground/80">{node.effort}</span>
          <button
            type="button"
            className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={clearEffort}
          >
            Use default
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="wf-node-llm-model-section">
      <InspectorField
        label="Model"
        htmlFor="wf-node-llm-model"
        description="Blank uses the project default model for this organization."
      >
        <div data-testid="wf-node-llm-model">
          <ModelSelect
            id="wf-node-llm-model"
            orgId={activeOrgId}
            value={selectValue}
            emptyLabel="Project default model"
            unmatchedLabel={unmatchedLabel}
            placeholder="Select chat model"
            triggerClassName="h-8 w-full min-w-0"
            onChange={updateModel}
          />
        </div>
      </InspectorField>
      {noDefaultWarning ? (
        <p className="px-0.5 text-[10px] text-destructive leading-snug">
          No project default model is selected. Pick one in Settings → Integrations → Providers or
          pin a model here.
        </p>
      ) : null}
      {summaryParts.length > 0 ? (
        <p
          className="truncate px-0.5 font-mono text-[10px] text-muted-foreground/70 leading-snug"
          title={summaryParts.join(' · ')}
          data-testid="wf-node-llm-model-info"
        >
          {summaryParts.join(' · ')}
        </p>
      ) : null}
      {effortControl}
      <AgentGenerationFields
        control={form.control}
        idPrefix="wf-node-llm"
        onCommit={commitTuning}
        orgId={activeOrgId}
      />
      <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
        Blank knobs use the provider default. Effort and sampling options depend on the selected
        model.
      </p>
    </div>
  );
}
