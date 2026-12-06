import { DEFAULT_PROMOTE_TRIAGE_RUBRIC } from '@harnesys/contracts';
import { CONSOLE_LOGGER, type ModelQuotaPort, primaryModelRefOfGraph } from 'harnesys';
import { agentGraphOfConfig } from '../../application/agents/agent-graph.ts';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { AgentMemoryPassAdapter } from '../agent-memory/agent-memory-pass.adapter.ts';
import type { OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import { OrgEpisodicPort } from '../runtime/packs/org-episodic.port.ts';
import { PendingCheckpointStore } from '../runtime/pending-checkpoint.store.ts';
import { immediateEventsOf } from './immediate-run-events.ts';
import { OrgMemorySettingsStore } from './org-memory-settings.store.ts';

export interface MemoryUseCaseDeps {
  readonly providers: LlmProviderPort;
  readonly models: LlmModelPort;
  readonly secrets: SecretStorePort;
  readonly agents: AgentRegistryPort;
  readonly promotions: AgentPromotionStorePort;
  readonly transactions: OrgTransactionPort;
  readonly persistence: PersistenceProvider;
}

export async function promoteUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  quota: ModelQuotaPort | undefined,
  catalog: ModelCatalog,
): Promise<PromoteFactsUseCase> {
  const settings = new OrgMemorySettingsStore(deps.persistence);
  return new PromoteFactsUseCase({
    promotions: deps.promotions,
    logger: CONSOLE_LOGGER,
    triageRubric: (await settings.triageRubric(orgId)) ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    ...(quota ? { quota } : {}),
    decisionCoords: async () => catalog.decisionCoords(await settings.decisionModelId(orgId)),
  });
}

export async function reflectUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  session: OrgSession,
  quota: ModelQuotaPort | undefined,
  catalog: ModelCatalog,
): Promise<ReflectThreadUseCase> {
  const memory = new AgentMemoryPassAdapter(
    deps.persistence,
    deps.transactions,
    await embeddingsOf(deps, orgId, catalog),
  );
  return new ReflectThreadUseCase({
    memory,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    events: immediateEventsOf(orgId, session, deps.transactions, new PendingCheckpointStore(orgId)),
    logger: CONSOLE_LOGGER,
    ...(quota ? { quota } : {}),
    episodic: new OrgEpisodicPort(deps.persistence),
    agentModelCoords: async (agent: AgentRecord) =>
      catalog.coordsOfRef(primaryModelRefOfGraph(agentGraphOfConfig(agent.config))),
    consolidateModelCoords: async (modelId: string) => catalog.coordsOf(modelId),
  });
}

export interface ConsolidateWiring {
  readonly reflect: ReflectThreadUseCase;
  readonly promote: PromoteFactsUseCase;
  readonly quota: ModelQuotaPort | undefined;
}

export async function consolidateUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  session: OrgSession,
  wiring: ConsolidateWiring,
  catalog: ModelCatalog,
): Promise<ConsolidateThreadUseCase> {
  const memory = new AgentMemoryPassAdapter(
    deps.persistence,
    deps.transactions,
    await embeddingsOf(deps, orgId, catalog),
  );
  return new ConsolidateThreadUseCase({
    memory,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    events: immediateEventsOf(orgId, session, deps.transactions, new PendingCheckpointStore(orgId)),
    agents: deps.agents,
    logger: CONSOLE_LOGGER,
    ...(wiring.quota ? { quota: wiring.quota } : {}),
    agentModelCoords: async (agent: AgentRecord) =>
      catalog.coordsOfRef(primaryModelRefOfGraph(agentGraphOfConfig(agent.config))),
    consolidateModelCoords: async (modelId: string) => catalog.coordsOf(modelId),
    reflect: wiring.reflect,
    promote: wiring.promote,
  });
}

async function embeddingsOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  catalog: ModelCatalog,
): Promise<StudioEmbeddings> {
  const embedModelId = await new OrgMemorySettingsStore(deps.persistence).embedModelId(orgId);
  const coords = embedModelId ? catalog.coordsOf(embedModelId) : undefined;
  return new StudioEmbeddings({
    providers: deps.providers,
    models: deps.models,
    orgId,
    modelRef: coords ? { provider: coords.provider, model: coords.model } : undefined,
    resolveApiKey: (provider) =>
      resolveProviderApiKey(deps.secrets, orgId, provider.id, provider.apiKey),
  });
}
