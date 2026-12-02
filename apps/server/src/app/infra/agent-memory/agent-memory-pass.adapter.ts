import { Injectable } from '@harnesys/brix';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  MEMORY_RECONCILE_FACTS_LIMIT,
  MEMORY_REFLECT_FACTS_LIMIT,
  type SemanticScope,
} from 'harnesys';
import type {
  AppliedMemoryFact,
  ConsolidationApplyInput,
  ConsolidationSnapshot,
  MemoryFactInsertWrite,
  MemoryFactSnapshot,
  MemoryFactUpdateWrite,
  MemoryFactWrite,
  ReflectionApplyInput,
  ReflectionSnapshot,
} from '../../domain/agent/agent-memory.port.ts';
import {
  AgentMemoryConsolidationPort,
  AgentMemoryReflectionPort,
} from '../../domain/agent/agent-memory.port.ts';
import type { EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { OrgMemoryConsolidationStore } from '../memory/org-memory-consolidation.store.ts';
import { OrgMemoryReflectStore } from '../memory/org-memory-reflect.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../org-sqlite/schema/agent-memory.ts';
import { threadAgentsTable } from '../org-sqlite/schema/threads.ts';
import { storeEmbedding, storeEmbeddingFailure } from '../runtime/packs/org-semantic-index.ts';
import { threadOf } from '../runtime/packs/org-semantic-rows.ts';

type MemoryFactVector = { vector: number[]; model: string } | { error: string };

@Injectable()
export class AgentMemoryPassAdapter
  extends AgentMemoryConsolidationPort
  implements AgentMemoryReflectionPort
{
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly transactions: OrgTransactionPort,
    private readonly embeddings?: EmbeddingsPort,
  ) {
    super();
  }

  threadAgentId(orgId: string, threadId: string): Promise<string | undefined> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) => {
        const member = db
          .select({ agentId: threadAgentsTable.agentId })
          .from(threadAgentsTable)
          .where(eq(threadAgentsTable.threadId, threadId))
          .limit(1)
          .get();
        return member?.agentId;
      }),
    );
  }

  snapshot(orgId: string, agentName: string, threadId: string): Promise<ConsolidationSnapshot> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) => {
        const cursor = new OrgMemoryConsolidationStore(db).find(orgId, agentName, threadId);
        const presentedFacts = db
          .select({
            id: memoryFactsTable.id,
            text: memoryFactsTable.text,
            key: memoryFactsTable.key,
            importance: memoryFactsTable.importance,
          })
          .from(memoryFactsTable)
          .where(
            and(
              eq(memoryFactsTable.orgId, orgId),
              eq(memoryFactsTable.agentName, agentName),
              eq(memoryFactsTable.scope, 'long'),
              isNull(memoryFactsTable.supersededBy),
            ),
          )
          .orderBy(desc(memoryFactsTable.updatedAt))
          .limit(MEMORY_RECONCILE_FACTS_LIMIT)
          .all();
        return {
          ...(cursor === undefined
            ? {}
            : { cursor: { lastRunId: cursor.lastRunId, lastSeq: cursor.lastSeq } }),
          presentedFacts,
        };
      }),
    );
  }

  snapshotReflection(orgId: string, agentName: string): Promise<ReflectionSnapshot> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) => {
        const lastReflectedAt = new OrgMemoryReflectStore(db).find(orgId, agentName);
        return {
          ...(lastReflectedAt === undefined ? {} : { lastReflectedAt }),
          sessionFacts: factRowsOf(db, orgId, agentName, 'session'),
          longFacts: factRowsOf(db, orgId, agentName, 'long'),
        };
      }),
    );
  }

  async apply(input: ConsolidationApplyInput): Promise<AppliedMemoryFact[]> {
    const vectors = await this.vectorsOf(input.facts);
    return this.transactions.runInTransaction(input.orgId, () =>
      withOrgSqlite(this.layout, input.orgId, (db) => {
        const wrote = input.facts.map((fact, index) =>
          writeFact(db, input.orgId, input.agentName, fact, vectors[index]),
        );
        new OrgMemoryConsolidationStore(db).save({
          orgId: input.orgId,
          agentName: input.agentName,
          threadId: input.threadId,
          lastRunId: input.cursor.lastRunId,
          lastSeq: input.cursor.lastSeq,
          updatedAt: input.cursor.updatedAt,
        });
        const afterCommit = input.afterCommit;
        if (afterCommit !== undefined) {
          this.transactions.afterCommit(input.orgId, () => afterCommit(wrote));
        }
        return wrote;
      }),
    );
  }

  async applyReflection(input: ReflectionApplyInput): Promise<AppliedMemoryFact[]> {
    const vectors = await this.vectorsOf(input.facts);
    return this.transactions.runInTransaction(input.orgId, () =>
      withOrgSqlite(this.layout, input.orgId, (db) => {
        const wrote = input.facts.map((fact, index) =>
          writeFact(db, input.orgId, input.agentName, fact, vectors[index]),
        );
        new OrgMemoryReflectStore(db).save(input.orgId, input.agentName, input.reflectedAt);
        const afterCommit = input.afterCommit;
        if (afterCommit !== undefined) {
          this.transactions.afterCommit(input.orgId, () => afterCommit(wrote));
        }
        return wrote;
      }),
    );
  }

  private async vectorsOf(facts: MemoryFactWrite[]): Promise<Array<MemoryFactVector | undefined>> {
    const vectors: Array<MemoryFactVector | undefined> = [];
    for (const fact of facts) {
      vectors.push(await this.vectorOf(fact.text));
    }
    return vectors;
  }

  private async vectorOf(text: string): Promise<MemoryFactVector | undefined> {
    const embeddings = this.embeddings;
    const model =
      embeddings !== undefined && (await embeddings.available())
        ? (await embeddings.resolvedModel?.())?.model
        : undefined;
    if (embeddings === undefined || model === undefined) {
      return undefined;
    }
    try {
      const [vector] = await embeddings.embed([text]);
      if (vector === undefined) {
        return { error: 'no embedding returned' };
      }
      return { vector, model };
    } catch (error) {
      return { error: embeddingErrorMessage(error) };
    }
  }
}

function factRowsOf(
  db: OrgSqliteDb,
  orgId: string,
  agentName: string,
  scope: SemanticScope,
): MemoryFactSnapshot[] {
  return db
    .select({
      id: memoryFactsTable.id,
      text: memoryFactsTable.text,
      key: memoryFactsTable.key,
      importance: memoryFactsTable.importance,
    })
    .from(memoryFactsTable)
    .where(
      and(
        eq(memoryFactsTable.orgId, orgId),
        eq(memoryFactsTable.agentName, agentName),
        eq(memoryFactsTable.scope, scope),
        isNull(memoryFactsTable.supersededBy),
      ),
    )
    .orderBy(desc(memoryFactsTable.updatedAt), asc(memoryFactsTable.id))
    .limit(MEMORY_REFLECT_FACTS_LIMIT)
    .all();
}

function writeFact(
  db: OrgSqliteDb,
  orgId: string,
  agentName: string,
  fact: MemoryFactWrite,
  vector: MemoryFactVector | undefined,
): AppliedMemoryFact {
  if (fact.action === 'update') {
    return updateFact(db, orgId, agentName, fact, vector);
  }
  return upsertFact(db, orgId, agentName, fact, vector);
}

function updateFact(
  db: OrgSqliteDb,
  orgId: string,
  agentName: string,
  fact: MemoryFactUpdateWrite,
  vector: MemoryFactVector | undefined,
): AppliedMemoryFact {
  const row = db
    .select({ id: memoryFactsTable.id })
    .from(memoryFactsTable)
    .where(
      and(
        eq(memoryFactsTable.id, fact.factId),
        eq(memoryFactsTable.orgId, orgId),
        eq(memoryFactsTable.agentName, agentName),
      ),
    )
    .get();
  if (row === undefined) {
    throw new Error(`memory fact ${fact.factId} not found for agent ${agentName}`);
  }
  db.update(memoryFactsTable)
    .set({ text: fact.text, updatedAt: new Date().toISOString() })
    .where(eq(memoryFactsTable.id, fact.factId))
    .run();
  setFactImportance(db, fact.factId, fact.importance);
  writeVector(db, fact.factId, vector);
  return { factId: fact.factId, action: 'updated', text: fact.text };
}

function upsertFact(
  db: OrgSqliteDb,
  orgId: string,
  agentName: string,
  fact: MemoryFactInsertWrite,
  vector: MemoryFactVector | undefined,
): AppliedMemoryFact {
  const now = new Date().toISOString();
  const existing =
    fact.key === undefined ? undefined : findKeyed(db, orgId, agentName, fact.key, fact);
  let factId: string;
  if (existing !== undefined) {
    factId = existing.id;
    db.update(memoryFactsTable)
      .set({
        text: fact.text,
        source: fact.source,
        threadId: fact.threadId ?? existing.threadId,
        updatedAt: now,
      })
      .where(eq(memoryFactsTable.id, factId))
      .run();
  } else {
    factId = crypto.randomUUID();
    db.insert(memoryFactsTable)
      .values({
        id: factId,
        orgId,
        agentName,
        scope: fact.scope,
        text: fact.text,
        key: fact.key ?? null,
        threadId: fact.threadId ?? null,
        source: fact.source,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  setFactImportance(db, factId, fact.importance);
  writeVector(db, factId, vector);
  if (fact.action === 'supersede' && fact.supersedes !== undefined) {
    db.update(memoryFactsTable)
      .set({ supersededBy: factId })
      .where(eq(memoryFactsTable.id, fact.supersedes))
      .run();
  }
  return { factId, action: 'added', text: fact.text };
}

function findKeyed(
  db: OrgSqliteDb,
  orgId: string,
  agentName: string,
  key: string,
  fact: MemoryFactInsertWrite,
) {
  return db
    .select({ id: memoryFactsTable.id, threadId: memoryFactsTable.threadId })
    .from(memoryFactsTable)
    .where(
      and(
        eq(memoryFactsTable.orgId, orgId),
        eq(memoryFactsTable.agentName, agentName),
        eq(memoryFactsTable.scope, fact.scope),
        eq(memoryFactsTable.key, key),
        fact.scope === 'session' ? threadOf(fact.threadId) : undefined,
      ),
    )
    .get();
}

function setFactImportance(db: OrgSqliteDb, id: string, importance: number | undefined): void {
  if (importance === undefined) {
    return;
  }
  db.update(memoryFactsTable).set({ importance }).where(eq(memoryFactsTable.id, id)).run();
}

function writeVector(db: OrgSqliteDb, id: string, vector: MemoryFactVector | undefined): void {
  if (vector === undefined) {
    return;
  }
  if ('error' in vector) {
    storeEmbeddingFailure(db, id, new Error(vector.error));
    return;
  }
  storeEmbedding(db, id, vector.vector, vector.model);
}

function embeddingErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'embedding failed';
}
