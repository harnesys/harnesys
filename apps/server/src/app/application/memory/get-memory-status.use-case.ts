import { Injectable } from '@harnesys/brix';
import {
  DEFAULT_PROMOTE_TRIAGE_RUBRIC,
  type MemoryTriageStatus,
  PROMOTE_TRIAGE_GUARD,
} from '@harnesys/contracts';
import {
  AgentSemanticStorePort,
  type MemoryCrawlInfo,
  type MemoryEmbeddingPin,
  type MemoryIndexStats,
  OrgMemorySettingsPort,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { findDecisionModelCoords } from '../use-cases/memory/promote-triage.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

export interface MemoryEmbeddingStatus {
  provider: string;
  model: string;
}

export interface MemoryLastPassStatus {
  at: string;
  summary: string;
}

export interface MemoryEmbeddingsStatus {
  embeddingsAvailable: boolean;
  embedding: MemoryEmbeddingStatus | null;
  embedPinned: boolean;
  indexing: MemoryIndexStats;
  decision: MemoryEmbeddingStatus | null;
  decisionPinned: boolean;
  triage: MemoryTriageStatus;
  lastPass: MemoryLastPassStatus | null;
}

@Injectable()
export class GetMemoryStatusUseCase {
  constructor(
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly settings: OrgMemorySettingsPort,
    private readonly semantic: AgentSemanticStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly ledger: ModelCallLedgerPort,
  ) {}

  async execute(orgId: string, agentId?: string): Promise<MemoryEmbeddingsStatus> {
    const embedId = await this.settings.embedModelId(orgId);
    const decisionId = await this.settings.decisionModelId(orgId);
    const rubricOverride = await this.settings.triageRubric(orgId);
    const crawl = await this.settings.crawlInfo(orgId);
    const embedPin = await this.coordsOf(orgId, embedId);
    const embeddings = new StudioEmbeddings({
      providers: this.providers,
      models: this.models,
      orgId,
      record: (entry) => this.ledger.record(orgId, entry),
      purpose: 'memory.embed',
      ...(embedPin === undefined ? {} : { modelRef: embedPin }),
    });
    const resolved = await embeddings.resolvedModel?.();
    const pinnedDecision = await this.coordsOf(orgId, decisionId, 'decision');
    const decision =
      pinnedDecision ??
      (await findDecisionModelCoords({ orgId, providers: this.providers, models: this.models }));
    const agentName =
      agentId === undefined
        ? undefined
        : (await agentMemoryScope(this.agents, { orgId, agentId })).agentName;
    const indexing = await this.semantic.indexStats(orgId, agentName);
    return {
      embeddingsAvailable: await embeddings.available(),
      embedding: resolved ? toStatus(resolved) : null,
      embedPinned: embedPin !== undefined,
      indexing,
      decision: decision ? toStatus(decision) : null,
      decisionPinned: pinnedDecision !== undefined,
      triage: {
        rubric: rubricOverride ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
        guard: PROMOTE_TRIAGE_GUARD,
        defaultRubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
        pinned: rubricOverride !== undefined,
      },
      lastPass: toLastPass(crawl),
    };
  }

  private async coordsOf(
    orgId: string,
    modelId: string | undefined,
    kind?: string,
  ): Promise<MemoryEmbeddingPin | undefined> {
    if (!modelId) {
      return undefined;
    }
    const model = await this.models.findById(orgId, modelId);
    if (!model || (kind !== undefined && model.kind !== kind)) {
      return undefined;
    }
    const provider = await this.providers.findById(orgId, model.providerId);
    return provider ? { provider: provider.name, model: model.name } : undefined;
  }
}

function toStatus(coords: MemoryEmbeddingPin): MemoryEmbeddingStatus {
  return { provider: coords.provider, model: coords.model };
}

function toLastPass(info: MemoryCrawlInfo | undefined): MemoryLastPassStatus | null {
  if (info?.lastCrawlAt === undefined || info.lastCrawlAt === null) {
    return null;
  }
  return { at: info.lastCrawlAt, summary: info.lastCrawlSummary ?? '' };
}
