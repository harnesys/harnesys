import type { ModelBinding } from 'harnesys';
import { LlmModelPort, LlmProviderPort } from '../../../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import {
  WorkflowLlmStepError,
  type WorkflowLlmStepRequest,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';

export interface WorkflowLlmModelResolverDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets: SecretStorePort;
  defaultModelId?: (orgId: string) => Promise<string | undefined> | string | undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function splitModelRef(model: string): { provider: string; model: string } | undefined {
  const slash = model.indexOf('/');
  if (slash <= 0 || slash >= model.length - 1) {
    return undefined;
  }
  return { provider: model.slice(0, slash), model: model.slice(slash + 1) };
}

function explicitCoordsOf(model: string, nodeId: string): { provider: string; model: string } {
  const parsed = splitModelRef(model);
  if (parsed === undefined) {
    throw new WorkflowLlmStepError(
      'llm_failed',
      `llm "${nodeId}" model must be "provider/model", got "${model}"`,
      { nodeId, model },
    );
  }
  return parsed;
}

export class WorkflowLlmModelResolver {
  constructor(private readonly deps: WorkflowLlmModelResolverDeps) {}

  async bindingOf(request: WorkflowLlmStepRequest): Promise<ModelBinding> {
    const coords =
      request.model === undefined
        ? await this.defaultCoordsOf(request.orgId, request.nodeId)
        : explicitCoordsOf(request.model, request.nodeId);
    const modelsPort = createOrgModelsPort(
      request.orgId,
      this.deps.providers,
      this.deps.models,
      this.deps.secrets,
    );
    let binding: ModelBinding;
    try {
      binding = await modelsPort.get(coords.provider, coords.model);
    } catch (error) {
      throw new WorkflowLlmStepError(
        'llm_failed',
        `llm model ${coords.provider}/${coords.model} is unavailable: ${errorMessage(error)}`,
        { provider: coords.provider, model: coords.model, nodeId: request.nodeId },
      );
    }
    const kind = binding.model.kind ?? 'chat';
    if (kind !== 'chat') {
      throw new WorkflowLlmStepError(
        'llm_failed',
        `model ${binding.name}/${binding.model.name} is kind ${kind}, not chat: set Kind to Chat on the model editor or pick a chat model on this step`,
        { provider: binding.name, model: binding.model.name, kind, nodeId: request.nodeId },
      );
    }
    return binding;
  }

  private async defaultCoordsOf(
    orgId: string,
    nodeId: string,
  ): Promise<{ provider: string; model: string }> {
    const modelId = (await this.deps.defaultModelId?.(orgId))?.trim() ?? '';
    if (modelId === '') {
      throw new WorkflowLlmStepError(
        'llm_failed',
        `llm "${nodeId}" has no model and the project has no default model: pick a model in Settings → Integrations → Providers or pin one on the step`,
        { orgId, nodeId },
      );
    }
    const model = await this.deps.models.findById(orgId, modelId);
    if (model === undefined) {
      throw new WorkflowLlmStepError(
        'llm_failed',
        `llm "${nodeId}" resolved the project default model ${modelId}, but that model no longer exists`,
        { orgId, nodeId, modelId },
      );
    }
    const provider = await this.deps.providers.findById(orgId, model.providerId);
    if (provider === undefined) {
      throw new WorkflowLlmStepError(
        'llm_failed',
        `llm "${nodeId}" resolved the project default model, but its provider no longer exists`,
        { orgId, nodeId, modelId, providerId: model.providerId },
      );
    }
    return { provider: provider.name, model: model.name };
  }
}
