import { describe, expect, test } from 'bun:test';
import type { MemoryScopeId, SemanticProjectQueryInput } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import {
  FakeEmbeddings,
  seedFacts,
  setupSemanticPort,
  vecSeed,
} from './org-semantic.port.fixture.ts';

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

const QUERY: SemanticProjectQueryInput = {
  query: 'kubernetes deployment',
  scopes: ['long'],
  topK: 2,
  budgetTokens: 10000,
  clipChars: 200,
  halfLifeDays: 30,
};

describe('OrgSemanticPort relevance thresholds', () => {
  test('projectForQuery threshold rejects everything when minScore is too high', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      const projected = await port.projectForQuery(SCOPE, {
        ...QUERY,
        query: 'unrelated words',
        minScore: 0.5,
      });
      expect(projected).toBe('');
    } finally {
      close();
    }
  });

  test('projectForQuery topRatio keeps only hits close to the best match', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      const projected = await port.projectForQuery(SCOPE, { ...QUERY, topK: 2, topRatio: 0.5 });
      expect(projected).toContain('kubernetes cluster');
      expect(projected).not.toContain('postgres by default');
    } finally {
      close();
    }
  });

  test('projectForQuery backfillHot controls rows without vectors', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        { text: 'fresh note without vector', scope: 'long', updatedAt: '2026-10-20T00:00:00.000Z' },
      ]);
      const withBackfill = await port.projectForQuery(SCOPE, {
        ...QUERY,
        topK: 2,
        backfillHot: true,
      });
      expect(withBackfill).toContain('fresh note without vector');
      const withoutBackfill = await port.projectForQuery(SCOPE, {
        ...QUERY,
        topK: 2,
        backfillHot: false,
      });
      expect(withoutBackfill).toContain('kubernetes cluster');
      expect(withoutBackfill).not.toContain('fresh note without vector');
    } finally {
      close();
    }
  });

  test('search returns score and similarity and applies minScore', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      const hits = await port.search(SCOPE, {
        query: 'kubernetes deployment',
        topK: 5,
        minScore: 0.5,
      });
      expect(hits.map((hit) => hit.text)).toEqual(['kubernetes cluster on bare metal']);
      expect(hits[0]?.score).toBeGreaterThan(0);
      expect(hits[0]?.similarity).toBeCloseTo(1, 5);
      const none = await port.search(SCOPE, {
        query: 'unrelated words',
        topK: 5,
        minScore: 0.5,
      });
      expect(none).toEqual([]);
    } finally {
      close();
    }
  });
});
