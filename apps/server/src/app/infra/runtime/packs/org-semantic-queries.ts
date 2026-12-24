import { createHash } from 'node:crypto';
import type {
  DuplicateCandidate,
  MemoryRecord,
  MemoryScopeId,
  NearDuplicateQuery,
  SemanticGetOptions,
  SemanticSearchInput,
  SemanticTarget,
} from 'harnesys';
import { firstLineOf } from 'harnesys';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { orgTransactions } from '../../../domain/persistence/transaction-context.ts';
import { cosineSimilarity, decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { recordMemoryRetrievals } from '../../memory/org-memory-retrieval.store.ts';
import { type OrgExecutor, writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import {
  findKeyedRow,
  type MemoryFactRow,
  targetRowOf,
  visibilityOf,
} from './org-semantic.facts.ts';
import { prepareEmbedding, searchForQuery } from './org-semantic-embedding.ts';
import { touchFact } from './org-semantic-project.ts';
import { FACT_SCAN_LIMIT, idOrder, toMemoryRecord } from './org-semantic-rows.ts';

type Reader = OrgExecutor;

async function targetRowWithPromotionFallback(
  reader: OrgExecutor,
  scopeId: MemoryScopeId,
  target: SemanticTarget,
): Promise<MemoryFactRow | null> {
  const row = await targetRowOf(reader, scopeId, target);
  if (row !== null || target.id === undefined || target.id === '') {
    return row;
  }
  const promotion = await reader
    .selectFrom('memory_promotions')
    .select('fact_id')
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where('id', '=', target.id)
    .executeTakeFirst();
  if (promotion === undefined) {
    return null;
  }
  return await targetRowOf(reader, scopeId, { id: promotion.fact_id });
}

export async function getFactRecord(
  provider: PersistenceProvider,
  scopeId: MemoryScopeId,
  target: SemanticTarget,
  options: SemanticGetOptions = {},
): Promise<MemoryRecord | null> {
  if (options.touchAccess !== true && options.retrievalLog !== true) {
    const session = await provider.openOrg(scopeId.orgId);
    const row = await targetRowWithPromotionFallback(
      kyselyExecutorFor(scopeId.orgId, session),
      scopeId,
      target,
    );
    return row === null ? null : toMemoryRecord(row);
  }
  return await orgTransactions().runInTransaction(
    scopeId.orgId,
    async () => {
      const session = await provider.openOrg(scopeId.orgId);
      const executor = writeExecutorFor(scopeId.orgId);
      const row = await targetRowWithPromotionFallback(
        kyselyExecutorFor(scopeId.orgId, session),
        scopeId,
        target,
      );
      if (row === null) {
        return null;
      }
      if (options.touchAccess === true) {
        await touchFact(executor, row.id, scopeId.orgId, new Date().toISOString());
      }
      if (options.retrievalLog === true) {
        const queryHash = createHash('sha1')
          .update(target.id ?? target.key ?? '')
          .digest('hex');
        await recordMemoryRetrievals(executor, {
          orgId: scopeId.orgId,
          agentName: scopeId.agentName,
          threadId: scopeId.threadId ?? null,
          runId: options.runId ?? null,
          kind: 'get',
          queryHash,
          entries: [{ factId: row.id, rank: 1, shown: true }],
        });
      }
      return toMemoryRecord(row);
    },
    'fact get',
  );
}

async function excludedIdsOf(
  reader: Reader,
  scopeId: MemoryScopeId,
  input: NearDuplicateQuery,
): Promise<Set<string>> {
  const excluded = new Set(input.excludeIds ?? []);
  if (input.excludeKey !== undefined && input.excludeKey !== '') {
    const keyed = await findKeyedRow(
      reader,
      scopeId,
      input.scope,
      input.excludeKey,
      input.threadId,
    );
    if (keyed !== null) {
      excluded.add(keyed.id);
    }
  }
  return excluded;
}

async function activeRowsOf(
  reader: Reader,
  scopeId: MemoryScopeId,
  input: NearDuplicateQuery,
): Promise<MemoryFactRow[]> {
  const scopeQuery = reader
    .selectFrom('memory_facts')
    .selectAll()
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where('scope', '=', input.scope)
    .where('archived_at', 'is', null)
    .where('superseded_by', 'is', null);
  const scoped =
    input.scope === 'session'
      ? scopeQuery.where('thread_id', '=', input.threadId ?? null)
      : scopeQuery;
  return await scoped
    .orderBy('updated_at', 'desc')
    .orderBy('id', 'asc')
    .limit(FACT_SCAN_LIMIT)
    .execute();
}

function duplicateCandidateOf(
  row: MemoryFactRow,
  prepared: { vector: number[]; model: string },
  threshold: number,
): DuplicateCandidate | undefined {
  if (row.embedding_model !== prepared.model || row.embedding === null) {
    return undefined;
  }
  const vec = decodeEmbedding(row.embedding);
  if (vec === undefined) {
    return undefined;
  }
  const similarity = cosineSimilarity(prepared.vector, vec);
  if (similarity < threshold) {
    return undefined;
  }
  return {
    id: row.id,
    ...(row.key === null ? {} : { key: row.key }),
    similarity,
    firstLine: firstLineOf(row.text),
  };
}

function searchSelectionOf(input: SemanticSearchInput) {
  return {
    query: input.query,
    topK: input.topK,
    ...(input.minScore === undefined ? {} : { minScore: input.minScore }),
    ...(input.topRatio === undefined ? {} : { topRatio: input.topRatio }),
    ...(input.decayHalfLifeDays === undefined
      ? {}
      : { decayHalfLifeDays: input.decayHalfLifeDays }),
    ...(input.lexicalWeight === undefined ? {} : { lexicalWeight: input.lexicalWeight }),
    ...(input.relevanceWeight === undefined ? {} : { relevanceWeight: input.relevanceWeight }),
  };
}

function searchRecordOf(entry: {
  row: MemoryFactRow;
  score: number;
  similarity?: number;
}): MemoryRecord {
  return {
    ...toMemoryRecord(entry.row),
    score: entry.score,
    ...(entry.similarity === undefined ? {} : { similarity: entry.similarity }),
  };
}

async function touchSearchHits(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  input: SemanticSearchInput,
  selected: ReadonlyArray<{ row: { id: string } }>,
  nowMs: number,
): Promise<void> {
  if (input.touchAccess !== true) {
    return;
  }
  const now = new Date(nowMs).toISOString();
  for (const entry of selected) {
    await touchFact(executor, entry.row.id, scopeId.orgId, now);
  }
}

export async function searchFacts(
  provider: PersistenceProvider,
  embeddings: EmbeddingsPort | undefined,
  scopeId: MemoryScopeId,
  input: SemanticSearchInput,
): Promise<MemoryRecord[]> {
  return await orgTransactions().runInTransaction(
    scopeId.orgId,
    async () => {
      const session = await provider.openOrg(scopeId.orgId);
      const executor = writeExecutorFor(scopeId.orgId);
      const base = kyselyExecutorFor(scopeId.orgId, session)
        .selectFrom('memory_facts')
        .selectAll()
        .where('org_id', '=', scopeId.orgId)
        .where('agent_name', '=', scopeId.agentName)
        .where((eb) => visibilityOf(eb, scopeId))
        .where('archived_at', 'is', null)
        .where('superseded_by', 'is', null)
        .where('promoted_at', 'is', null);
      const query = input.scope === undefined ? base : base.where('scope', '=', input.scope);
      const rows = await query
        .orderBy('updated_at', 'desc')
        .orderBy('id', 'asc')
        .limit(FACT_SCAN_LIMIT)
        .execute();
      if (rows.length === 0) {
        return [];
      }
      const nowMs = Date.now();
      const selected = await searchForQuery(rows, searchSelectionOf(input), nowMs, embeddings);
      await touchSearchHits(executor, scopeId, input, selected, nowMs);
      await logSearchRetrievals(executor, scopeId, input, selected);
      return selected.map(searchRecordOf);
    },
    'fact search',
  );
}

export async function logSearchRetrievals(
  executor: ReturnType<typeof writeExecutorFor>,
  scopeId: MemoryScopeId,
  input: { query: string; retrievalLog?: boolean; runId?: string },
  selected: ReadonlyArray<{ row: { id: string }; score: number; similarity?: number }>,
): Promise<void> {
  if (input.retrievalLog !== true) {
    return;
  }
  const queryHash = createHash('sha1').update(input.query).digest('hex');
  await recordMemoryRetrievals(executor, {
    orgId: scopeId.orgId,
    agentName: scopeId.agentName,
    threadId: scopeId.threadId ?? null,
    runId: input.runId ?? null,
    kind: 'search',
    queryHash,
    entries: selected.map((entry, index) => ({
      factId: entry.row.id,
      score: entry.score,
      similarity: entry.similarity ?? null,
      rank: index + 1,
      shown: true,
    })),
  });
}

export async function nearestDuplicateInExecutor(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  query: NearDuplicateQuery,
  prepared: { vector: number[]; model: string },
): Promise<DuplicateCandidate | undefined> {
  const excluded = await excludedIdsOf(executor, scopeId, query);
  const rows = await activeRowsOf(executor, scopeId, query);
  const matches: DuplicateCandidate[] = [];
  for (const row of rows) {
    if (excluded.has(row.id)) {
      continue;
    }
    const candidate = duplicateCandidateOf(row, prepared, query.threshold);
    if (candidate !== undefined) {
      matches.push(candidate);
    }
  }
  matches.sort((a, b) => b.similarity - a.similarity || idOrder(a.id, b.id));
  return matches[0];
}

export async function findNearDuplicatesIn(
  provider: PersistenceProvider,
  embeddings: EmbeddingsPort | undefined,
  scopeId: MemoryScopeId,
  input: NearDuplicateQuery,
): Promise<DuplicateCandidate[]> {
  const prepared = await prepareEmbedding(embeddings, input.text);
  if (prepared.kind !== 'vector') {
    return [];
  }
  const session = await provider.openOrg(scopeId.orgId);
  const reader = kyselyExecutorFor(scopeId.orgId, session);
  const excluded = await excludedIdsOf(reader, scopeId, input);
  const rows = await activeRowsOf(reader, scopeId, input);
  const matches: DuplicateCandidate[] = [];
  for (const row of rows) {
    if (excluded.has(row.id)) {
      continue;
    }
    const candidate = duplicateCandidateOf(row, prepared, input.threshold);
    if (candidate !== undefined) {
      matches.push(candidate);
    }
  }
  matches.sort((a, b) => b.similarity - a.similarity || idOrder(a.id, b.id));
  return matches.slice(0, input.limit ?? 3);
}
