import { describe, expect, test } from 'bun:test';
import type { MemoryScopeId } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { FakeEmbeddings, setupSemanticPort } from './org-semantic.port.fixture.ts';

const SCOPE: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-1' };

function setup() {
  const harness = setupSemanticPort(new FakeEmbeddings(true));
  bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
  return {
    port: harness.port,
    provider: harness.provider,
    close: () => {
      unbindOrgTransactions();
      harness.close();
    },
  };
}

describe('OrgSemanticPort promoted facts', () => {
  test('promoted facts stay out of list, search and projection until the key is rewritten', async () => {
    const { port, provider, close } = setup();
    try {
      const saved = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'kubernetes deploy runs on Tuesdays',
        key: 'deploy-topic',
        source: 'agent',
      });
      const session = await provider.openOrg(SCOPE.orgId);
      const promotedAt = '2026-12-01T00:00:00.000Z';
      await session.kysely
        .updateTable('memory_facts')
        .set({ promoted_at: promotedAt })
        .where('id', '=', saved.id)
        .execute();
      await session.kysely
        .insertInto('memory_promotions')
        .values({
          id: 'promo-legacy',
          org_id: SCOPE.orgId,
          agent_name: SCOPE.agentName,
          fact_id: saved.id,
          status: 'approved',
          instruction_block: '- [2026-12-01] kubernetes deploy runs on Tuesdays',
          created_at: promotedAt,
          decided_at: promotedAt,
          decided_by: 'user',
        })
        .execute();

      expect(await port.list(SCOPE, {})).toEqual([]);
      const archivedList = await port.list(SCOPE, { includeArchived: true });
      expect(archivedList.map((row) => row.id)).toEqual([saved.id]);
      expect(archivedList[0]?.promotedAt).toBe(promotedAt);
      expect(await port.get(SCOPE, { id: saved.id })).not.toBeNull();
      expect((await port.get(SCOPE, { id: 'promo-legacy' }))?.id).toBe(saved.id);
      expect(await port.search(SCOPE, { query: 'kubernetes', topK: 5 })).toEqual([]);
      expect(
        await port.projectForWindow(SCOPE, {
          scopes: ['long'],
          limit: 20,
          budgetTokens: 10000,
        }),
      ).not.toContain('kubernetes deploy runs on Tuesdays');

      const rewritten = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'kubernetes deploy runs on Wednesdays',
        key: 'deploy-topic',
        source: 'agent',
      });
      expect(rewritten.id).toBe(saved.id);
      const row = await session.kysely
        .selectFrom('memory_facts')
        .select('promoted_at')
        .where('id', '=', saved.id)
        .executeTakeFirstOrThrow();
      expect(row.promoted_at).toBeNull();
      expect((await port.list(SCOPE, { scope: 'long' })).map((entry) => entry.text)).toEqual([
        'kubernetes deploy runs on Wednesdays',
      ]);
    } finally {
      close();
    }
  });
});
