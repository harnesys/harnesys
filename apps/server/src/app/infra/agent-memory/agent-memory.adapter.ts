import { EntityNotFoundException, Injectable, Logger } from '@harnesys/brix';
import type { MemoryRetrievalRow, MemoryTraceRow } from '@harnesys/contracts';
import type {
  MemoryRecord,
  MemoryScopeId,
  PinRecord,
  PinUpsertInput,
  SemanticListQuery,
  SemanticUpdateInput,
  SemanticUpsertInput,
} from 'harnesys';
import { MemorySettingsValidationException } from '../../domain/agent/agent-memory.error.ts';
import type {
  MemoryAgentStats,
  MemoryIndexStats,
  MemoryReindexProgress,
  MemoryReindexResult,
} from '../../domain/agent/agent-memory.port.ts';
import {
  AgentPinStorePort,
  AgentSemanticStorePort,
  type MemoryCrawlInfo,
  MemoryRetrievalStorePort,
  MemoryStatsStorePort,
  MemoryTraceStorePort,
  OrgMemorySettingsPort,
} from '../../domain/agent/agent-memory.port.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { listMemoryRetrievals } from '../memory/org-memory-retrieval.store.ts';
import { OrgMemorySettingsStore } from '../memory/org-memory-settings.store.ts';
import { memoryAgentStats } from '../memory/org-memory-stats.store.ts';
import { listMemoryTraces } from '../memory/org-memory-trace.store.ts';
import { pinnedEmbeddingRefOf } from '../memory/pinned-embedding-ref.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { OrgPinPort } from '../runtime/packs/org-pin.port.ts';
import { OrgSemanticPort } from '../runtime/packs/org-semantic.port.ts';
import { indexStatsOf, reindexAllFacts, reindexFact } from '../runtime/packs/org-semantic-index.ts';
import { recordModelCall } from '../usage/record-model-call.ts';

export class AgentMemoryNotFoundException extends EntityNotFoundException {
  constructor(memoryId: string) {
    super(`Memory fact not found: ${memoryId}`, { memoryId });
  }
}

const NO_EMBEDDING_MODEL_MESSAGE =
  'no embedding model available: add a model with kind "embed" in Models, then pin it in Memory settings';

@Injectable()
export class AgentMemoryAdapter extends AgentPinStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  list(scope: MemoryScopeId): Promise<PinRecord[]> {
    return new OrgPinPort(this.provider).list(scope);
  }

  upsert(scope: MemoryScopeId, input: PinUpsertInput): Promise<PinRecord> {
    return new OrgPinPort(this.provider).upsert(scope, input);
  }

  async remove(scope: MemoryScopeId, key: string): Promise<void> {
    await new OrgPinPort(this.provider).remove(scope, key);
  }
}

@Injectable()
export class AgentSemanticAdapter extends AgentSemanticStorePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly logger: Logger,
  ) {
    super();
  }

  list(scope: MemoryScopeId, query: SemanticListQuery): Promise<MemoryRecord[]> {
    return new OrgSemanticPort(this.provider).list(scope, query);
  }

  async upsert(scope: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord> {
    const port = new OrgSemanticPort(this.provider, await this.embeddingsFor(scope.orgId));
    return port.upsert(scope, input);
  }

  async update(scope: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord> {
    const port = new OrgSemanticPort(this.provider, await this.embeddingsFor(scope.orgId));
    try {
      return await port.update(scope, input);
    } catch {
      throw new AgentMemoryNotFoundException(input.id ?? input.key ?? '');
    }
  }

  async remove(scope: MemoryScopeId, id: string): Promise<void> {
    await new OrgSemanticPort(this.provider).remove(scope, { id });
  }

  async removeThreadFacts(orgId: string, threadId: string): Promise<void> {
    await new OrgSemanticPort(this.provider).removeThreadFacts(orgId, threadId);
  }

  async indexStats(orgId: string, agentName?: string): Promise<MemoryIndexStats> {
    const session = await this.provider.openOrg(orgId);
    return indexStatsOf(
      kyselyExecutorFor(orgId, session),
      await this.embedModelName(orgId),
      orgId,
      agentName,
    );
  }

  async reindexAll(
    orgId: string,
    agentName: string,
    onProgress?: (progress: MemoryReindexProgress) => void,
  ): Promise<MemoryReindexResult> {
    const session = await this.provider.openOrg(orgId);
    const model = await this.embedModelName(orgId);
    if (model === undefined) {
      throw new MemorySettingsValidationException(NO_EMBEDDING_MODEL_MESSAGE);
    }
    return reindexAllFacts({
      session,
      embeddings: await this.embeddingsFor(orgId),
      model,
      orgId,
      agentName,
      ...(onProgress === undefined ? {} : { onProgress }),
    });
  }

  async reindex(scope: MemoryScopeId, id: string): Promise<MemoryRecord> {
    const session = await this.provider.openOrg(scope.orgId);
    const model = await this.embedModelName(scope.orgId);
    if (model === undefined) {
      throw new MemorySettingsValidationException(NO_EMBEDDING_MODEL_MESSAGE);
    }
    const record = await reindexFact({
      session,
      embeddings: await this.embeddingsFor(scope.orgId),
      model,
      scopeId: scope,
      id,
    });
    if (record === null) {
      throw new AgentMemoryNotFoundException(id);
    }
    return record;
  }

  private async embedModelName(orgId: string): Promise<string | undefined> {
    const embeddings = await this.embeddingsFor(orgId);
    return (await embeddings.available()) ? (await embeddings.resolvedModel?.())?.model : undefined;
  }

  private async embeddingsFor(orgId: string): Promise<StudioEmbeddings> {
    return new StudioEmbeddings({
      providers: this.providers,
      models: this.models,
      orgId,
      record: (entry) =>
        recordModelCall({ provider: this.provider, logger: this.logger }, orgId, entry),
      purpose: 'memory.embed',
      modelRefProvider: () =>
        pinnedEmbeddingRefOf(this.provider, orgId, this.providers, this.models),
      resolveApiKey: (provider) =>
        resolveProviderApiKey(this.secrets, orgId, provider.id, provider.apiKey),
    });
  }
}

@Injectable()
export class OrgMemorySettingsAdapter extends OrgMemorySettingsPort {
  private readonly store: OrgMemorySettingsStore;

  constructor(provider: PersistenceProvider) {
    super();
    this.store = new OrgMemorySettingsStore(provider);
  }

  embedModelId(orgId: string): Promise<string | undefined> {
    return this.store.embedModelId(orgId);
  }

  setEmbedModelId(orgId: string, modelId: string | null): Promise<void> {
    return this.store.setEmbedModelId(orgId, modelId);
  }

  decisionModelId(orgId: string): Promise<string | undefined> {
    return this.store.decisionModelId(orgId);
  }

  setDecisionModelId(orgId: string, modelId: string | null): Promise<void> {
    return this.store.setDecisionModelId(orgId, modelId);
  }

  triageRubric(orgId: string): Promise<string | undefined> {
    return this.store.triageRubric(orgId);
  }

  setTriageRubric(orgId: string, rubric: string | null): Promise<void> {
    return this.store.setTriageRubric(orgId, rubric);
  }

  crawlInfo(orgId: string): Promise<MemoryCrawlInfo | undefined> {
    return this.store.crawlInfo(orgId);
  }

  saveCrawlInfo(orgId: string, info: MemoryCrawlInfo): Promise<void> {
    return this.store.saveCrawlInfo(orgId, info);
  }
}

@Injectable()
export class MemoryTraceAdapter extends MemoryTraceStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(orgId: string, agentName: string, limit: number): Promise<MemoryTraceRow[]> {
    const session = await this.provider.openOrg(orgId);
    return listMemoryTraces(kyselyExecutorFor(orgId, session), orgId, agentName, limit);
  }
}

@Injectable()
export class MemoryRetrievalAdapter extends MemoryRetrievalStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(
    orgId: string,
    agentName: string,
    query: { limit?: number; since?: string },
  ): Promise<MemoryRetrievalRow[]> {
    const session = await this.provider.openOrg(orgId);
    return listMemoryRetrievals(kyselyExecutorFor(orgId, session), orgId, agentName, query);
  }
}

@Injectable()
export class MemoryStatsAdapter extends MemoryStatsStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async agentStats(orgId: string): Promise<MemoryAgentStats[]> {
    const session = await this.provider.openOrg(orgId);
    return memoryAgentStats(kyselyExecutorFor(orgId, session), orgId);
  }
}
