import { Logger } from '@harnesys/brix';
import { PackRegistryPort } from '../../../../domain/capabilities/pack-registry.port.ts';
import { ModelGateFactoryPort } from '../../../../domain/model-quota/model-gate.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../../domain/skills/org-settings.port.ts';
import { WorkflowToolExecutorPort } from '../../../../domain/workflow/run/workflow-integration.port.ts';
import { WorkflowLlmStepPort } from '../../../../domain/workflow/run/workflow-llm.port.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { recordModelCall } from '../../../usage/record-model-call.ts';
import { costOfUsage } from '../../../usage/usage-cost.ts';
import { WorkflowLlmStepAdapter } from './workflow-llm.adapter.ts';

export const WORKFLOW_LLM_STEP_PROVIDER = {
  provide: WorkflowLlmStepPort,
  useFactory: (
    providers: LlmProviderPort,
    models: LlmModelPort,
    secrets: SecretStorePort,
    packs: PackRegistryPort,
    tools: WorkflowToolExecutorPort,
    settings: OrgSettingsPort,
    persistence: PersistenceProvider,
    gateFactory: ModelGateFactoryPort,
    logger: Logger,
  ) =>
    new WorkflowLlmStepAdapter({
      providers,
      models,
      secrets,
      packs,
      tools,
      gateFactory,
      defaultModelId: async (orgId) => {
        const loaded = await settings.load(orgId);
        return loaded.defaultModelId;
      },
      record: (orgId, entry) => recordModelCall({ provider: persistence, logger }, orgId, entry),
      resolveCost: async (orgId, input) => {
        try {
          const session = await persistence.openOrg(orgId);
          return await costOfUsage(session.kyselyReader, { orgId, ...input });
        } catch {
          return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
        }
      },
    }),
  inject: [
    LlmProviderPort,
    LlmModelPort,
    SecretStorePort,
    PackRegistryPort,
    WorkflowToolExecutorPort,
    OrgSettingsPort,
    PersistenceProvider,
    ModelGateFactoryPort,
    Logger,
  ],
};
