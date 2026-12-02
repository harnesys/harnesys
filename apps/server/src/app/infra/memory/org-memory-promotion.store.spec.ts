import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { promotionEntryOf } from 'harnesys';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import {
  appendPromotionInstructionBlock,
  deletePendingPromotionByFact,
  insertPromotionPending,
  pendingPromotions,
} from './org-memory-promotion.store.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const STAMP = '2026-10-24T00:00:00.000Z';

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
        model: 'model-1',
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
});
