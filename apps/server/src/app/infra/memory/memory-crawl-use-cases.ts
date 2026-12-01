import { DEFAULT_PROMOTE_TRIAGE_RUBRIC } from '@harnesys/contracts';
import { CONSOLE_LOGGER, type ModelQuotaPort } from 'harnesys';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { findDecisionModelCoords } from '../../application/use-cases/memory/promote-triage.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { AgentMemoryPassAdapter } from '../agent-memory/agent-memory-pass.adapter.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../org-sqlite/org-sqlite-session.ts';
import { OrgEpisodicPort } from '../runtime/packs/org-episodic.port.ts';
import { immediateEventsOf } from './immediate-run-events.ts';
import { decisionModelIdOf, embedModelIdOf, triageRubricOf } from './org-memory-settings.store.ts';

export interface MemoryUseCaseDeps {
  readonly providers: LlmProviderPort;
  readonly models: LlmModelPort;
  readonly secrets: SecretStorePort;
  readonly agents: AgentRegistryPort;
  readonly promotions: AgentPromotionStorePort;
  readonly transactions: OrgTransactionPort;
  readonly layout: HostFsLayoutPort;
}

export function promoteUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  db: OrgSqliteDb,
  quota: ModelQuotaPort | undefined,
): PromoteFactsUseCase {
  return new PromoteFactsUseCase({
    promotions: deps.promotions,
    logger: CONSOLE_LOGGER,
    triageRubric: triageRubricOf(db, orgId) ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    ...(quota ? { quota } : {}),
    decisionCoords: () =>
      findDecisionModelCoords({
        orgId,
        providers: deps.providers,
        models: deps.models,
        decisionModelId: decisionModelIdOf(db, orgId),
      }),
  });
}

export function reflectUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  session: OrgSqliteHandle,
  quota: ModelQuotaPort | undefined,
): ReflectThreadUseCase {
  const memory = new AgentMemoryPassAdapter(
    deps.layout,
    deps.transactions,
    embeddingsOf(deps, orgId, session),
  );
  return new ReflectThreadUseCase({
    memory,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    events: immediateEventsOf(orgId, session, deps.transactions),
    logger: CONSOLE_LOGGER,
    ...(quota ? { quota } : {}),
    episodic: new OrgEpisodicPort(session.db),
    agentModelCoords: (agent: AgentRecord) => coordsOf(deps, orgId, agent.modelId),
    consolidateModelCoords: (modelId: string) => coordsOf(deps, orgId, modelId),
  });
}

export interface ConsolidateWiring {
  readonly reflect: ReflectThreadUseCase;
  readonly promote: PromoteFactsUseCase;
  readonly quota: ModelQuotaPort | undefined;
}

export function consolidateUseCaseOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  session: OrgSqliteHandle,
  wiring: ConsolidateWiring,
): ConsolidateThreadUseCase {
  const memory = new AgentMemoryPassAdapter(
    deps.layout,
    deps.transactions,
    embeddingsOf(deps, orgId, session),
  );
  return new ConsolidateThreadUseCase({
    memory,
    models: createOrgModelsPort(orgId, deps.providers, deps.models, deps.secrets),
    events: immediateEventsOf(orgId, session, deps.transactions),
    agents: deps.agents,
    logger: CONSOLE_LOGGER,
    ...(wiring.quota ? { quota: wiring.quota } : {}),
    agentModelCoords: (agent: AgentRecord) => coordsOf(deps, orgId, agent.modelId),
    consolidateModelCoords: (modelId: string) => coordsOf(deps, orgId, modelId),
    reflect: wiring.reflect,
    promote: wiring.promote,
  });
}

function embeddingsOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  session: OrgSqliteHandle,
): StudioEmbeddings {
  const embedModelId = embedModelIdOf(session.db, orgId);
  return new StudioEmbeddings({
    providers: deps.providers,
    models: deps.models,
    orgId,
    modelRef: embedModelId ? coordsOf(deps, orgId, embedModelId) : undefined,
    resolveApiKey: (provider) =>
      resolveProviderApiKey(deps.secrets, orgId, provider.id, provider.apiKey),
  });
}

function coordsOf(
  deps: MemoryUseCaseDeps,
  orgId: string,
  modelId: string,
): { provider: string; model: string } | undefined {
  const model = deps.models.findById(orgId, modelId);
  const provider = model ? deps.providers.findById(orgId, model.providerId) : undefined;
  return model && provider ? { provider: provider.name, model: model.name } : undefined;
}
