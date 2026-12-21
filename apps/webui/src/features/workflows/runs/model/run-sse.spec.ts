import { describe, expect, test } from 'bun:test';
import type { WorkflowEvent, WorkflowRunSseFrame } from '@harnesys/contracts';
import { recentStepEvents } from './run-events';
import {
  applyRunSseBatch,
  applyRunSseFrame,
  emptyRunStreamState,
  mergeRunQueryData,
  RUN_SSE_MAX_BATCH,
} from './run-sse';
import {
  makeAttempt,
  makeRun,
  makeStep,
  makeTask,
  ORG_ID,
  RUN_ID,
  STEP_ID,
  VERSION_ID,
} from './run-test-fixtures';

function eventFrame(
  event: Partial<WorkflowEvent> & Pick<WorkflowEvent, 'seq' | 'type'>,
): WorkflowRunSseFrame {
  return {
    kind: 'event',
    runId: RUN_ID,
    event: {
      id: `00000000-0000-4000-8000-${String(event.seq).padStart(12, '0')}`,
      runId: RUN_ID,
      payload: {},
      createdAt: '2026-01-01T00:00:10.000Z',
      ...event,
    },
  };
}

describe('run SSE batching', () => {
  test('applies a snapshot and ignores duplicate event seq', () => {
    const snapshot: WorkflowRunSseFrame = {
      kind: 'snapshot',
      run: makeRun({ status: 'running' }),
      steps: [makeStep({ status: 'running' })],
      humanTasks: [makeTask()],
    };
    const afterSnapshot = applyRunSseFrame(emptyRunStreamState(), snapshot);
    expect(afterSnapshot.state.run?.id).toBe(RUN_ID);
    expect(afterSnapshot.state.steps).toHaveLength(1);
    expect(afterSnapshot.state.humanTasks).toHaveLength(1);
    const started = applyRunSseFrame(
      afterSnapshot.state,
      eventFrame({
        seq: 5,
        type: 'step.succeeded',
        payload: { pathKey: 'root/agent:work', status: 'ok', output: { ok: true } },
      }),
    );
    expect(started.state.lastSeq).toBe(5);
    expect(started.state.steps[0]?.status).toBe('ok');
    expect(started.state.steps[0]?.output).toEqual({ ok: true });
    const duplicate = applyRunSseFrame(
      started.state,
      eventFrame({ seq: 5, type: 'step.failed', payload: { pathKey: 'root/agent:work' } }),
    );
    expect(duplicate.state.steps[0]?.status).toBe('ok');
    expect(duplicate.state.lastSeq).toBe(5);
  });

  test('updates run status, stop reason and settles from run events', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun({ status: 'running' }),
      steps: [makeStep()],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const paused = applyRunSseFrame(
      state,
      eventFrame({ seq: 1, type: 'run.paused', payload: { reason: 'operator' } }),
    );
    expect(paused.state.run?.status).toBe('paused');
    const stopped = applyRunSseFrame(
      paused.state,
      eventFrame({
        seq: 2,
        type: 'run.stopped',
        payload: { status: 'cancelled', stopReason: 'user-stop' },
      }),
    );
    expect(stopped.state.run?.status).toBe('cancelled');
    expect(stopped.state.run?.stopReason).toBe('user-stop');
    const settled = applyRunSseFrame(
      stopped.state,
      eventFrame({
        seq: 3,
        type: 'run.settled',
        payload: { status: 'completed', outcome: 'completed' },
      }),
    );
    expect(settled.state.run?.status).toBe('completed');
    expect(settled.state.run?.outcome).toBe('completed');
    expect(settled.state.run?.settledAt).toBe('2026-01-01T00:00:10.000Z');
    const customFailed = applyRunSseFrame(
      settled.state,
      eventFrame({
        seq: 4,
        type: 'run.settled',
        payload: {
          status: 'failed',
          outcome: 'failed',
          errorCode: 'lab-fail-node',
          stopReason: 'step-error',
          error: { code: 'lab-fail-node', message: 'custom failure' },
        },
      }),
    );
    expect(customFailed.state.run?.errorCode).toBe('lab-fail-node');
    expect(customFailed.state.run?.stopReason).toBe('step-error');
    expect(customFailed.state.run?.error?.code).toBe('lab-fail-node');
  });

  test('step events without an existing step or path request a cache sync', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [makeStep({ status: 'queued' })],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const attemptFrame = eventFrame({
      seq: 1,
      type: 'attempt.started',
      payload: {
        pathKey: 'root/agent:work',
        attempt: makeAttempt({ attempt: 2, status: 'running' }),
      },
    });
    const result = applyRunSseFrame(state, attemptFrame);
    expect(result.state.steps[0]?.attempts).toHaveLength(1);
    expect(result.state.steps[0]?.currentAttempt).toBe(2);
    expect(result.effects).toEqual([]);
    const missing = applyRunSseFrame(
      result.state,
      eventFrame({ seq: 2, type: 'step.started', payload: { pathKey: 'root/script:other' } }),
    );
    expect(missing.effects).toEqual([{ kind: 'sync' }]);
  });

  test('resync updates cursor, records reason and emits reconnect once', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const result = applyRunSseBatch(state, [
      { kind: 'resync', runId: RUN_ID, latestSeq: 42, reason: 'gap' },
      { kind: 'resync', runId: RUN_ID, latestSeq: 50, reason: 'slow' },
    ]);
    expect(result.state.lastSeq).toBe(50);
    expect(result.state.resyncReason).toBe('slow');
    expect(result.state.resyncCount).toBe(2);
    expect(result.effects).toEqual([{ kind: 'reconnect', fromSeq: 50 }]);
  });

  test('settled frame updates status and applies full run without emitting sync', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun({ status: 'running' }),
      steps: [],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const result = applyRunSseFrame(state, {
      kind: 'settled',
      runId: RUN_ID,
      status: 'failed',
      outcome: 'failed',
    });
    expect(result.state.run?.status).toBe('failed');
    expect(result.state.run?.outcome).toBe('failed');
    expect(result.effects).toEqual([{ kind: 'settled', status: 'failed', outcome: 'failed' }]);
    const fullRun = makeRun({ status: 'completed', outcome: 'completed' });
    const withRun = applyRunSseFrame(state, {
      kind: 'settled',
      runId: RUN_ID,
      status: 'completed',
      outcome: 'completed',
      run: fullRun,
    });
    expect(withRun.state.run).toEqual(fullRun);
  });

  test('human, artifact and amendment events update local collections', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [makeStep()],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const task = makeTask();
    const humanRequested = applyRunSseFrame(
      state,
      eventFrame({ seq: 1, type: 'human.requested', payload: { task } }),
    );
    expect(humanRequested.state.humanTasks).toHaveLength(1);
    const responded = applyRunSseFrame(
      humanRequested.state,
      eventFrame({
        seq: 2,
        type: 'human.responded',
        payload: {
          taskId: task.id,
          response: { kind: 'approval', decision: 'approved' },
        },
      }),
    );
    expect(responded.state.humanTasks[0]?.status).toBe('answered');
    expect(responded.state.humanTasks[0]?.response).toEqual({
      kind: 'approval',
      decision: 'approved',
    });
    const artifact = {
      id: STEP_ID,
      orgId: ORG_ID,
      runId: RUN_ID,
      stepId: STEP_ID,
      storageRef: 'runs/1/out.json',
      bytes: 12,
      contentType: 'application/json',
      retention: '30d',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const withArtifact = applyRunSseFrame(
      responded.state,
      eventFrame({ seq: 3, type: 'artifact.created', payload: { artifact } }),
    );
    expect(withArtifact.state.artifacts).toHaveLength(1);
    const amendment = {
      id: STEP_ID,
      runId: RUN_ID,
      baseVersionId: VERSION_ID,
      derivedSpec: {
        schemaVersion: 1,
        meta: { name: 'Audit', tags: [] },
        inputs: {},
        outputs: {},
        phases: [],
        graph: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          edges: [],
        },
      },
      patch: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const withAmendment = applyRunSseFrame(
      withArtifact.state,
      eventFrame({ seq: 4, type: 'amendment.created', payload: { amendment } }),
    );
    expect(withAmendment.state.amendments).toHaveLength(1);
  });

  test('large batches apply once and respect the batch limit constant', () => {
    expect(RUN_SSE_MAX_BATCH).toBeGreaterThan(0);
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [makeStep({ status: 'running' })],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const total = RUN_SSE_MAX_BATCH * 3;
    const frames: WorkflowRunSseFrame[] = [];
    for (let seq = 1; seq <= total; seq += 1) {
      frames.push(eventFrame({ seq, type: 'artifact.created', payload: { ignored: true } }));
    }
    const result = applyRunSseBatch(state, frames);
    expect(result.state.lastSeq).toBe(total);
    expect(result.effects).toEqual([{ kind: 'sync' }]);
  });

  test('keeps a bounded event log and filters events for the selected step', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [makeStep({ pathKey: 'root/agent:work', nodeId: 'work' })],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });
    const result = applyRunSseBatch(state, [
      eventFrame({ seq: 1, type: 'step.started', payload: { pathKey: 'root/agent:work' } }),
      eventFrame({ seq: 2, type: 'step.started', payload: { pathKey: 'root/agent:other' } }),
      eventFrame({ seq: 3, type: 'step.succeeded', payload: { nodeId: 'work', status: 'ok' } }),
    ]);
    expect(result.state.events).toHaveLength(3);
    const step = makeStep({ pathKey: 'root/agent:work', nodeId: 'work' });
    expect(recentStepEvents(result.state.events, step, 'work').map((event) => event.seq)).toEqual([
      1, 3,
    ]);
    expect(recentStepEvents(result.state.events, null, 'other').map((event) => event.seq)).toEqual([
      2,
    ]);
    expect(
      recentStepEvents(result.state.events, step, 'work', 1).map((event) => event.seq),
    ).toEqual([3]);
  });

  test('missing snapshot fields preserve amendments/artifacts from query data', () => {
    const state = mergeRunQueryData(emptyRunStreamState(), {
      run: makeRun(),
      steps: [makeStep()],
      humanTasks: [],
      amendments: [],
      artifacts: [
        {
          id: STEP_ID,
          orgId: ORG_ID,
          runId: RUN_ID,
          storageRef: 'runs/1/out.json',
          bytes: 12,
          contentType: 'application/json',
          retention: '30d',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const result = applyRunSseFrame(state, {
      kind: 'snapshot',
      run: makeRun({ status: 'queued' }),
      steps: [],
      humanTasks: [],
    });
    expect(result.state.run?.status).toBe('queued');
    expect(result.state.artifacts).toHaveLength(1);
    expect(result.state.steps).toHaveLength(0);
  });
});
