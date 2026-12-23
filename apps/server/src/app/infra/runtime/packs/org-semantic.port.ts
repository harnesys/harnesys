import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticListQuery,
  SemanticMemoryPort,
  SemanticMergeInput,
  SemanticMergeResult,
  SemanticProjectInput,
  SemanticProjectQueryInput,
  SemanticRemoveInput,
  SemanticScope,
  SemanticSearchInput,
  SemanticTarget,
  SemanticUpdateInput,
  SemanticUpsertInput,
} from 'harnesys';
import { memoryEmbeddingState } from 'harnesys';
import { sql } from 'kysely';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { orgTransactions } from '../../../domain/persistence/transaction-context.ts';
import { type OrgExecutor, writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../../persistence/persistence-provider.ts';
import {
  activeRowsByIds,
  assertSupersedes,
  markSuperseded,
  targetRowOf,
  visibilityOf,
  writeFactRow,
} from './org-semantic.facts.ts';
import {
  applyEmbedding,
  prepareEmbedding,
  searchForQuery,
  selectForQuery,
} from './org-semantic-embedding.ts';
import { projectFactIndex, touchFact } from './org-semantic-project.ts';
import { toMemoryRecord } from './org-semantic-rows.ts';

const SCAN_LIMIT = 1000;

export class OrgSemanticPort implements SemanticMemoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly embeddings?: EmbeddingsPort,
  ) {}

  async list(scopeId: MemoryScopeId, query: SemanticListQuery): Promise<MemoryRecord[]> {
    const session = await this.provider.openOrg(scopeId.orgId);
    const base = this.visibleQuery(scopeId, session, query.includeArchived === true);
    const filtered = query.scope === undefined ? base : base.where('scope', '=', query.scope);
    const rows = await (query.limit === undefined ? filtered : filtered.limit(query.limit))
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
      .execute();
    return rows.map(toMemoryRecord);
  }

  async search(scopeId: MemoryScopeId, input: SemanticSearchInput): Promise<MemoryRecord[]> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const query = this.visibleQuery(scopeId, session, false);
        const rows = await (input.scope === undefined
          ? query
          : query.where('scope', '=', input.scope)
        )
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'asc')
          .limit(SCAN_LIMIT)
          .execute();
        if (rows.length === 0) {
          return [];
        }
        const nowMs = Date.now();
        const selected = await searchForQuery(
          rows,
          { query: input.query, topK: input.topK },
          nowMs,
          this.embeddings,
        );
        const now = new Date(nowMs).toISOString();
        for (const row of selected) {
          await touchFact(executor, row.id, scopeId.orgId, now);
        }
        return selected.map(toMemoryRecord);
      },
      'fact search',
    );
  }

  async get(scopeId: MemoryScopeId, target: SemanticTarget): Promise<MemoryRecord | null> {
    const session = await this.provider.openOrg(scopeId.orgId);
    const row = await targetRowOf(this.readerOf(scopeId.orgId, session), scopeId, target);
    return row === null ? null : toMemoryRecord(row);
  }

  async upsert(scopeId: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord> {
    const prepared = await prepareEmbedding(this.embeddings, input.text);
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        if (input.supersedes !== undefined) {
          await assertSupersedes(executor, scopeId, input.supersedes);
        }
        const record = await writeFactRow(executor, scopeId, input, prepared);
        if (input.supersedes !== undefined) {
          await markSuperseded(executor, scopeId, input.supersedes, record.id);
        }
        return record;
      },
      'fact upsert',
    );
  }

  async update(scopeId: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord> {
    const prepared = await prepareEmbedding(this.embeddings, input.text);
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const row = await targetRowOf(this.readerOf(scopeId.orgId, session), scopeId, input);
        if (row === null) {
          throw new Error(
            `memory fact ${input.id ?? input.key} not found for agent ${scopeId.agentName}`,
          );
        }
        const updatedAt = new Date().toISOString();
        await executor
          .updateTable('memory_facts')
          .set({ text: input.text, updated_at: updatedAt })
          .where('id', '=', row.id)
          .where('org_id', '=', scopeId.orgId)
          .execute();
        const embedding = await applyEmbedding(scopeId, row.id, prepared);
        return {
          ...toMemoryRecord(row),
          text: input.text,
          updatedAt,
          ...embedding,
          embeddingState: memoryEmbeddingState(embedding),
        };
      },
      'fact update',
    );
  }

  async remove(scopeId: MemoryScopeId, input: SemanticRemoveInput): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const row = await targetRowOf(this.readerOf(scopeId.orgId, session), scopeId, input, {
          includeArchived: true,
        });
        if (row === null) {
          return false;
        }
        if (input.purge === true) {
          await executor
            .deleteFrom('memory_facts')
            .where('id', '=', row.id)
            .where('org_id', '=', scopeId.orgId)
            .where('agent_name', '=', scopeId.agentName)
            .execute();
          return true;
        }
        if (row.archived_at !== null) {
          return false;
        }
        await executor
          .updateTable('memory_facts')
          .set({ archived_at: new Date().toISOString() })
          .where('id', '=', row.id)
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .execute();
        return true;
      },
      'fact archive',
    );
  }

  async merge(scopeId: MemoryScopeId, input: SemanticMergeInput): Promise<SemanticMergeResult> {
    const prepared = await prepareEmbedding(this.embeddings, input.text);
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const ids = [...new Set(input.ids)];
        const { rows, notFound } = await activeRowsByIds(
          this.readerOf(scopeId.orgId, session),
          scopeId,
          ids,
        );
        if (rows.length === 0) {
          throw new Error('no active facts to merge');
        }
        const scopes = new Set(rows.map((row) => row.scope));
        if (scopes.size > 1) {
          throw new Error('cannot merge facts from different scopes');
        }
        const scope = rows[0]?.scope === 'long' ? 'long' : 'session';
        const threadId = scope === 'session' ? (rows[0]?.thread_id ?? scopeId.threadId) : undefined;
        const record = await writeFactRow(
          executor,
          scopeId,
          {
            scope,
            text: input.text,
            key: input.key,
            threadId,
            source: 'agent',
          },
          prepared,
        );
        const superseded = await markSuperseded(executor, scopeId, ids, record.id);
        return { record, superseded, not_found: notFound };
      },
      'fact merge',
    );
  }

  async projectForWindow(scopeId: MemoryScopeId, input: SemanticProjectInput): Promise<string> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const rows = await this.visibleQuery(scopeId, session, false)
          .where('scope', 'in', input.scopes)
          .orderBy('updated_at', 'desc')
          .orderBy('importance', 'desc')
          .orderBy('id', 'asc')
          .limit(input.limit)
          .execute();
        const candidates = await this.countVisibleFacts(scopeId, session, input.scopes);
        return await projectFactIndex(executor, scopeId, {
          rows,
          candidates,
          budgetTokens: input.budgetTokens,
          clipChars: input.clipChars ?? 160,
        });
      },
      'fact project window',
    );
  }

  async projectForQuery(scopeId: MemoryScopeId, input: SemanticProjectQueryInput): Promise<string> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const rows = await this.visibleQuery(scopeId, session, false)
          .where('scope', 'in', input.scopes)
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'asc')
          .limit(SCAN_LIMIT)
          .execute();
        if (rows.length === 0) {
          return '';
        }
        const nowMs = Date.now();
        const selected = await selectForQuery(rows, input, nowMs, this.embeddings);
        const candidates = await this.countVisibleFacts(scopeId, session, input.scopes);
        return await projectFactIndex(executor, scopeId, {
          rows: selected,
          candidates,
          budgetTokens: input.budgetTokens,
          clipChars: input.clipChars,
          nowMs,
        });
      },
      'fact project query',
    );
  }

  async removeThreadFacts(orgId: string, threadId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('memory_facts')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .execute();
      },
      'thread facts remove',
    );
  }

  private visibleQuery(scopeId: MemoryScopeId, session: OrgSession, includeInactive: boolean) {
    const base = this.readerOf(scopeId.orgId, session)
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', scopeId.orgId)
      .where('agent_name', '=', scopeId.agentName)
      .where((eb) => visibilityOf(eb, scopeId));
    return includeInactive
      ? base
      : base.where('archived_at', 'is', null).where('superseded_by', 'is', null);
  }

  private async countVisibleFacts(
    scopeId: MemoryScopeId,
    session: OrgSession,
    scopes: SemanticScope[],
  ): Promise<number> {
    const row = await this.visibleQuery(scopeId, session, false)
      .where('scope', 'in', scopes)
      .select(sql<number | string>`count(*)`.as('value'))
      .executeTakeFirstOrThrow();
    return Number(row.value);
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
