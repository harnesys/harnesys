import { describe, expect, test } from 'bun:test';
import type { MemoryScopeId } from 'harnesys';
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

describe('OrgSemanticPort write path', () => {
  test('findNearDuplicates matches same-model vectors and honours exclusions', async () => {
    const { port, provider, close } = setup(new FakeEmbeddings(true));
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        {
          ...vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
          key: 'k8s',
        },
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      const hits = await port.findNearDuplicates(SCOPE, {
        text: 'kubernetes deployment',
        scope: 'long',
        threshold: 0.9,
      });
      expect(hits.map((hit) => hit.id)).toEqual(['fact-1']);
      expect(hits[0]?.similarity).toBeCloseTo(1, 5);
      expect(hits[0]?.firstLine).toBe('kubernetes cluster on bare metal');
      const excludedById = await port.findNearDuplicates(SCOPE, {
        text: 'kubernetes deployment',
        scope: 'long',
        threshold: 0.9,
        excludeIds: ['fact-1'],
      });
      expect(excludedById).toEqual([]);
      const excludedByKey = await port.findNearDuplicates(SCOPE, {
        text: 'kubernetes deployment',
        scope: 'long',
        threshold: 0.9,
        excludeKey: 'k8s',
      });
      expect(excludedByKey).toEqual([]);
    } finally {
      close();
    }
  });

  test('findNearDuplicates is skipped without embeddings', async () => {
    const { port, close } = setup(new FakeEmbeddings(false));
    try {
      const hits = await port.findNearDuplicates(SCOPE, {
        text: 'anything',
        scope: 'long',
        threshold: 0.1,
      });
      expect(hits).toEqual([]);
    } finally {
      close();
    }
  });

  test('importance is persisted on insert, upsert and update', async () => {
    const { port, close } = setup();
    try {
      const created = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'first',
        key: 'topic',
        source: 'agent',
        importance: 9,
      });
      expect(created.importance).toBe(9);
      const listed = await port.list(SCOPE, {});
      expect(listed[0]?.importance).toBe(9);
      const upserted = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'second',
        key: 'topic',
        source: 'agent',
      });
      expect(upserted.importance).toBe(9);
      const updated = await port.update(SCOPE, { id: created.id, text: 'third', importance: 2 });
      expect(updated.importance).toBe(2);
      const after = await port.list(SCOPE, {});
      expect(after[0]?.importance).toBe(2);
    } finally {
      close();
    }
  });

  test('access counters only change when touch options are enabled', async () => {
    const embeddings = new FakeEmbeddings(true);
    const { port, close } = setup(embeddings);
    try {
      const saved = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'kubernetes in prod',
        source: 'agent',
      });
      await port.search(SCOPE, { query: 'kubernetes in prod', topK: 5 });
      await port.get(SCOPE, { id: saved.id });
      await expect(port.list(SCOPE, {})).resolves.toMatchObject([{ accessCount: 0 }]);

      await port.search(SCOPE, { query: 'kubernetes in prod', topK: 5, touchAccess: true });
      await expect(port.list(SCOPE, {})).resolves.toMatchObject([{ accessCount: 1 }]);
      await port.get(SCOPE, { id: saved.id }, { touchAccess: true });
      await expect(port.list(SCOPE, {})).resolves.toMatchObject([{ accessCount: 2 }]);
    } finally {
      close();
    }
  });
});
