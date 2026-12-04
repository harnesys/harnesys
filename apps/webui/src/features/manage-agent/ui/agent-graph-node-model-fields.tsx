import type { AgentGenerationSettings, ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { AgentModelRef, Node } from 'harnesys';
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
import { modelIdOfRef, refOfModelId } from '../model/agent-graph-model-ref';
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
  const currentRef = modelRefOf(node);
  const form = useForm<AgentFieldsInput, unknown, AgentFieldsOutput>({
    defaultValues: seedValues(currentRef, providers),
  });
  useEffect(() => {
    if (providers.length === 0 || form.formState.isDirty) {
      return;
    }
    form.reset(seedValues(modelRefOf(node), providers));
  }, [form, node, providers]);
  const modelId = form.watch('modelId');
  const commit = (nextModelId: string | null) => {
    if (!nextModelId) {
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

function seedValues(ref: AgentModelRef | undefined, providers: ProviderPublic[]): AgentFieldsInput {
  const generation = ref?.generation;
  return {
    ...emptyAgentFields(),
    modelId: modelIdOfRef(ref, providers),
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
function modelRefOf(node: Node): AgentModelRef | undefined {
  if (node.type !== 'llm:generate' && node.type !== 'control:route') {
    return undefined;
  }
  const model = node.model;
  if (model === undefined || typeof model === 'string') {
    return undefined;
  }
  return model;
}
function withModelRef(node: Node, ref: AgentModelRef | undefined): Node {
  if (node.type !== 'llm:generate' && node.type !== 'control:route') {
    return node;
  }
  const { model: _dropped, ...rest } = node;
  return ref === undefined ? (rest as Node) : ({ ...rest, model: ref } as Node);
}
function numberString(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}
