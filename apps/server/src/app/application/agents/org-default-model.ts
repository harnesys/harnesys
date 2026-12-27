import type { AgentModelRef } from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export interface OrgDefaultModelDeps {
  orgId: string;
  settings: OrgSettingsPort;
  models: LlmModelPort;
  providers: LlmProviderPort;
}

export async function resolveOrgDefaultModelRef(deps: OrgDefaultModelDeps): Promise<AgentModelRef> {
  const settings = await deps.settings.load(deps.orgId);
  const modelId = settings.defaultModelId.trim();
  if (modelId === '') {
    throw new AgentValidationException(
      'Set a default model in Settings → Integrations → Providers before creating agents or graph nodes',
    );
  }
  const model = await deps.models.findById(deps.orgId, modelId);
  if (model === undefined) {
    throw new AgentValidationException(
      'The project default model no longer exists; pick another in Settings → Integrations → Providers',
    );
  }
  const provider = await deps.providers.findById(deps.orgId, model.providerId);
  if (provider === undefined) {
    throw new AgentValidationException(
      'The provider for the project default model no longer exists; pick another in Settings → Integrations → Providers',
    );
  }
  if (!provider.enabled) {
    throw new AgentValidationException(
      `Provider ${provider.name} is disabled; enable it or pick another default model in Settings → Integrations → Providers`,
    );
  }
  return { provider: provider.name, model: model.name };
}
