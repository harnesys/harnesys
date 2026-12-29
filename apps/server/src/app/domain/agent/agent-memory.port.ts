import type { MemoryRetrievalRow, MemoryTraceRow } from '@harnesys/contracts';
import type {
  MemoryRecord,
  MemoryRecordSource,
  MemoryScopeId,
  PinRecord,
  PinUpsertInput,
  SemanticListQuery,
  SemanticScope,
  SemanticUpdateInput,
  SemanticUpsertInput,
} from 'harnesys';

export abstract class AgentPinStorePort {
  abstract list(scope: MemoryScopeId): Promise<PinRecord[]>;
  abstract upsert(scope: MemoryScopeId, input: PinUpsertInput): Promise<PinRecord>;
  abstract remove(scope: MemoryScopeId, key: string): Promise<void>;
}

export interface MemoryIndexStats {
  model: string | null;
  total: number;
  current: number;
  stale: number;
  missing: number;
  failed: number;
}

export interface MemoryReindexProgress {
  model: string;
  total: number;
  done: number;
  failed: number;
}

export interface MemoryReindexResult {
  model: string;
  reindexed: number;
  failed: number;
}

export abstract class AgentSemanticStorePort {
  abstract list(scope: MemoryScopeId, query: SemanticListQuery): Promise<MemoryRecord[]>;
  abstract upsert(scope: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord>;
  abstract update(scope: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord>;
  abstract remove(scope: MemoryScopeId, id: string): Promise<void>;
  abstract removeThreadFacts(orgId: string, threadId: string): Promise<void>;
  abstract indexStats(orgId: string, agentName?: string): Promise<MemoryIndexStats>;
  abstract reindexAll(
    orgId: string,
    agentName: string,
    onProgress?: (progress: MemoryReindexProgress) => void,
  ): Promise<MemoryReindexResult>;
  abstract reindex(scope: MemoryScopeId, id: string): Promise<MemoryRecord>;
}

export type PromotionDecision = 'approved' | 'rejected';

export interface PromotionFactRow {
  id: string;
  factId: string;
  text: string;
  createdAt: string;
}

export interface PromotionPendingInput {
  id: string;
  orgId: string;
  agentName: string;
  factId: string;
  createdAt: string;
}

export interface PromotionPendingSummary {
  agentName: string;
  count: number;
  latestCreatedAt: string;
}

export interface PromotionCandidate {
  id: string;
  text: string;
  importance: number;
}

export interface PromotionApplyInput {
  orgId: string;
  pending: PromotionPendingInput[];
  traces: MemoryTraceRow[];
}

export interface PromotionStatusInput {
  orgId: string;
  id: string;
  status: PromotionDecision;
  decidedAt: string;
  decidedBy: string;
  instructionBlock?: string;
}

export abstract class AgentPromotionStorePort {
  abstract pending(orgId: string, agentName: string): Promise<PromotionFactRow[]>;
  abstract pendingSummary(orgId: string): Promise<PromotionPendingSummary[]>;
  abstract deletePendingByFact(orgId: string, agentName: string, factId: string): Promise<void>;
  abstract appendInstructionBlock(
    orgId: string,
    agentName: string,
    block: string,
  ): Promise<boolean>;
  abstract setStatus(input: PromotionStatusInput): Promise<boolean>;
  abstract markFactPromoted(
    orgId: string,
    agentName: string,
    factId: string,
    promotedAt: string,
  ): Promise<void>;
  abstract candidates(
    orgId: string,
    agentName: string,
    threshold: number,
    limit?: number,
  ): Promise<PromotionCandidate[]>;
  abstract applyPromotions(input: PromotionApplyInput): Promise<void>;
}

export interface MemoryFactSnapshot {
  id: string;
  text: string;
  key: string | null;
  importance: number;
}

export interface ConsolidationCursorSnapshot {
  lastRunId: string;
  lastSeq: number;
}

export interface ConsolidationSnapshot {
  cursor?: ConsolidationCursorSnapshot;
  presentedFacts: MemoryFactSnapshot[];
}

export interface ReflectionSnapshot {
  lastReflectedAt?: string;
  sessionFacts: MemoryFactSnapshot[];
  longFacts: MemoryFactSnapshot[];
}

export interface ThreadRunRatingSignal {
  runId: string;
  likes: number;
  dislikes: number;
}

export interface MemoryFactWriteInput {
  text: string;
  scope: SemanticScope;
  key?: string;
  threadId?: string;
  source: MemoryRecordSource;
  importance?: number;
}

export interface MemoryFactUpdateWrite extends MemoryFactWriteInput {
  action: 'update';
  factId: string;
  supersedes?: string;
}

export interface MemoryFactInsertWrite extends MemoryFactWriteInput {
  action: 'add' | 'supersede';
  supersedes?: string;
}

export type MemoryFactWrite = MemoryFactUpdateWrite | MemoryFactInsertWrite;

export type MemoryDedupeMode = 'off' | 'warn' | 'require-supersede';

export interface MemoryWriteDedupe {
  mode: MemoryDedupeMode;
  threshold: number;
}

export interface ConsolidationApplyInput {
  orgId: string;
  agentName: string;
  threadId: string;
  facts: MemoryFactWrite[];
  cursor: {
    lastRunId: string;
    lastSeq: number;
    updatedAt: string;
  };
  dedupe?: MemoryWriteDedupe;
  afterCommit?: (wrote: AppliedMemoryFact[]) => void;
}

export interface ReflectionApplyInput {
  orgId: string;
  agentName: string;
  facts: MemoryFactWrite[];
  reflectedAt: string;
  expectedLastReflectedAt?: string;
  dedupe?: MemoryWriteDedupe;
  afterCommit?: (wrote: AppliedMemoryFact[]) => void;
}

export interface AppliedMemoryFact {
  factId: string;
  action: 'added' | 'updated';
  text: string;
}

export abstract class AgentMemoryConsolidationPort {
  abstract threadAgentId(orgId: string, threadId: string): Promise<string | undefined>;
  abstract threadRunRatings(
    orgId: string,
    threadId: string,
    agentId: string,
  ): Promise<ThreadRunRatingSignal[]>;
  abstract snapshot(
    orgId: string,
    agentName: string,
    threadId: string,
    factLimit?: number,
  ): Promise<ConsolidationSnapshot>;
  abstract apply(input: ConsolidationApplyInput): Promise<AppliedMemoryFact[]>;
}

export abstract class AgentMemoryReflectionPort {
  abstract snapshotReflection(
    orgId: string,
    agentName: string,
    factLimit?: number,
  ): Promise<ReflectionSnapshot>;
  abstract applyReflection(input: ReflectionApplyInput): Promise<AppliedMemoryFact[]>;
}

export interface MemoryEmbeddingPin {
  provider: string;
  model: string;
}

export interface MemoryCrawlInfo {
  lastCrawlAt: string | null;
  lastCrawlSummary: string | null;
}

export abstract class OrgMemorySettingsPort {
  abstract embedModelId(orgId: string): Promise<string | undefined>;
  abstract setEmbedModelId(orgId: string, modelId: string | null): Promise<void>;
  abstract decisionModelId(orgId: string): Promise<string | undefined>;
  abstract setDecisionModelId(orgId: string, modelId: string | null): Promise<void>;
  abstract triageRubric(orgId: string): Promise<string | undefined>;
  abstract setTriageRubric(orgId: string, rubric: string | null): Promise<void>;
  abstract crawlInfo(orgId: string): Promise<MemoryCrawlInfo | undefined>;
  abstract saveCrawlInfo(orgId: string, info: MemoryCrawlInfo): Promise<void>;
}

export abstract class MemoryTraceStorePort {
  abstract list(orgId: string, agentName: string, limit: number): Promise<MemoryTraceRow[]>;
}

export abstract class MemoryRetrievalStorePort {
  abstract list(
    orgId: string,
    agentName: string,
    query: { limit?: number; since?: string },
  ): Promise<MemoryRetrievalRow[]>;
}

export interface MemoryAgentStats {
  agentName: string;
  longFacts: number;
  sessionFacts: number;
  pendingPromotions: number;
  lastTriageAt: string | null;
}

export abstract class MemoryStatsStorePort {
  abstract agentStats(orgId: string): Promise<MemoryAgentStats[]>;
}
