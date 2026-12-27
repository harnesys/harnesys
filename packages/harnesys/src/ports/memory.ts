export interface MemoryScopeId {
  orgId: string;
  agentName: string;
  threadId?: string;
}
export type PinSource = 'agent' | 'human';
export interface PinRecord {
  key: string;
  text: string;
  updatedAt: string;
  source: PinSource;
}
export interface PinUpsertInput {
  key: string;
  text: string;
  source: PinSource;
}
export interface PinProjectionOptions {
  maxItems?: number;
}
export interface PinPort {
  list(scope: MemoryScopeId): Promise<PinRecord[]>;
  upsert(scope: MemoryScopeId, input: PinUpsertInput): Promise<PinRecord>;
  remove(scope: MemoryScopeId, key: string): Promise<boolean>;
  projectForWindow(
    scope: MemoryScopeId,
    budgetTokens: number,
    options?: PinProjectionOptions,
  ): Promise<string>;
}
export type SemanticScope = 'session' | 'long';
export type MemoryRecordSource = 'agent' | 'human' | 'compaction';
export type MemoryEmbeddingState = 'indexed' | 'missing' | 'failed';
export interface MemoryRecord {
  id: string;
  scope: SemanticScope;
  text: string;
  key?: string;
  createdAt: string;
  updatedAt: string;
  source: MemoryRecordSource;
  threadId?: string;
  accessCount?: number;
  lastAccessedAt?: string | null;
  promotedAt?: string | null;
  archivedAt?: string | null;
  supersededBy?: string | null;
  embeddingModel?: string | null;
  embeddingError?: string | null;
  embeddingState?: MemoryEmbeddingState;
  importance?: number;
  score?: number;
  similarity?: number;
}
export interface DuplicateCandidate {
  id: string;
  key?: string;
  similarity: number;
  firstLine: string;
}
export interface NearDuplicateQuery {
  text: string;
  scope: SemanticScope;
  threadId?: string;
  threshold: number;
  excludeKey?: string;
  excludeIds?: string[];
  limit?: number;
}
export interface SemanticGetOptions {
  touchAccess?: boolean;
  retrievalLog?: boolean;
  runId?: string;
}
export interface MemorySummary {
  id: string;
  scope: SemanticScope;
  key?: string;
  size: number;
  updatedAt: string;
  accessCount: number;
  source: MemoryRecordSource;
  embedding: MemoryEmbeddingState;
  firstLine: string;
  promoted?: true;
  archivedAt?: string;
  supersededBy?: string;
  score?: number;
  similarity?: number;
}
export interface SemanticListQuery {
  scope?: SemanticScope;
  limit?: number;
  includeArchived?: boolean;
}
export interface SemanticSearchInput {
  query: string;
  topK: number;
  scope?: SemanticScope;
  minScore?: number;
  topRatio?: number;
  touchAccess?: boolean;
  decayHalfLifeDays?: number;
  lexicalWeight?: number;
  relevanceWeight?: number;
  retrievalLog?: boolean;
  runId?: string;
}
export interface SemanticTarget {
  id?: string;
  key?: string;
  scope?: SemanticScope;
}
export interface SemanticProjectInput {
  scopes: SemanticScope[];
  limit: number;
  budgetTokens: number;
  clipChars?: number;
  touchAccess?: boolean;
  retrievalLog?: boolean;
  runId?: string;
}
export interface SemanticProjectQueryInput {
  query: string;
  scopes: SemanticScope[];
  topK: number;
  budgetTokens: number;
  clipChars: number;
  halfLifeDays: number;
  minScore?: number;
  topRatio?: number;
  backfillHot?: boolean;
  touchAccess?: boolean;
  retrievalLog?: boolean;
  runId?: string;
}
export interface SemanticUpsertInput {
  scope: SemanticScope;
  text: string;
  key?: string;
  threadId?: string;
  source: MemoryRecordSource;
  supersedes?: string[];
  importance?: number;
}
export interface SemanticUpdateInput extends SemanticTarget {
  text: string;
  importance?: number;
}
export interface SemanticRemoveInput extends SemanticTarget {
  purge?: boolean;
}
export interface SemanticMergeInput {
  ids: string[];
  key: string;
  text: string;
}
export interface SemanticMergeResult {
  record: MemoryRecord;
  superseded: string[];
  not_found: string[];
}
export interface SemanticMemoryPort {
  list(scopeId: MemoryScopeId, query: SemanticListQuery): Promise<MemoryRecord[]>;
  search(scopeId: MemoryScopeId, input: SemanticSearchInput): Promise<MemoryRecord[]>;
  get(
    scopeId: MemoryScopeId,
    target: SemanticTarget,
    options?: SemanticGetOptions,
  ): Promise<MemoryRecord | null>;
  findNearDuplicates?(
    scopeId: MemoryScopeId,
    input: NearDuplicateQuery,
  ): Promise<DuplicateCandidate[]>;
  upsert(scopeId: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord>;
  update(scopeId: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord>;
  remove(scopeId: MemoryScopeId, input: SemanticRemoveInput): Promise<boolean>;
  merge(scopeId: MemoryScopeId, input: SemanticMergeInput): Promise<SemanticMergeResult>;
  projectForWindow?(scopeId: MemoryScopeId, input: SemanticProjectInput): Promise<string>;
  projectForQuery?(scopeId: MemoryScopeId, input: SemanticProjectQueryInput): Promise<string>;
}
export interface EpisodicHit {
  threadId: string;
  threadSeq?: number;
  entryId?: string;
  seq?: number;
  role?: 'user' | 'assistant';
  author?: string;
  text: string;
  score?: number;
}
export interface EpisodicIndexInput {
  orgId: string;
  threadId: string;
  fromSeq: number;
  toSeq: number;
  compactionEntryId?: string;
}
export interface EpisodicSearchInput {
  orgId: string;
  query: string;
  threadId?: string;
  agentId?: string;
  limit?: number;
  conversationalOnly?: boolean;
}
export interface EpisodicPort {
  index?(input: EpisodicIndexInput): Promise<void>;
  search(input: EpisodicSearchInput): Promise<EpisodicHit[]>;
}
export interface KnowledgeHit {
  id: string;
  title?: string;
  text: string;
  uri?: string;
  score?: number;
}
export interface KnowledgeSourceRef {
  name: string;
  path: string | null;
  pathUnavailable: 'ssh' | 'other-host' | 'not-materialized' | 'legacy' | null;
  indexed: boolean;
}
export interface KnowledgeSearchInput {
  sourcePath?: string;
  query: string;
  limit?: number;
}
export interface KnowledgeReadInput {
  sourcePath?: string;
  id: string;
}
export interface KnowledgeReadResult {
  id: string;
  text: string;
  uri?: string;
}
export interface KnowledgeReindexInput {
  sourcePath: string;
}
export interface KnowledgePort {
  corpus(): Promise<KnowledgeSourceRef[]>;
  search(input: KnowledgeSearchInput): Promise<KnowledgeHit[]>;
  read?(input: KnowledgeReadInput): Promise<KnowledgeReadResult>;
  reindex?(input: KnowledgeReindexInput): Promise<void>;
}
