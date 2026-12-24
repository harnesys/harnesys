import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { WorkflowRunConflictException } from '../../../../domain/workflow/run/workflow-run.errors.ts';
import {
  createSqliteWorkflowRuntimeStore,
  makeRunRecord,
  type SqliteWorkflowRuntimeStore,
  seedPublishedWorkflow,
} from './workflow-runtime.sql.test-fixtures.ts';

let store: SqliteWorkflowRuntimeStore;
let workflowId = '';
let versionId = '';
const NOW = '2026-01-02T03:04:05.000Z';

beforeEach(async () => {
  store = createSqliteWorkflowRuntimeStore();
  const seeded = await seedPublishedWorkflow(store, store.orgId, 'SQL Run Test');
  workflowId = seeded.workflowId;
  versionId = seeded.versionId;
});

afterEach(() => {
  store.close();
});

function makeRun(overrides: Parameters<typeof makeRunRecord>[3] = {}) {
  return makeRunRecord(store.orgId, workflowId, versionId, overrides);
}

describe('workflow SQL repositories on SQLite', () => {
  test('runs persist usage, names, idempotency and list pages', async () => {
    const run = makeRun({
      idempotencyKey: 'run-idem-1',
      budget: { maxSteps: 4, onExhaustion: 'error' },
      usage: {
        usd: 1.25,
        tokens: 30,
        steps: 2,
        agentCalls: 1,
        cacheReadTokens: 4,
        cacheWriteTokens: 5,
      },
      waitingReason: 'waiting for human',
    });
    const inserted = await store.runs.insert(run);
    expect(inserted.id).toBe(run.id);
    const found = await store.runs.find(store.orgId, run.id);
    expect(found).toMatchObject({
      id: run.id,
      definitionName: 'SQL Run Test',
      versionNumber: 1,
      budget: { maxSteps: 4, onExhaustion: 'error' },
      usage: run.usage,
      waitingReason: 'waiting for human',
    });
    expect((await store.runs.findByIdempotencyKey(store.orgId, 'run-idem-1'))?.id).toBe(run.id);
    await expect(store.runs.insert({ ...run, id: crypto.randomUUID() })).rejects.toBeInstanceOf(
      WorkflowRunConflictException,
    );

    const updated = await store.runs.update(store.orgId, run.id, {
      status: 'running',
      startedAt: NOW,
      outcome: null,
      outputs: { ok: true },
      error: { code: 'agent_failed', message: 'bad' },
      errorCode: 'agent_failed',
      stopReason: 'step-error',
    });
    expect(updated).toMatchObject({
      status: 'running',
      outputs: { ok: true },
      errorCode: 'agent_failed',
      stopReason: 'step-error',
      definitionName: 'SQL Run Test',
    });
    const second = await store.runs.insert(
      makeRun({
        createdAt: '2026-01-03T00:00:00.000Z',
        parentRunId: run.id,
        parentStepPath: 'root/agent:work',
      }),
    );
    const page = await store.runs.list(store.orgId, { limit: 1 });
    expect(page.items.map((item) => item.id)).toEqual([second.id]);
    expect(page.nextCursor).not.toBeNull();
    const next = await store.runs.list(store.orgId, {
      limit: 1,
      cursor: page.nextCursor ?? undefined,
    });
    expect(next.items.map((item) => item.id)).toEqual([run.id]);
    expect((await store.runs.listChildRuns(store.orgId, run.id)).map((item) => item.id)).toEqual([
      second.id,
    ]);
    expect((await store.runs.listRecoverable(store.orgId)).map((item) => item.id)).toEqual([
      run.id,
      second.id,
    ]);

    const paused = await store.runs.insert(
      makeRun({
        createdAt: '2026-01-04T00:00:00.000Z',
        status: 'paused',
        waitingReason: 'wait:root/wait:pause',
        leaseOwner: 'worker-paused',
        leaseExpiresAt: '2026-01-02T03:05:05.000Z',
        leaseEpoch: 1,
      }),
    );
    expect((await store.runs.listRecoverable(store.orgId)).map((item) => item.id)).toEqual([
      run.id,
      second.id,
    ]);
    expect(
      await store.runs.claimLease({
        orgId: store.orgId,
        runId: paused.id,
        owner: 'worker-a',
        now: '2026-01-05T00:00:00.000Z',
        expiresAt: '2026-01-05T00:01:00.000Z',
      }),
    ).toEqual({ claimed: false, leaseEpoch: 1 });
    expect(
      await store.runs.updateLeased({
        orgId: store.orgId,
        runId: paused.id,
        owner: 'worker-paused',
        epoch: 1,
        patch: { status: 'completed', outcome: 'completed', waitingReason: null },
        now: '2026-01-05T00:00:00.000Z',
      }),
    ).toBeUndefined();
    expect(await store.runs.find(store.orgId, paused.id)).toMatchObject({
      status: 'paused',
      waitingReason: 'wait:root/wait:pause',
    });
  });

  test('terminal runs reject leased updates and lease renewals', async () => {
    const run = await store.runs.insert(makeRun());
    const claimed = await store.runs.claimLease({
      orgId: store.orgId,
      runId: run.id,
      owner: 'worker-a',
      now: NOW,
      expiresAt: '2026-01-02T03:05:05.000Z',
    });
    expect(claimed).toEqual({ claimed: true, leaseEpoch: 1 });
    await store.runs.update(store.orgId, run.id, {
      status: 'cancelled',
      outcome: 'cancelled',
      stopReason: 'user-cancel',
      settledAt: NOW,
    });
    expect(
      await store.runs.renewLease({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 1,
        expiresAt: '2026-01-02T03:06:00.000Z',
      }),
    ).toBe(false);
    expect(
      await store.runs.updateLeased({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 1,
        patch: { status: 'completed', outcome: 'completed', settledAt: NOW },
        now: NOW,
      }),
    ).toBeUndefined();
    expect(await store.runs.find(store.orgId, run.id)).toMatchObject({
      status: 'cancelled',
      outcome: 'cancelled',
      stopReason: 'user-cancel',
    });
  });

  test('archived runs persist archivedAt and are hidden unless includeArchived', async () => {
    const active = await store.runs.insert(makeRun());
    const archived = await store.runs.insert(
      makeRun({ createdAt: '2026-01-03T00:00:00.000Z', archivedAt: NOW }),
    );
    expect((await store.runs.find(store.orgId, archived.id))?.archivedAt).toBe(NOW);
    const defaultPage = await store.runs.list(store.orgId, { limit: 50 });
    expect(defaultPage.items.map((item) => item.id)).toEqual([active.id]);
    const allPage = await store.runs.list(store.orgId, {
      limit: 50,
      includeArchived: true,
    });
    expect(allPage.items.map((item) => item.id).sort()).toEqual([active.id, archived.id].sort());
    expect(
      (await store.runs.listByDefinition(store.orgId, workflowId)).map((item) => item.id).sort(),
    ).toEqual([active.id, archived.id].sort());

    const cleared = await store.runs.update(store.orgId, archived.id, { archivedAt: null });
    expect(cleared?.archivedAt).toBeNull();
    expect(
      (await store.runs.list(store.orgId, { limit: 50 })).items.map((item) => item.id).sort(),
    ).toEqual([active.id, archived.id].sort());
  });

  test('run leases are claimed atomically and released only by the matching owner', async () => {
    const run = await store.runs.insert(makeRun());
    const claimed = await store.runs.claimLease({
      orgId: store.orgId,
      runId: run.id,
      owner: 'worker-a',
      now: NOW,
      expiresAt: '2026-01-02T03:05:05.000Z',
    });
    expect(claimed).toEqual({ claimed: true, leaseEpoch: 1 });
    const stolen = await store.runs.claimLease({
      orgId: store.orgId,
      runId: run.id,
      owner: 'worker-b',
      now: NOW,
      expiresAt: '2026-01-02T03:10:00.000Z',
    });
    expect(stolen).toEqual({ claimed: false, leaseEpoch: 1 });
    expect(
      await store.runs.renewLease({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 1,
        expiresAt: '2026-01-02T03:06:00.000Z',
      }),
    ).toBe(true);
    expect(
      await store.runs.renewLease({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 2,
        expiresAt: '2026-01-02T03:06:00.000Z',
      }),
    ).toBe(false);
    expect(
      await store.runs.updateLeased({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 1,
        patch: { verdict: 'approved' },
        now: NOW,
      }),
    ).toMatchObject({ verdict: 'approved' });
    expect(
      await store.runs.updateLeased({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-a',
        epoch: 2,
        patch: { verdict: 'wrong' },
        now: NOW,
      }),
    ).toBeUndefined();
    const expiredClaim = await store.runs.claimLease({
      orgId: store.orgId,
      runId: run.id,
      owner: 'worker-b',
      now: '2026-01-02T03:07:00.000Z',
      expiresAt: '2026-01-02T03:08:00.000Z',
      expectedEpoch: 1,
    });
    expect(expiredClaim).toEqual({ claimed: true, leaseEpoch: 2 });
    expect(
      await store.runs.releaseLease({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-b',
        epoch: 2,
        releasedAt: NOW,
      }),
    ).toBe(true);
    expect(
      await store.runs.claimLease({
        orgId: store.orgId,
        runId: run.id,
        owner: 'worker-c',
        now: NOW,
        expiresAt: '2026-01-02T03:09:00.000Z',
      }),
    ).toEqual({ claimed: true, leaseEpoch: 3 });
  });
});
