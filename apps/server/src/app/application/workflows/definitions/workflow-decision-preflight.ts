import type { DecisionNode, WorkflowPreflightWarning, WorkflowSpec } from '@harnesys/contracts';
import { decisionCapabilities } from 'harnesys/domain';
import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../../../domain/provider/llm-provider.port.ts';
import { collectWorkflowNodes } from '../../../domain/workflow/definition/workflow-spec-graph.ts';
import { findDecisionModelCoords } from '../../use-cases/memory/promote-triage.ts';

export interface WorkflowDecisionPreflightInput {
  orgId: string;
  spec: WorkflowSpec;
  providers: LlmProviderPort;
  models: LlmModelPort;
  decisionModelId?: () => Promise<string | undefined> | string | undefined;
}

type ResolvedDecisionModel =
  | { ok: true; provider: LlmProvider; model: LlmModel }
  | { ok: false; warning: WorkflowPreflightWarning };

function hasBoxQuestion(node: DecisionNode): boolean {
  return Object.values(node.questions).some((question) => question.type === 'box');
}

function unavailableWarning(
  node: DecisionNode,
  message: string,
): { ok: false; warning: WorkflowPreflightWarning } {
  return {
    ok: false,
    warning: {
      code: 'decision_model_unavailable',
      severity: 'error',
      nodeId: node.id,
      message: `decision "${node.id}" has a box question but ${message}`,
    },
  };
}

function notDecisionWarning(
  node: DecisionNode,
  providerName: string,
  model: LlmModel,
): { ok: false; warning: WorkflowPreflightWarning } {
  const kind = model.kind.length > 0 ? model.kind : 'chat';
  return {
    ok: false,
    warning: {
      code: 'decision_model_not_decision',
      severity: 'error',
      nodeId: node.id,
      message: `decision "${node.id}" has a box question but model "${providerName}/${model.name}" is kind ${kind}, not decision: set Kind to Decision on the model editor or pin a decision model in settings`,
    },
  };
}

async function resolveExplicitDecisionModel(
  input: WorkflowDecisionPreflightInput,
  node: DecisionNode,
  ref: { provider: string; model: string },
): Promise<ResolvedDecisionModel> {
  const provider = await input.providers.findByName(input.orgId, ref.provider);
  if (provider === undefined) {
    return unavailableWarning(node, `model provider "${ref.provider}" was not found`);
  }
  if (!provider.enabled) {
    return unavailableWarning(node, `model provider "${ref.provider}" is disabled`);
  }
  const model = await input.models.findByProviderAndName(input.orgId, provider.id, ref.model);
  if (model === undefined) {
    return unavailableWarning(node, `model "${ref.provider}/${ref.model}" was not found`);
  }
  if (model.kind !== 'decision') {
    return notDecisionWarning(node, provider.name, model);
  }
  return { ok: true, provider, model };
}

async function resolveDefaultDecisionModel(
  input: WorkflowDecisionPreflightInput,
  node: DecisionNode,
): Promise<ResolvedDecisionModel> {
  const pinned = input.decisionModelId === undefined ? undefined : await input.decisionModelId();
  const coords = await findDecisionModelCoords({
    orgId: input.orgId,
    providers: input.providers,
    models: input.models,
    decisionModelId: pinned,
  });
  if (coords === undefined) {
    return unavailableWarning(
      node,
      `org ${input.orgId} has no decision model configured: attach a provider model of kind Decision in Settings → Integrations → Providers, then retry`,
    );
  }
  const provider = await input.providers.findByName(input.orgId, coords.provider);
  let model: LlmModel | undefined;
  if (coords.modelId !== undefined) {
    model = await input.models.findById(input.orgId, coords.modelId);
  } else if (provider !== undefined) {
    model = await input.models.findByProviderAndName(input.orgId, provider.id, coords.model);
  }
  if (provider === undefined || model === undefined) {
    return unavailableWarning(
      node,
      `decision model "${coords.provider}/${coords.model}" is unavailable`,
    );
  }
  if (!provider.enabled) {
    return unavailableWarning(node, `model provider "${provider.name}" is disabled`);
  }
  if (model.kind !== 'decision') {
    return notDecisionWarning(node, provider.name, model);
  }
  return { ok: true, provider, model };
}

export async function workflowDecisionPreflightWarnings(
  input: WorkflowDecisionPreflightInput,
): Promise<WorkflowPreflightWarning[]> {
  const warnings: WorkflowPreflightWarning[] = [];
  const seen = new Set<string>();
  const push = (warning: WorkflowPreflightWarning): void => {
    const key = `${warning.nodeId ?? ''}:${warning.code}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    warnings.push(warning);
  };
  for (const entry of collectWorkflowNodes(input.spec.graph)) {
    if (entry.type !== 'decision' || !hasBoxQuestion(entry)) {
      continue;
    }
    const resolved =
      entry.model === undefined
        ? await resolveDefaultDecisionModel(input, entry)
        : await resolveExplicitDecisionModel(input, entry, entry.model);
    if (!resolved.ok) {
      push(resolved.warning);
      continue;
    }
    if (!decisionCapabilities(resolved.provider.driver).questionTypes.includes('box')) {
      push({
        code: 'decision_box_unsupported',
        severity: 'error',
        nodeId: entry.id,
        message: `decision "${entry.id}" has a box question but model "${resolved.provider.name}/${resolved.model.name}" (driver "${resolved.provider.driver}") does not support box questions; use a typesafe decision provider (Alibaba/Qwen) or remove the box question`,
      });
    }
  }
  return warnings;
}
