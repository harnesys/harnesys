import type { LlmNode, WorkflowPreflightWarning, WorkflowSpec } from '@harnesys/contracts';
import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { collectWorkflowNodes } from '../../../domain/workflow/definition/workflow-spec-graph.ts';

export interface WorkflowLlmPreflightInput {
  orgId: string;
  spec: WorkflowSpec;
  providers: LlmProviderPort;
  models: LlmModelPort;
  settings?: OrgSettingsPort;
}

type ResolvedLlmModel =
  | { ok: true; provider: LlmProvider; model: LlmModel }
  | { ok: false; warning: WorkflowPreflightWarning };

function unavailableWarning(
  node: LlmNode,
  message: string,
): { ok: false; warning: WorkflowPreflightWarning } {
  return {
    ok: false,
    warning: {
      code: 'llm_model_unavailable',
      severity: 'error',
      nodeId: node.id,
      message: `llm "${node.id}" ${message}`,
    },
  };
}

function notChatWarning(
  node: LlmNode,
  providerName: string,
  model: LlmModel,
): { ok: false; warning: WorkflowPreflightWarning } {
  const kind = model.kind.length > 0 ? model.kind : 'chat';
  return {
    ok: false,
    warning: {
      code: 'llm_model_not_chat',
      severity: 'error',
      nodeId: node.id,
      message: `llm "${node.id}" uses model "${providerName}/${model.name}" of kind ${kind}, not chat: set Kind to Chat on the model editor or pin a chat model on the step`,
    },
  };
}

function resolveModelPair(node: LlmNode, provider: LlmProvider, model: LlmModel): ResolvedLlmModel {
  if (!provider.enabled) {
    return unavailableWarning(node, `model provider "${provider.name}" is disabled`);
  }
  if (model.kind !== 'chat') {
    return notChatWarning(node, provider.name, model);
  }
  return { ok: true, provider, model };
}

async function resolveExplicitModel(
  input: WorkflowLlmPreflightInput,
  node: LlmNode,
  ref: { provider: string; model: string },
): Promise<ResolvedLlmModel> {
  const provider = await input.providers.findByName(input.orgId, ref.provider);
  if (provider === undefined) {
    return unavailableWarning(node, `model provider "${ref.provider}" was not found`);
  }
  const model = await input.models.findByProviderAndName(input.orgId, provider.id, ref.model);
  if (model === undefined) {
    return unavailableWarning(node, `model "${ref.provider}/${ref.model}" was not found`);
  }
  return resolveModelPair(node, provider, model);
}

async function resolveDefaultModel(
  input: WorkflowLlmPreflightInput,
  node: LlmNode,
): Promise<ResolvedLlmModel> {
  const modelId = (await input.settings?.load(input.orgId))?.defaultModelId.trim() ?? '';
  if (modelId === '') {
    return unavailableWarning(
      node,
      'has no model and the project has no default model: pick a model in Settings → Integrations → Providers or pin a chat model on the step',
    );
  }
  const model = await input.models.findById(input.orgId, modelId);
  if (model === undefined) {
    return unavailableWarning(
      node,
      `resolved the project default model ${modelId}, but it no longer exists`,
    );
  }
  const provider = await input.providers.findById(input.orgId, model.providerId);
  if (provider === undefined) {
    return unavailableWarning(
      node,
      `resolved the project default model ${modelId}, but its provider no longer exists`,
    );
  }
  return resolveModelPair(node, provider, model);
}

function parseModelRef(model: string): { provider: string; model: string } | undefined {
  const slash = model.indexOf('/');
  if (slash <= 0 || slash >= model.length - 1) {
    return undefined;
  }
  return { provider: model.slice(0, slash), model: model.slice(slash + 1) };
}

export async function workflowLlmPreflightWarnings(
  input: WorkflowLlmPreflightInput,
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
    if (entry.type !== 'llm') {
      continue;
    }
    let resolved: ResolvedLlmModel;
    if (entry.model === undefined) {
      resolved = await resolveDefaultModel(input, entry);
    } else {
      const coords = parseModelRef(entry.model);
      resolved =
        coords === undefined
          ? unavailableWarning(entry, `model must be "provider/model", got "${entry.model}"`)
          : await resolveExplicitModel(input, entry, coords);
    }
    if (!resolved.ok) {
      push(resolved.warning);
    }
  }
  return warnings;
}
