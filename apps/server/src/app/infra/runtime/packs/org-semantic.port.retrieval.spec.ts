import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import type { MemoryScopeId, SemanticProjectQueryInput } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import {
  FakeEmbeddings,
  seedFacts,
  setupSemanticPort,
  vecSeed,
} from './org-semantic.port.fixture.ts';

const SCOPE: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-1' };
const QUERY: SemanticProjectQueryInput = {
  query: 'kubernetes deployment',
  scopes: ['long'],
  topK: 5,
  budgetTokens: 10000,
  clipChars: 200,
  halfLifeDays: 30,
};

function setup(embeddings?: FakeEmbeddings) {
  const harness = setupSemanticPort(embeddings);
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

async function retrievalRows(provider: PersistenceProvider): Promise<
  Array<{
    kind: string;
    query_hash: string;
    fact_id: string;
    score: number | null;
    similarity: number | null;
    rank: number;
    shown: number;
    run_id: string | null;
  }>
> {
  return (await provider.openOrg(SCOPE.orgId)).kysely
    .selectFrom('memory_retrievals')
    .selectAll()
    .where('org_id', '=', SCOPE.orgId)
    .execute();
}

describe('OrgSemanticPort retrieval log', () => {
  test('logs project, search and get rows without raw query text', async () => {
    const { port, provider, close } = setup(new FakeEmbeddings(true));
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      await port.projectForQuery(SCOPE, { ...QUERY, retrievalLog: true, runId: 'run-1' });
      await port.search(SCOPE, {
        query: 'kubernetes deployment',
        topK: 5,
        retrievalLog: true,
        runId: 'run-2',
      });
      await port.get(SCOPE, { id: 'fact-1' }, { retrievalLog: true, runId: 'run-3' });
      const rows = await retrievalRows(provider);
      expect(rows).toHaveLength(5);
      const projectRows = rows.filter((row) => row.kind === 'project');
      expect(projectRows).toHaveLength(2);
      expect(projectRows[0]).toMatchObject({
        query_hash: createHash('sha1').update(QUERY.query).digest('hex'),
        run_id: 'run-1',
        shown: 1,
      });
      expect(projectRows.map((row) => row.rank).sort()).toEqual([1, 2]);
      const searchRows = rows.filter((row) => row.kind === 'search');
      expect(searchRows).toHaveLength(2);
      expect(searchRows.every((row) => row.score !== null)).toBe(true);
      const getRows = rows.filter((row) => row.kind === 'get');
      expect(getRows).toEqual([
        expect.objectContaining({ fact_id: 'fact-1', rank: 1, shown: 1, run_id: 'run-3' }),
      ]);
    } finally {
      close();
    }
  });

  test('logs window projections with default clipChars from policy', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        { text: 'x'.repeat(300), scope: 'long', updatedAt: '2026-10-20T00:00:00.000Z' },
      ]);
      const projected = await port.projectForWindow(SCOPE, {
        scopes: ['long'],
        limit: 20,
        budgetTokens: 10000,
        retrievalLog: true,
        runId: 'run-window',
      });
      expect(projected).toContain('x'.repeat(200));
      expect(projected).not.toContain('x'.repeat(201));
      const rows = await retrievalRows(provider);
      expect(rows[0]).toMatchObject({ kind: 'project', run_id: 'run-window', shown: 1 });
    } finally {
      close();
    }
  });
});

describe('OrgSemanticPort search weights and decay', () => {
  test('searchLexicalWeight and searchRelevanceWeight drive ranking', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        {
          text: 'alpha old',
          scope: 'long',
          importance: 1,
          updatedAt: '2020-01-01T00:00:00.000Z',
        },
        {
          text: 'beta fresh',
          scope: 'long',
          importance: 9,
          updatedAt: '2026-10-20T00:00:00.000Z',
        },
      ]);
      const lexicalFirst = await port.search(SCOPE, {
        query: 'alpha',
        topK: 5,
        lexicalWeight: 2,
        relevanceWeight: 0,
      });
      expect(lexicalFirst[0]?.text).toBe('alpha old');
      const relevanceFirst = await port.search(SCOPE, {
        query: 'alpha',
        topK: 5,
        lexicalWeight: 0,
        relevanceWeight: 1,
      });
      expect(relevanceFirst[0]?.text).toBe('beta fresh');
    } finally {
      close();
    }
  });

  test('decayHalfLifeDays changes the contribution of old facts', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        {
          text: 'old fact',
          scope: 'long',
          importance: 5,
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ]);
      const shortDecay = await port.search(SCOPE, {
        query: 'zzz',
        topK: 5,
        lexicalWeight: 0,
        relevanceWeight: 1,
        decayHalfLifeDays: 30,
      });
      const longDecay = await port.search(SCOPE, {
        query: 'zzz',
        topK: 5,
        lexicalWeight: 0,
        relevanceWeight: 1,
        decayHalfLifeDays: 3650,
      });
      expect(longDecay[0]?.score ?? 0).toBeGreaterThan(shortDecay[0]?.score ?? 0);
    } finally {
      close();
    }
  });
});
