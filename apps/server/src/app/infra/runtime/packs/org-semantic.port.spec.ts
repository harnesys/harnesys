import { describe, expect, test } from 'bun:test';
import type { MemoryScopeId, SemanticProjectInput, SemanticProjectQueryInput } from 'harnesys';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import {
  bindOrgTransactions,
  orgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import {
  FakeEmbeddings,
  seedFacts,
  setupSemanticPort,
  vecSeed,
} from './org-semantic.port.fixture.ts';

const SCOPE: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-1' };

function setup(embeddings?: EmbeddingsPort) {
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

const OTHER_THREAD: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-2' };

const WINDOW_INPUT: SemanticProjectInput = {
  scopes: ['session', 'long'],
  limit: 20,
  budgetTokens: 10000,
};

const QUERY: SemanticProjectQueryInput = {
  query: 'kubernetes deployment',
  scopes: ['long'],
  topK: 2,
  budgetTokens: 10000,
  clipChars: 200,
  halfLifeDays: 30,
};

describe('OrgSemanticPort', () => {
  test('upsert list update remove roundtrip', async () => {
    const { port, close } = setup();
    try {
      const saved = await port.upsert(SCOPE, {
        scope: 'session',
        text: 'user prefers tabs',
        key: 'pref',
        threadId: SCOPE.threadId,
        source: 'agent',
      });
      expect(saved.id).not.toBe('');
      expect(saved.scope).toBe('session');
      expect(saved.text).toBe('user prefers tabs');
      expect(saved.key).toBe('pref');
      expect(saved.threadId).toBe('thread-1');
      expect(saved.source).toBe('agent');
      const listed = await port.list(SCOPE, { scope: 'session' });
      expect(listed.map((row) => row.id)).toEqual([saved.id]);
      const updated = await port.update(SCOPE, { id: saved.id, text: 'user prefers spaces' });
      expect(updated.id).toBe(saved.id);
      expect(updated.text).toBe('user prefers spaces');
      await port.remove(SCOPE, { id: saved.id });
      await expect(port.list(SCOPE, {})).resolves.toEqual([]);
    } finally {
      close();
    }
  });

  test('upsert with the same key updates within scope', async () => {
    const { port, close } = setup();
    try {
      const first = await port.upsert(SCOPE, {
        scope: 'long',
        text: 'mission one',
        key: 'mission',
        source: 'agent',
      });
      const second = await port.upsert(OTHER_THREAD, {
        scope: 'long',
        text: 'mission two',
        key: 'mission',
        source: 'human',
      });
      expect(second.id).toBe(first.id);
      expect(second.text).toBe('mission two');
      expect(second.source).toBe('human');
      await expect(port.list(OTHER_THREAD, { scope: 'long' })).resolves.toEqual([second]);
    } finally {
      close();
    }
  });

  test('long facts are durable across threads and session facts are thread-bound', async () => {
    const { port, close } = setup();
    try {
      await port.upsert(SCOPE, {
        scope: 'long',
        text: 'team ships fridays',
        key: 'norm',
        source: 'agent',
      });
      await port.upsert(SCOPE, {
        scope: 'session',
        text: 'thread mood',
        key: 'mood',
        threadId: SCOPE.threadId,
        source: 'agent',
      });
      const fromOther = await port.list(OTHER_THREAD, {});
      expect(fromOther.map((row) => row.text)).toEqual(['team ships fridays']);
      const fromOwn = await port.list(SCOPE, {});
      expect(fromOwn.length).toBe(2);
    } finally {
      close();
    }
  });

  test('session upsert keys stay per thread', async () => {
    const { port, close } = setup();
    try {
      const first = await port.upsert(SCOPE, {
        scope: 'session',
        text: 'mood a',
        key: 'mood',
        threadId: SCOPE.threadId,
        source: 'agent',
      });
      const second = await port.upsert(OTHER_THREAD, {
        scope: 'session',
        text: 'mood b',
        key: 'mood',
        threadId: OTHER_THREAD.threadId,
        source: 'agent',
      });
      expect(second.id).not.toBe(first.id);
    } finally {
      close();
    }
  });

  test('update of a missing fact throws', async () => {
    const { port, close } = setup();
    try {
      await expect(port.update(SCOPE, { id: 'ghost', text: 'x' })).rejects.toThrow();
    } finally {
      close();
    }
  });

  test('list applies the query limit', async () => {
    const { port, close } = setup();
    try {
      await port.upsert(SCOPE, { scope: 'long', text: 'fact one', source: 'agent' });
      await port.upsert(SCOPE, { scope: 'long', text: 'fact two', source: 'agent' });
      await port.upsert(SCOPE, { scope: 'long', text: 'fact three', source: 'agent' });
      const limited = await port.list(SCOPE, { limit: 2 });
      expect(limited.length).toBe(2);
      const all = await port.list(SCOPE, {});
      expect(all.length).toBe(3);
    } finally {
      close();
    }
  });

  test('projectForWindow selects long and own session, hides superseded, fits budget', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        { text: 'alpha beta', scope: 'long', importance: 9, updatedAt: '2026-01-05T00:00:00.000Z' },
        {
          text: 'gamma delta epsilon zeta eta theta',
          scope: 'session',
          thread_id: SCOPE.threadId,
          updatedAt: '2026-01-04T00:00:00.000Z',
        },
        {
          text: 'foreign thread mood',
          scope: 'session',
          thread_id: OTHER_THREAD.threadId,
          updatedAt: '2026-01-03T00:00:00.000Z',
        },
        {
          text: 'superseded fact',
          scope: 'long',
          superseded_by: 'newer-fact',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          text: 'low value fact',
          scope: 'long',
          importance: 1,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ]);
      const projected = await port.projectForWindow(SCOPE, WINDOW_INPUT);
      expect(projected).toContain('alpha beta');
      expect(projected).toContain('gamma delta epsilon zeta eta theta');
      expect(projected).not.toContain('foreign thread mood');
      expect(projected).not.toContain('superseded fact');
      const tight = await port.projectForWindow(SCOPE, { ...WINDOW_INPUT, budgetTokens: 3 });
      expect(tight).toBe('');
    } finally {
      close();
    }
  });

  test('projectForWindow touches access counters only when touchAccess is true', async () => {
    const { port, provider, close } = setup();
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        { text: 'alpha beta', scope: 'long', importance: 9, updatedAt: '2026-01-05T00:00:00.000Z' },
        {
          text: 'gamma delta epsilon zeta eta theta',
          scope: 'session',
          thread_id: SCOPE.threadId,
          updatedAt: '2026-01-04T00:00:00.000Z',
        },
        {
          text: 'superseded fact',
          scope: 'long',
          superseded_by: 'newer-fact',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ]);
      await port.projectForWindow(SCOPE, WINDOW_INPUT);
      const projected = await port.list(SCOPE, { includeArchived: true });
      expect(projected.every((row) => row.accessCount === 0)).toBe(true);
      await port.projectForWindow(SCOPE, { ...WINDOW_INPUT, touchAccess: true });
      const listed = await port.list(SCOPE, { includeArchived: true });
      const byText = new Map(listed.map((row) => [row.text, row]));
      expect(byText.get('alpha beta')?.accessCount).toBe(1);
      expect(byText.get('alpha beta')?.lastAccessedAt).not.toBeNull();
      expect(byText.get('gamma delta epsilon zeta eta theta')?.accessCount).toBe(1);
      expect(byText.get('gamma delta epsilon zeta eta theta')?.lastAccessedAt).not.toBeNull();
      expect(byText.get('superseded fact')?.accessCount).toBe(0);
    } finally {
      close();
    }
  });

  test('upsert with embeddings writes decodable blob and embedding model', async () => {
    const embeddings = new FakeEmbeddings(true);
    const { port, provider, close } = setup(embeddings);
    try {
      await port.upsert(SCOPE, { scope: 'long', text: 'kubernetes in prod', source: 'agent' });
      expect(embeddings.embedCalls).toBe(1);
      const row = await (await provider.openOrg(SCOPE.orgId)).kysely
        .selectFrom('memory_facts')
        .selectAll()
        .executeTakeFirst();
      expect(row?.embedding_model).toBe('fake-embed');
      expect(decodeEmbedding(row?.embedding)).toEqual([1, 0, 0]);
    } finally {
      close();
    }
  });

  test('upsert releases org transaction while embedding is pending', async () => {
    let releaseEmbed: () => void = () => {};
    let markEmbedStarted: () => void = () => {};
    const embedGate = new Promise<void>((resolve) => {
      releaseEmbed = resolve;
    });
    const embedStarted = new Promise<void>((resolve) => {
      markEmbedStarted = resolve;
    });
    const embeddings: EmbeddingsPort = {
      available: () => Promise.resolve(true),
      resolvedModel: () => Promise.resolve({ provider: 'fake', model: 'fake-embed' }),
      configuredModelRef: () => ({ provider: 'fake', model: 'fake-embed' }),
      async embed(texts) {
        markEmbedStarted();
        await embedGate;
        return texts.map(() => [1, 0, 0]);
      },
    };
    const { port, close } = setup(embeddings);
    try {
      const pending = port.upsert(SCOPE, { scope: 'long', text: 'slow fact', source: 'agent' });
      await embedStarted;
      const concurrent = orgTransactions().runInTransaction(SCOPE.orgId, async () => 'ok');
      const outcome = await Promise.race([
        concurrent.then(() => 'free'),
        new Promise<string>((resolve) => setTimeout(() => resolve('blocked'), 100)),
      ]);
      releaseEmbed();
      const [saved] = await Promise.all([pending, concurrent]);
      expect(outcome).toBe('free');
      expect(saved.embeddingModel).toBe('fake-embed');
    } finally {
      releaseEmbed();
      close();
    }
  });

  test('projectForQuery ranks vector match above fresh irrelevant fact', async () => {
    const { port, provider, close } = setup(new FakeEmbeddings(true));
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        vecSeed('kubernetes cluster on bare metal', '2026-01-01T00:00:00.000Z', [1, 0, 0]),
        vecSeed('postgres by default', '2026-10-20T00:00:00.000Z', [0, 1, 0]),
      ]);
      const projected = await port.projectForQuery(SCOPE, QUERY);
      expect(projected.indexOf('kubernetes cluster')).toBeGreaterThanOrEqual(0);
      expect(projected.indexOf('kubernetes cluster')).toBeLessThan(
        projected.indexOf('postgres by default'),
      );
    } finally {
      close();
    }
  });

  test('projectForQuery without embeddings keeps hot order and skips embed calls', async () => {
    const embeddings = new FakeEmbeddings(false);
    const { port, provider, close } = setup(embeddings);
    try {
      await seedFacts(provider, SCOPE.orgId, SCOPE.agentName, [
        { text: 'old note', scope: 'long', updatedAt: '2026-01-01T00:00:00.000Z' },
        { text: 'fresh note', scope: 'long', updatedAt: '2026-10-20T00:00:00.000Z' },
      ]);
      const projected = await port.projectForQuery(SCOPE, QUERY);
      expect(embeddings.embedCalls).toBe(0);
      expect(projected.indexOf('fresh note')).toBeLessThan(projected.indexOf('old note'));
      const rows = await (await provider.openOrg(SCOPE.orgId)).kysely
        .selectFrom('memory_facts')
        .selectAll()
        .execute();
      expect(rows.every((row) => row.embedding === null && row.embedding_model === null)).toBe(
        true,
      );
    } finally {
      close();
    }
  });
});
