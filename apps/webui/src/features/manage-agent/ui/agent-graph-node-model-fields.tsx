import type { AgentGenerationSettings, ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { AgentModelRef, Node } from 'harnesys';
import { modelRefOfNode, ORG_DECISION_MODEL_REF } from 'harnesys/domain';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Switch } from '@/shared/ui/switch';
import {
  type AgentFieldsInput,
  type AgentFieldsOutput,
  emptyAgentFields,
} from '../model/agent-fields';
import { modelIdOfRef, refOfModelId, withModelRef } from '../model/agent-graph-model-ref';
import { sanitizeForModel } from '../model/agent-model-info';
import { AgentEffortField, AgentGenerationFields } from './agent-generation-fields';
import { ModelSelect } from './model-select';

export interface NodeModelFieldsProps {
  nodeId: string;
  node: Node;
  onChange: (node: Node) => void;
  primaryNodeId?: string;
  onPrimaryChange?: (id: string | undefined) => void;
}

export function NodeModelFields({
  nodeId,
  node,
  onChange,
  primaryNodeId,
  onPrimaryChange,
}: NodeModelFieldsProps) {
  const orgId = getActiveOrgId() ?? '';
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  const isPrimary = node.type === 'llm:generate' && primaryNodeId === nodeId;
  return (
    <FieldGroup className="gap-2">
      <ModelFields
        key={nodeId}
        nodeId={nodeId}
        node={node}
        providers={providers}
        onChange={onChange}
      />
      {node.type === 'llm:generate' && onPrimaryChange !== undefined ? (
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`${nodeId}-primary`}>Default node</FieldLabel>
            <Switch
              id={`${nodeId}-primary`}
              checked={isPrimary}
              onCheckedChange={(checked) => onPrimaryChange?.(checked ? nodeId : undefined)}
            />
          </div>
          <p className="text-[10px] text-muted-foreground leading-snug">
            The composer and non-graph services use this node&apos;s model as the agent default.
          </p>
        </Field>
      ) : null}
    </FieldGroup>
  );
}

function ModelFields({
  nodeId,
  node,
  providers,
  onChange,
}: {
  nodeId: string;
  node: Node;
  providers: ProviderPublic[];
  onChange: (node: Node) => void;
}) {
  const currentRef = modelRefOfNode(node);
  const orgDecision = node.type === 'control:route' && node.model === ORG_DECISION_MODEL_REF;
  const form = useForm<AgentFieldsInput, unknown, AgentFieldsOutput>({
    defaultValues: seedValues(
      currentRef,
      providers,
      orgDecision ? ORG_DECISION_MODEL_REF : undefined,
    ),
  });
  useEffect(() => {
    if (providers.length === 0 || form.formState.isDirty) {
      return;
    }
    const nextOrgDecision = node.type === 'control:route' && node.model === ORG_DECISION_MODEL_REF;
    form.reset(
      seedValues(
        modelRefOfNode(node),
        providers,
        nextOrgDecision ? ORG_DECISION_MODEL_REF : undefined,
      ),
    );
  }, [form, node, providers]);
  const modelId = form.watch('modelId');
  const commit = (nextModelId: string | null) => {
    if (!nextModelId) {
      return;
    }
    if (nextModelId === ORG_DECISION_MODEL_REF) {
      onChange(withModelRef(node, ORG_DECISION_MODEL_REF));
      return;
    }
    const values = form.getValues();
    const ref = refOfModelId(nextModelId, providers);
    if (!ref) {
      return;
    }
    const generation = nodeGenerationOf(values);
    const sanitized = sanitizeForModel(nextModelId, values.effort ?? null, generation, providers);
    const next: AgentModelRef = {
      ...ref,
      ...(sanitized.effort ? { effort: sanitized.effort } : {}),
      ...(sanitized.generation ? { generation: sanitized.generation } : {}),
    };
    onChange(withModelRef(node, next));
  };
  return (
    <FieldGroup className="gap-2">
      <Field>
        <FieldLabel htmlFor={`${nodeId}-model`}>Model</FieldLabel>
        <ModelSelect
          id={`${nodeId}-model`}
          orgId={getActiveOrgId() ?? ''}
          value={modelId ?? null}
          triggerClassName="w-full"
          kinds={node.type === 'control:route' ? ['decision', 'chat'] : undefined}
          topOptions={
            node.type === 'control:route'
              ? [{ value: ORG_DECISION_MODEL_REF, label: 'Org decision model (System One)' }]
              : undefined
          }
          onChange={(next) => {
            form.setValue('modelId', next ?? null);
            commit(next ?? null);
          }}
        />
      </Field>
      <FieldGroup className="gap-2">
        <AgentEffortField
          control={form.control}
          idPrefix={`node-${nodeId}`}
          orgId=""
          onCommit={() => commit(form.getValues('modelId') ?? null)}
        />
        <AgentGenerationFields
          control={form.control}
          idPrefix={`node-${nodeId}`}
          orgId=""
          onCommit={() => commit(form.getValues('modelId') ?? null)}
        />
      </FieldGroup>
      <p className="text-[10px] text-muted-foreground leading-snug">
        Blank knobs use the provider default. This node never inherits another node or the agent.
      </p>
    </FieldGroup>
  );
}

function seedValues(
  ref: AgentModelRef | undefined,
  providers: ProviderPublic[],
  modelId?: string,
): AgentFieldsInput {
  const generation = ref?.generation;
  return {
    ...emptyAgentFields(),
    modelId: modelId ?? modelIdOfRef(ref, providers),
    effort: ref?.effort ?? null,
    temperature: numberString(generation?.temperature),
    topP: numberString(generation?.topP),
    frequencyPenalty: numberString(generation?.frequencyPenalty),
    presencePenalty: numberString(generation?.presencePenalty),
    seed: numberString(generation?.seed),
    maxTokens: numberString(generation?.maxTokens),
    contextWindowTokens: numberString(generation?.contextWindowTokens),
  };
}
function nodeGenerationOf(values: AgentFieldsInput): AgentGenerationSettings | null {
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
function numberOrNull(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
function numberString(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}
