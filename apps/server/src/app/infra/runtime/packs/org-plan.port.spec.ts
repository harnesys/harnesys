import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CapabilityScope } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { ThreadPlanStoreAdapter } from '../../thread/thread-plan-store.adapter.ts';
import { OrgPlanPort } from './org-plan.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  threadId: 'thread-1',
  sourceIds: [],
};

const home = mkdtempSync(join(tmpdir(), 'harnesys-plans-'));
const provider = new SqlitePersistenceProvider(createTestLayout(home));

function setup(scope: CapabilityScope = SCOPE) {
  const port = new OrgPlanPort(new ThreadPlanStoreAdapter(provider));
  return { port, scope };
}

beforeAll(() => {
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
});

afterAll(() => {
  unbindOrgTransactions();
  rmSync(home, { recursive: true, force: true });
});

describe('OrgPlanPort', () => {
  test('get returns null when no plan exists', async () => {
    const { port, scope } = setup();
    await expect(port.get(scope)).resolves.toBeNull();
  });

  test('save roundtrips through get', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'ship the feature',
      items: [
        { title: 'design', description: 'write the design' },
        { title: 'build', description: 'implement it', subagentRole: 'coder' },
      ],
    });
    expect(saved.id).not.toBe('');
    expect(saved.status).toBe('draft');
    expect(saved.overview).toBe('ship the feature');
    expect(saved.items.map((item) => item.order)).toEqual([0, 1]);
    expect(saved.items.map((item) => item.status)).toEqual(['pending', 'pending']);
    const loaded = await port.get(scope);
    expect(loaded).toEqual(saved);
  });

  test('save overwrites the thread snapshot in one upsert', async () => {
    const { port, scope } = setup();
    const first = await port.save(scope, {
      overview: 'first',
      items: [{ title: 'one', description: 'first item' }],
    });
    const second = await port.save(scope, {
      overview: 'second',
      items: [{ title: 'two', description: 'second item' }],
    });
    expect(second.id).not.toBe(first.id);
    const loaded = await port.get(scope);
    expect(loaded?.id).toBe(second.id);
    expect(loaded?.overview).toBe('second');
    expect(loaded?.items.map((item) => item.title)).toEqual(['two']);
  });

  test('updateItems without a plan throws', async () => {
    const { port, scope } = setup();
    await expect(
      port.updateItems(scope, {
        planId: 'ghost',
        updates: [{ itemId: 'ghost', status: 'completed' }],
      }),
    ).rejects.toThrow();
  });

  test('updateItems updates status and result note', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'work',
      items: [{ title: 'task', description: 'do it' }],
    });
    const itemId = saved.items[0]?.id ?? '';
    const updated = await port.updateItems(scope, {
      planId: saved.id,
      updates: [{ itemId, status: 'in_progress', resultNote: 'started' }],
    });
    expect(updated.items[0]?.status).toBe('in_progress');
    expect(updated.items[0]?.resultNote).toBe('started');
    expect((await port.get(scope))?.items[0]?.status).toBe('in_progress');
  });

  test('updateItems applies a batch and keeps notes of entries without one', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'work',
      items: [
        { title: 'one', description: 'first item' },
        { title: 'two', description: 'second item' },
      ],
    });
    const first = saved.items[0]?.id ?? '';
    const second = saved.items[1]?.id ?? '';
    await port.updateItems(scope, {
      planId: saved.id,
      updates: [{ itemId: first, status: 'completed', resultNote: 'done' }],
    });
    const updated = await port.updateItems(scope, {
      planId: saved.id,
      updates: [
        { itemId: first, status: 'completed' },
        { itemId: second, status: 'failed', resultNote: 'blocked' },
      ],
    });
    expect(updated.items.map((item) => item.status)).toEqual(['completed', 'failed']);
    expect(updated.items.map((item) => item.resultNote)).toEqual(['done', 'blocked']);
    expect((await port.get(scope))?.items.map((item) => item.status)).toEqual([
      'completed',
      'failed',
    ]);
  });

  test('updateItems with an unknown id writes nothing', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'work',
      items: [{ title: 'task', description: 'do it' }],
    });
    const itemId = saved.items[0]?.id ?? '';
    await expect(
      port.updateItems(scope, {
        planId: saved.id,
        updates: [
          { itemId, status: 'completed' },
          { itemId: 'ghost', status: 'failed' },
        ],
      }),
    ).rejects.toThrow();
    expect((await port.get(scope))?.items[0]?.status).toBe('pending');
  });

  test('replan with ids keeps progress and appends new pending items', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'work',
      items: [
        { title: 'one', description: 'first item' },
        { title: 'two', description: 'second item' },
      ],
    });
    const firstId = saved.items[0]?.id ?? '';
    const secondId = saved.items[1]?.id ?? '';
    await port.updateItems(scope, {
      planId: saved.id,
      updates: [
        { itemId: firstId, status: 'completed', resultNote: 'done' },
        { itemId: secondId, status: 'failed', resultNote: 'blocked' },
      ],
    });
    const replanned = await port.save(scope, {
      overview: 'continued work',
      items: [
        { id: firstId, title: 'one updated', description: 'first item updated' },
        { id: secondId, title: 'two', description: 'second item' },
        { title: 'three', description: 'new item' },
      ],
    });
    expect(replanned.id).not.toBe(saved.id);
    expect(replanned.items.map((item) => item.id)).toEqual([firstId, secondId, expect.any(String)]);
    expect(replanned.items.map((item) => item.status)).toEqual(['completed', 'failed', 'pending']);
    expect(replanned.items.map((item) => item.resultNote)).toEqual(['done', 'blocked', null]);
    expect(replanned.items[0]?.title).toBe('one updated');
    expect(replanned.status).toBe('in_progress');
    expect((await port.get(scope))?.items[0]?.status).toBe('completed');
  });

  test('replan with an unknown or duplicate existing id is rejected', async () => {
    const { port, scope } = setup();
    const saved = await port.save(scope, {
      overview: 'work',
      items: [{ title: 'one', description: 'first item' }],
    });
    const id = saved.items[0]?.id ?? '';
    await expect(
      port.save(scope, {
        overview: 'bad',
        items: [{ id: 'ghost-id', title: 'x', description: 'x' }],
      }),
    ).rejects.toThrow('Unknown plan item id');
    await expect(
      port.save(scope, {
        overview: 'bad',
        items: [
          { id, title: 'one', description: 'one' },
          { id, title: 'again', description: 'again' },
        ],
      }),
    ).rejects.toThrow('Duplicate plan item id');
    expect((await port.get(scope))?.overview).toBe('work');
  });

  test('delete removes the plan', async () => {
    const { port, scope } = setup();
    await port.save(scope, {
      overview: 'work',
      items: [{ title: 'task', description: 'do it' }],
    });
    await expect(port.delete(scope)).resolves.toEqual({ deleted: true });
    await expect(port.get(scope)).resolves.toBeNull();
    await expect(port.delete(scope)).resolves.toEqual({ deleted: false });
  });

  test('two orgs keep separate snapshots', async () => {
    const orgA: CapabilityScope = { ...SCOPE, orgId: 'org-a', threadId: 'thread-a' };
    const orgB: CapabilityScope = { ...SCOPE, orgId: 'org-b', threadId: 'thread-b' };
    const { port } = setup();
    await port.save(orgA, { overview: 'a', items: [{ title: 'a', description: 'a' }] });
    await port.save(orgB, { overview: 'b', items: [{ title: 'b', description: 'b' }] });
    expect((await port.get(orgA))?.overview).toBe('a');
    expect((await port.get(orgB))?.overview).toBe('b');
    await port.delete(orgA);
    expect(await port.get(orgA)).toBeNull();
    expect((await port.get(orgB))?.overview).toBe('b');
  });
});
