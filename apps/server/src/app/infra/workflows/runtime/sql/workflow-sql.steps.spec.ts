import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type {
  WorkflowAmendmentRecord,
  WorkflowArtifactRecord,
  WorkflowHumanTaskRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import {
  createSqliteWorkflowRuntimeStore,
  makeAttemptRecord,
  makeRunRecord,
  makeStepRecord,
  type SqliteWorkflowRuntimeStore,
  seedPublishedWorkflow,
} from './workflow-runtime.sql.test-fixtures.ts';
import { stepFromRow } from './workflow-step-sql.mapping.ts';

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

function makeStep(runId: string, overrides: Parameters<typeof makeStepRecord>[1] = {}) {
  return makeStepRecord(runId, overrides);
}

function makeAttempt(stepId: string, overrides: Parameters<typeof makeAttemptRecord>[1] = {}) {
  return makeAttemptRecord(stepId, overrides);
}

describe('workflow SQL repositories on SQLite', () => {
  test('steps, attempts and pending idempotency keys round-trip', async () => {
    const run = await store.runs.insert(makeRun({ status: 'running', startedAt: NOW }));
    const step = await store.steps.insert(
      makeStep(run.id, { pathKey: 'root/agent:work' }),
      store.orgId,
    );
    await store.steps.insert(
      makeStep(run.id, { pathKey: 'root/agent:next', nodeId: 'next' }),
      store.orgId,
    );
    const found = await store.steps.find(run.id, step.pathKey, store.orgId);
    expect(found?.id).toBe(step.id);
    expect((await store.steps.findById(step.id, store.orgId))?.id).toBe(step.id);
    expect((await store.steps.listByRun(run.id, store.orgId)).map((item) => item.pathKey)).toEqual([
      'root/agent:next',
      'root/agent:work',
    ]);
    const patched = await store.steps.update(
      run.id,
      step.pathKey,
      {
        status: 'running',
        currentAttempt: 1,
        output: { text: 'done' },
        pendingIdempotencyKey: 'key-123',
        error: { code: 'agent_failed', message: 'retry me' },
      },
      store.orgId,
    );
    expect(patched).toMatchObject({
      status: 'running',
      currentAttempt: 1,
      output: { text: 'done' },
      pendingIdempotencyKey: 'key-123',
      error: { code: 'agent_failed', message: 'retry me' },
    });
    const cleared = await store.steps.updateById(
      step.id,
      { pendingIdempotencyKey: null },
      store.orgId,
    );
    expect(cleared?.pendingIdempotencyKey).toBeNull();
    expect(cleared?.error).toEqual({ code: 'agent_failed', message: 'retry me' });

    const attempt = await store.steps.insertAttempt(makeAttempt(step.id), store.orgId);
    expect((await store.steps.findAttempt(step.id, 1, store.orgId))?.id).toBe(attempt.id);
    expect(
      (await store.steps.listAttempts(step.id, store.orgId)).map((item) => item.attempt),
    ).toEqual([1]);
    const second = await store.steps.insertAttempt(
      makeAttempt(step.id, {
        attempt: 2,
        status: 'ok',
        costUsd: 1,
        tokens: 10,
        cacheReadTokens: 2,
        cacheWriteTokens: 3,
      }),
      store.orgId,
    );
    expect(second).toMatchObject({ attempt: 2, status: 'ok', costUsd: 1, tokens: 10 });
    const updatedAttempt = await store.steps.updateAttempt(
      step.id,
      1,
      { status: 'ok', settledAt: NOW, durationMs: 12, childRunId: crypto.randomUUID() },
      store.orgId,
    );
    expect(updatedAttempt).toMatchObject({ status: 'ok', durationMs: 12 });
    expect(await store.steps.countActiveAgentAttempts(store.orgId)).toBe(0);

    const runningStep = await store.steps.insert(
      makeStep(run.id, { pathKey: 'root/agent:busy', nodeId: 'busy' }),
      store.orgId,
    );
    await store.steps.update(run.id, runningStep.pathKey, { status: 'running' }, store.orgId);
    const busyAttempt = await store.steps.insertAttempt(
      makeAttempt(runningStep.id, { idempotencyKey: 'busy-key' }),
      store.orgId,
    );
    expect(await store.steps.countActiveAgentAttempts(store.orgId)).toBe(1);
    const runningAttempts = await store.steps.listRunningAttempts(store.orgId);
    expect(runningAttempts.map((item) => item.id)).toEqual([busyAttempt.id]);
  });

  test('pending idempotency key is stored in its column with normalized error_json and legacy envelope fallback', async () => {
    const run = await store.runs.insert(makeRun({ status: 'running', startedAt: NOW }));
    const step = await store.steps.insert(
      makeStep(run.id, {
        pathKey: 'root/script:work',
        nodeId: 'work',
        nodeType: 'script',
        pendingIdempotencyKey: 'insert-key',
        error: { code: 'script_failed', message: 'boom' },
      }),
      store.orgId,
    );
    const session = await store.provider.openOrg(store.orgId);
    const readRaw = async () =>
      await session.kyselyReader
        .selectFrom('workflow_steps')
        .selectAll()
        .where('id', '=', step.id)
        .executeTakeFirstOrThrow();
    const insertedRaw = await readRaw();
    expect(insertedRaw.pending_idempotency_key).toBe('insert-key');
    expect(JSON.parse(insertedRaw.error_json ?? 'null')).toEqual({
      code: 'script_failed',
      message: 'boom',
    });
    expect(insertedRaw.error_json).not.toContain('$pendingIdempotencyKey');

    await store.steps.updateById(
      step.id,
      {
        pendingIdempotencyKey: 'update-key',
        error: { code: 'script_failed', message: 'retry' },
      },
      store.orgId,
    );
    const updatedRaw = await readRaw();
    expect(updatedRaw.pending_idempotency_key).toBe('update-key');
    expect(JSON.parse(updatedRaw.error_json ?? 'null')).toEqual({
      code: 'script_failed',
      message: 'retry',
    });
    expect(updatedRaw.error_json).not.toContain('$pendingIdempotencyKey');

    const legacy = stepFromRow({
      ...updatedRaw,
      pending_idempotency_key: null,
      error_json: JSON.stringify({
        $pendingIdempotencyKey: 'legacy-key',
        error: { code: 'agent_failed', message: 'legacy' },
      }),
    });
    expect(legacy.pendingIdempotencyKey).toBe('legacy-key');
    expect(legacy.error).toEqual({ code: 'agent_failed', message: 'legacy' });
  });

  test('events, amendments, human tasks and artifacts persist with actor refs', async () => {
    const run = await store.runs.insert(makeRun());
    const step = await store.steps.insert(makeStep(run.id), store.orgId);

    const first = await store.events.append({
      runId: run.id,
      orgId: store.orgId,
      type: 'run.queued',
      payload: { origin: 'api' },
      createdAt: NOW,
    });
    const second = await store.events.append({
      runId: run.id,
      orgId: store.orgId,
      type: 'step.started',
      payload: { pathKey: step.pathKey },
      createdAt: NOW,
    });
    expect([first.seq, second.seq]).toEqual([1, 2]);
    expect(await store.events.latestSeq(run.id, store.orgId)).toBe(2);
    expect(
      (await store.events.listAfter(run.id, 1, 10, store.orgId)).map((event) => event.seq),
    ).toEqual([2]);
    expect((await store.events.find(run.id, 1, store.orgId))?.payload).toEqual({ origin: 'api' });

    const resolvedVersion = await store.reader.resolveVersion(store.orgId, workflowId, versionId);
    if (resolvedVersion === undefined) {
      throw new Error('expected published workflow version');
    }
    const amendment: WorkflowAmendmentRecord = {
      id: crypto.randomUUID(),
      runId: run.id,
      baseVersionId: versionId,
      previousAmendmentId: null,
      derivedSpec: resolvedVersion.spec,
      patch: [{ op: 'replace', path: '/meta/name', value: 'Amended' }],
      createdBy: store.actors.byId.get('actor-user-1') ?? null,
      reason: 'tighten prompt',
      createdAt: NOW,
    };
    await store.amendments.insert(amendment, store.orgId);
    const foundAmendment = await store.amendments.find(store.orgId, amendment.id);
    expect(foundAmendment).toMatchObject({
      id: amendment.id,
      createdBy: { id: 'actor-user-1' },
      reason: 'tighten prompt',
      patch: amendment.patch,
    });
    expect((await store.amendments.listByRun(store.orgId, run.id)).map((item) => item.id)).toEqual([
      amendment.id,
    ]);

    const task: WorkflowHumanTaskRecord = {
      id: crypto.randomUUID(),
      orgId: store.orgId,
      runId: run.id,
      stepId: step.id,
      pathKey: step.pathKey,
      kind: 'approval',
      schema: { type: 'object' },
      payload: { title: 'Approve?', prompt: 'Please approve', allowAttachments: false },
      status: 'pending',
      response: null,
      respondedBy: null,
      deadlineAt: '2026-01-02T04:00:00.000Z',
      createdAt: NOW,
      answeredAt: null,
    };
    await store.humanTasks.insert(task);
    expect((await store.humanTasks.findById(task.id))?.id).toBe(task.id);
    expect((await store.humanTasks.find(store.orgId, task.id))?.pathKey).toBe(step.pathKey);
    expect(
      await store.humanTasks.listPendingWithDeadline(store.orgId, '2026-01-02T05:00:00.000Z'),
    ).toHaveLength(1);
    expect(
      await store.humanTasks.list(store.orgId, { workflowId, status: 'pending', limit: 10 }),
    ).toHaveLength(1);
    const answered = await store.humanTasks.answerIfPending(store.orgId, task.id, {
      status: 'answered',
      response: { kind: 'approval', decision: 'approved' },
      respondedBy: store.actors.byId.get('actor-user-1') ?? null,
      answeredAt: NOW,
    });
    expect(answered).toMatchObject({
      status: 'answered',
      response: { kind: 'approval', decision: 'approved' },
      respondedBy: { id: 'actor-user-1' },
    });
    expect(
      await store.humanTasks.answerIfPending(store.orgId, task.id, {
        status: 'answered',
        response: { kind: 'approval', decision: 'denied' },
        respondedBy: null,
        answeredAt: NOW,
      }),
    ).toBeUndefined();
    expect((await store.humanTasks.listByRun(store.orgId, run.id)).map((item) => item.id)).toEqual([
      task.id,
    ]);

    const artifact: WorkflowArtifactRecord = {
      id: crypto.randomUUID(),
      orgId: store.orgId,
      runId: run.id,
      stepId: step.id,
      pathKey: step.pathKey,
      name: 'result.txt',
      storageRef: 'artifacts/result.txt',
      bytes: 12,
      contentType: 'text/plain',
      retention: '1h',
      createdAt: NOW,
    };
    await store.artifacts.insert(artifact);
    expect((await store.artifacts.find(store.orgId, artifact.id))?.name).toBe('result.txt');
    expect((await store.artifacts.listByRun(store.orgId, run.id)).map((item) => item.id)).toEqual([
      artifact.id,
    ]);
    expect(
      (await store.artifacts.listExpired('2026-01-02T05:00:00.000Z')).map((item) => item.id),
    ).toEqual([artifact.id]);
    // Unexpired artifacts are excluded in SQL and limit bounds the returned batch.
    const freshArtifact: WorkflowArtifactRecord = {
      ...artifact,
      id: crypto.randomUUID(),
      name: 'fresh.txt',
      storageRef: 'artifacts/fresh.txt',
      retention: '30d',
      createdAt: NOW,
    };
    const secondExpired: WorkflowArtifactRecord = {
      ...artifact,
      id: crypto.randomUUID(),
      name: 'expired-2.txt',
      storageRef: 'artifacts/expired-2.txt',
      retention: '1h',
      createdAt: '2026-01-02T03:30:00.000Z',
    };
    await store.artifacts.insert(freshArtifact);
    await store.artifacts.insert(secondExpired);
    expect(
      (await store.artifacts.listExpired('2026-01-02T05:00:00.000Z', 1)).map((item) => item.id),
    ).toEqual([artifact.id]);
    expect(
      (await store.artifacts.listExpired('2026-01-02T05:00:00.000Z', 10)).map((item) => item.id),
    ).toEqual([artifact.id, secondExpired.id]);
    expect(await store.artifacts.delete(store.orgId, freshArtifact.id)).toBe(true);
    expect(await store.artifacts.delete(store.orgId, secondExpired.id)).toBe(true);
    expect(await store.artifacts.delete(store.orgId, artifact.id)).toBe(true);
    expect(await store.artifacts.find(store.orgId, artifact.id)).toBeUndefined();
  });
});
