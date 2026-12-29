import { Inject, Injectable, Logger } from '@harnesys/brix';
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

@Injectable()
export class WorkflowLlmStepFactoryDeps {
  constructor(
    readonly providers: LlmProviderPort,
    readonly models: LlmModelPort,
    readonly secrets: SecretStorePort,
    readonly packs: PackRegistryPort,
    readonly tools: WorkflowToolExecutorPort,
    readonly settings: OrgSettingsPort,
    readonly persistence: PersistenceProvider,
    readonly gateFactory: ModelGateFactoryPort,
    @Inject(Logger) readonly logger: Logger,
  ) {}
}

export const WORKFLOW_LLM_STEP_PROVIDER = {
  provide: WorkflowLlmStepPort,
  useFactory: (deps: WorkflowLlmStepFactoryDeps) =>
    new WorkflowLlmStepAdapter({
      providers: deps.providers,
      models: deps.models,
      secrets: deps.secrets,
      packs: deps.packs,
      tools: deps.tools,
      gateFactory: deps.gateFactory,
      defaultModelId: async (orgId) => {
        const loaded = await deps.settings.load(orgId);
        return loaded.defaultModelId;
      },
      record: (orgId, entry) =>
        recordModelCall({ provider: deps.persistence, logger: deps.logger }, orgId, entry),
      resolveCost: async (orgId, input) => {
        try {
          const session = await deps.persistence.openOrg(orgId);
          return await costOfUsage(session.kyselyReader, { orgId, ...input });
        } catch {
          return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
        }
      },
    }),
  inject: [WorkflowLlmStepFactoryDeps],
};
