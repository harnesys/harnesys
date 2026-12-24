import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { promotionEntryOf } from 'harnesys';
import {
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  Kysely,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import {
  appendPromotionInstructionBlock,
  decidePromotion,
  deletePendingPromotionByFact,
  insertPromotionPending,
  markFactPromoted,
  pendingPromotions,
  promotionCandidates,
} from './org-memory-promotion.store.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const STAMP = '2026-10-24T00:00:00.000Z';

class PromotionRaceState {
  instructions: string;
  private readonly competingBlock: string;
  private updates = 0;

  constructor(instructions: string, competingBlock: string) {
    this.instructions = instructions;
    this.competingBlock = competingBlock;
  }

  apply(query: CompiledQuery): QueryResult<{ instructions: string }> {
    if (query.sql.trimStart().startsWith('select')) {
      return { rows: [{ instructions: this.instructions }] };
    }
    this.updates += 1;
    if (this.updates === 1) {
      this.instructions = `${this.instructions}\n\n${this.competingBlock}`;
      return { rows: [], numAffectedRows: 0n };
    }
    this.instructions = String(query.parameters[0]);
    return { rows: [], numAffectedRows: 1n };
  }
}

class PromotionRaceConnection implements DatabaseConnection {
  constructor(private readonly state: PromotionRaceState) {}

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    return this.state.apply(query) as QueryResult<R>;
  }

  streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('stream is not used');
  }
}

class PromotionRaceDriver implements Driver {
  private readonly connection: PromotionRaceConnection;

  constructor(state: PromotionRaceState) {
    this.connection = new PromotionRaceConnection(state);
  }

  async init(): Promise<void> {}
  async acquireConnection(): Promise<DatabaseConnection> {
    return this.connection;
  }
  async beginTransaction(): Promise<void> {}
  async commitTransaction(): Promise<void> {}
  async rollbackTransaction(): Promise<void> {}
  async releaseConnection(): Promise<void> {}
  async destroy(): Promise<void> {}
}

class PromotionRaceDialect implements Dialect {
  constructor(private readonly state: PromotionRaceState) {}

  createDriver(): Driver {
    return new PromotionRaceDriver(this.state);
  }
  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  }
  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  }
  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  }
}

async function seedFact(session: SqliteOrgSession, id: string, text: string): Promise<void> {
  await session.kysely
    .insertInto('memory_facts')
    .values({
      id,
      org_id: ORG_ID,
      agent_name: AGENT_NAME,
      scope: 'long',
      text,
      key: null,
      thread_id: null,
      source: 'agent',
      created_at: STAMP,
      updated_at: STAMP,
      importance: 5,
      last_accessed_at: null,
      superseded_by: null,
      archived_at: null,
      embedding: null,
      embedding_model: null,
      embed_error: null,
    })
    .execute();
}

function insertPending(
  session: SqliteOrgSession,
  id: string,
  factId: string,
  createdAt: string,
): Promise<void> {
  return insertPromotionPending(session.kysely, {
    id,
    orgId: ORG_ID,
    agentName: AGENT_NAME,
    factId,
    createdAt,
  });
}

describe('memory promotions', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    session = harness.sessionOf(ORG_ID);
    await seedFact(session, 'fact-1', 'Ships deploys on Tuesdays.');
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: ORG_ID,
        id: 'agent-1',
        name: AGENT_NAME,
        role: 'worker',
        instructions: 'Base instructions.',
        created_at: STAMP,
        updated_at: STAMP,
      })
      .execute();
  });

  afterEach(() => {
    harness.dispose();
  });

  test('insertPending duplicate fact does not create a second pending row', async () => {
    await insertPending(session, 'promo-1', 'fact-1', '2026-10-24T01:00:00.000Z');
    await insertPending(session, 'promo-2', 'fact-1', '2026-10-24T01:00:00.000Z');
    const pending = await pendingPromotions(session.kysely, ORG_ID, AGENT_NAME);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe('promo-1');
    expect(pending[0]?.factId).toBe('fact-1');
    expect(pending[0]?.text).toBe('Ships deploys on Tuesdays.');
  });

  test('decidePromotion stores the instruction block and markFactPromoted stamps the fact', async () => {
    await insertPending(session, 'promo-1', 'fact-1', '2026-10-24T01:00:00.000Z');
    const block = promotionEntryOf({
      id: 'promo-1',
      date: '2026-10-24',
      text: 'Ships deploys on Tuesdays.',
    });
    expect(
      await decidePromotion(session.kysely, {
        orgId: ORG_ID,
        id: 'promo-1',
        status: 'approved',
        decidedAt: STAMP,
        decidedBy: 'user',
        instructionBlock: block,
      }),
    ).toBe(true);
    const promotion = await session.kysely
      .selectFrom('memory_promotions')
      .select(['status', 'instruction_block'])
      .where('id', '=', 'promo-1')
      .executeTakeFirstOrThrow();
    expect(promotion).toEqual({ status: 'approved', instruction_block: block });

    await markFactPromoted(session.kysely, ORG_ID, AGENT_NAME, 'fact-1', STAMP);
    const fact = await session.kysely
      .selectFrom('memory_facts')
      .select('promoted_at')
      .where('id', '=', 'fact-1')
      .executeTakeFirstOrThrow();
    expect(fact.promoted_at).toBe(STAMP);
  });

  test('deletePendingByFact removes only that fact pending rows', async () => {
    await seedFact(session, 'fact-2', 'Prefers short pull requests.');
    await insertPending(session, 'promo-1', 'fact-1', '2026-10-24T01:00:00.000Z');
    await insertPending(session, 'promo-2', 'fact-2', '2026-10-24T02:00:00.000Z');
    await deletePendingPromotionByFact(session.kysely, ORG_ID, AGENT_NAME, 'fact-1');
    const pending = await pendingPromotions(session.kysely, ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.id)).toEqual(['promo-2']);
  });

  test('appendInstructionBlock appends once and repeats as no-op', async () => {
    const block = promotionEntryOf({
      id: 'promo-1',
      date: '2026-10-24',
      text: 'Ships deploys on Tuesdays.',
    });
    expect(await appendPromotionInstructionBlock(session.kysely, ORG_ID, AGENT_NAME, block)).toBe(
      true,
    );
    const appended = await session.kysely
      .selectFrom('agents')
      .select('instructions')
      .where('org_id', '=', ORG_ID)
      .executeTakeFirstOrThrow();
    expect(appended.instructions).toBe(`Base instructions.\n\n${block}`);
    expect(await appendPromotionInstructionBlock(session.kysely, ORG_ID, AGENT_NAME, block)).toBe(
      false,
    );
  });

  test('retries the conditional update when a concurrent approval wins the row', async () => {
    const state = new PromotionRaceState('Base instructions.', 'Concurrent promotion block');
    const executor = new Kysely<OrgDB>({ dialect: new PromotionRaceDialect(state) });
    try {
      const approving = promotionEntryOf({
        id: 'promo-2',
        date: '2026-10-25',
        text: 'Prefers short pull requests.',
      });
      const appended = await appendPromotionInstructionBlock(
        executor,
        ORG_ID,
        AGENT_NAME,
        approving,
      );
      expect(appended).toBe(true);
      expect(state.instructions).toContain('Concurrent promotion block');
      expect(state.instructions).toContain(approving);
    } finally {
      await executor.destroy();
    }
  });

  test('appends blocks for two different promotion ids', async () => {
    const first = promotionEntryOf({
      id: 'promo-1',
      date: '2026-10-24',
      text: 'Ships deploys on Tuesdays.',
    });
    const second = promotionEntryOf({
      id: 'promo-2',
      date: '2026-10-25',
      text: 'Prefers short pull requests.',
    });
    expect(await appendPromotionInstructionBlock(session.kysely, ORG_ID, AGENT_NAME, first)).toBe(
      true,
    );
    expect(await appendPromotionInstructionBlock(session.kysely, ORG_ID, AGENT_NAME, second)).toBe(
      true,
    );
    const appended = await session.kysely
      .selectFrom('agents')
      .select('instructions')
      .where('org_id', '=', ORG_ID)
      .executeTakeFirstOrThrow();
    expect(appended.instructions).toBe(`Base instructions.\n\n${first}\n\n${second}`);
  });

  test('promotionCandidates honours the policy limit', async () => {
    for (let index = 0; index < 3; index += 1) {
      await session.kysely
        .insertInto('memory_facts')
        .values({
          id: `cand-${String(index)}`,
          org_id: ORG_ID,
          agent_name: AGENT_NAME,
          scope: 'long',
          text: `candidate ${String(index)}`,
          key: null,
          thread_id: null,
          source: 'agent',
          created_at: STAMP,
          updated_at: STAMP,
          importance: 9,
          last_accessed_at: null,
          superseded_by: null,
          archived_at: null,
          embedding: null,
          embedding_model: null,
          embed_error: null,
        })
        .execute();
    }
    expect(await promotionCandidates(session.kysely, ORG_ID, AGENT_NAME, 8, 2)).toHaveLength(2);
    expect(await promotionCandidates(session.kysely, ORG_ID, AGENT_NAME, 8)).toHaveLength(3);
  });
});
