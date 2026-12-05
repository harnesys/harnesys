import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticListQuery,
  SemanticMemoryPort,
  SemanticProjectInput,
  SemanticProjectQueryInput,
  SemanticScope,
  SemanticUpdateInput,
  SemanticUpsertInput,
} from 'harnesys';
import { formatFactLine } from 'harnesys';
import type { ExpressionBuilder, Kysely, Selectable, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { orgTransactions } from '../../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../../persistence/persistence-provider.ts';
import type { MemoryFactsTable, OrgDB } from '../../persistence/schema/org-db.ts';
import { selectForQuery, writeEmbedding } from './org-semantic-embedding.ts';
import { toMemoryRecord, toMemorySource } from './org-semantic-rows.ts';

const SCAN_LIMIT = 1000;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type MemoryFactRow = Selectable<MemoryFactsTable>;

export class OrgSemanticPort implements SemanticMemoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly embeddings?: EmbeddingsPort,
  ) {}

  async list(scopeId: MemoryScopeId, query: SemanticListQuery): Promise<MemoryRecord[]> {
    const session = await this.provider.openOrg(scopeId.orgId);
    const base = this.readerOf(scopeId.orgId, session)
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', scopeId.orgId)
      .where('agent_name', '=', scopeId.agentName)
      .where((eb) => visibilityOf(eb, scopeId));
    const filtered = query.scope === undefined ? base : base.where('scope', '=', query.scope);
    const rows = await (query.limit === undefined ? filtered : filtered.limit(query.limit))
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
      .execute();
    return rows.map(toMemoryRecord);
  }

  async upsert(scopeId: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const now = new Date().toISOString();
        if (input.key !== undefined) {
          const existing = await this.findKeyed(
            executor,
            scopeId,
            input.scope,
            input.key,
            input.threadId,
          );
          if (existing !== null) {
            const threadId = input.threadId ?? existing.thread_id;
            await executor
              .updateTable('memory_facts')
              .set({
                text: input.text,
                source: input.source,
                thread_id: threadId,
                updated_at: now,
              })
              .where('id', '=', existing.id)
              .where('org_id', '=', scopeId.orgId)
              .execute();
            const embedding = await writeEmbedding(
              scopeId,
              this.embeddings,
              existing.id,
              input.text,
            );
            return {
              ...toMemoryRecord(existing),
              text: input.text,
              source: input.source,
              threadId: threadId ?? undefined,
              updatedAt: now,
              ...embedding,
            };
          }
        }
        const id = crypto.randomUUID();
        await executor
          .insertInto('memory_facts')
          .values({
            id,
            org_id: scopeId.orgId,
            agent_name: scopeId.agentName,
            scope: input.scope,
            text: input.text,
            key: input.key ?? null,
            thread_id: input.threadId ?? null,
            source: input.source,
            created_at: now,
            updated_at: now,
            last_accessed_at: null,
            superseded_by: null,
            embedding: null,
            embedding_model: null,
            embed_error: null,
          })
          .execute();
        const embedding = await writeEmbedding(scopeId, this.embeddings, id, input.text);
        return {
          id,
          scope: input.scope,
          text: input.text,
          key: input.key,
          createdAt: now,
          updatedAt: now,
          source: input.source,
          threadId: input.threadId,
          ...embedding,
        };
      },
      'fact upsert',
    );
  }

  async update(scopeId: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const row = await this.readerOf(scopeId.orgId, session)
          .selectFrom('memory_facts')
          .selectAll()
          .where('id', '=', input.id)
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .executeTakeFirst();
        if (!row) {
          throw new Error(`memory fact ${input.id} not found for agent ${scopeId.agentName}`);
        }
        const updatedAt = new Date().toISOString();
        await executor
          .updateTable('memory_facts')
          .set({ text: input.text, updated_at: updatedAt })
          .where('id', '=', input.id)
          .where('org_id', '=', scopeId.orgId)
          .execute();
        const embedding = await writeEmbedding(scopeId, this.embeddings, input.id, input.text);
        return { ...toMemoryRecord(row), text: input.text, updatedAt, ...embedding };
      },
      'fact update',
    );
  }

  async projectForWindow(scopeId: MemoryScopeId, input: SemanticProjectInput): Promise<string> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        const session = await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const rows = await this.readerOf(scopeId.orgId, session)
          .selectFrom('memory_facts')
          .selectAll()
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .where('scope', 'in', input.scopes)
          .where((eb) => visibilityOf(eb, scopeId))
          .where('superseded_by', 'is', null)
          .orderBy('updated_at', 'desc')
          .orderBy('importance', 'desc')
          .orderBy('id', 'asc')
          .limit(input.limit)
          .execute();
        const now = new Date().toISOString();
        const lines: string[] = [];
        let spent = 0;
        for (const row of rows) {
          const cost = Math.ceil(row.text.length / 4);
          if (spent + cost > input.budgetTokens) {
            break;
          }
          spent += cost;
          lines.push(row.text);
          await this.touch(executor, row.id, scopeId.orgId, now);
        }
        return lines.join('\n');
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
        const rows = await this.readerOf(scopeId.orgId, session)
          .selectFrom('memory_facts')
          .selectAll()
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .where('scope', 'in', input.scopes)
          .where((eb) => visibilityOf(eb, scopeId))
          .where('superseded_by', 'is', null)
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'asc')
          .limit(SCAN_LIMIT)
          .execute();
        if (rows.length === 0) {
          return '';
        }
        const nowMs = Date.now();
        const selected = await selectForQuery(rows, input, nowMs, this.embeddings);
        const now = new Date(nowMs).toISOString();
        const lines: string[] = [];
        let spent = 0;
        for (const row of selected) {
          const line = formatFactLine(
            { text: row.text, source: toMemorySource(row.source) },
            input.clipChars,
          );
          const cost = Math.ceil(line.length / 4);
          if (spent + cost > input.budgetTokens) {
            break;
          }
          spent += cost;
          lines.push(line);
          await this.touch(executor, row.id, scopeId.orgId, now);
        }
        return lines.join('\n');
      },
      'fact project query',
    );
  }

  async remove(scopeId: MemoryScopeId, id: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      scopeId.orgId,
      async () => {
        await this.provider.openOrg(scopeId.orgId);
        const executor = writeExecutorFor(scopeId.orgId);
        const existing = await executor
          .selectFrom('memory_facts')
          .select('id')
          .where('id', '=', id)
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .executeTakeFirst();
        if (!existing) {
          return false;
        }
        await executor
          .deleteFrom('memory_facts')
          .where('id', '=', id)
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .execute();
        return true;
      },
      'fact remove',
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

  private async findKeyed(
    executor: OrgExecutor,
    scopeId: MemoryScopeId,
    scope: SemanticScope,
    key: string,
    threadId: string | undefined,
  ): Promise<MemoryFactRow | null> {
    const query = executor
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', scopeId.orgId)
      .where('agent_name', '=', scopeId.agentName)
      .where('scope', '=', scope)
      .where('key', '=', key);
    const row = await (scope === 'session'
      ? query.where('thread_id', '=', threadId ?? null)
      : query
    ).executeTakeFirst();
    return row ?? null;
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private async touch(
    executor: OrgExecutor,
    id: string,
    orgId: string,
    now: string,
  ): Promise<void> {
    await executor
      .updateTable('memory_facts')
      .set({ last_accessed_at: now, access_count: sql`access_count + 1` })
      .where('id', '=', id)
      .where('org_id', '=', orgId)
      .execute();
  }
}

type VisibilityBuilder = ExpressionBuilder<OrgDB, 'memory_facts'>;

function visibilityOf(eb: VisibilityBuilder, scopeId: MemoryScopeId) {
  return eb.or([
    eb('scope', '=', 'long'),
    scopeId.threadId === undefined
      ? eb('thread_id', 'is', null)
      : eb('thread_id', '=', scopeId.threadId),
  ]);
}
