import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

function waitSpec(issueId: string): ReturnType<typeof makeSpec> {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      {
        id: 'esc',
        type: 'issueOp',
        operation: 'wait',
        input: { issueId, until: 'closed' },
      },
      endNode('end', { out: 'done' }),
    ],
    edges: [edge('start', 'esc'), edge('esc', 'end')],
  });
}

describe('workflow control issueOp wait', () => {
  test('issueOp wait is durable across ticks and completes when the card closes', async () => {
    const h = createRuntimeHarness();
    let closed = false;
    h.issueOperations.pollWait = async () =>
      closed
        ? {
            status: 'ready',
            output: { settled: true, reason: 'all-settled', issues: [] },
          }
        : { status: 'pending' };
    h.registerWorkflow(WORKFLOW_ID, waitSpec('11111111-1111-4111-8111-111111111111'));
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    expect((await h.step(run.id, 'root/issueOp:esc')).status).toBe('waiting');
    await h.tick();
    expect((await h.step(run.id, 'root/issueOp:esc')).status).toBe('waiting');
    closed = true;
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
    expect((await h.step(run.id, 'root/issueOp:esc')).status).toBe('ok');
  });

  test('cancel terminalizes a waiting issueOp step and settles only once', async () => {
    const h = createRuntimeHarness();
    let closed = false;
    h.issueOperations.pollWait = async () =>
      closed
        ? {
            status: 'ready',
            output: { settled: true, reason: 'all-settled', issues: [] },
          }
        : { status: 'pending' };
    h.registerWorkflow(WORKFLOW_ID, waitSpec('11111111-1111-4111-8111-111111111112'));
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    const cancelled = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'cancel', reason: 'no longer needed' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(cancelled.run.status).toBe('cancelled');
    expect((await h.step(run.id, 'root/issueOp:esc')).status).toBe('cancelled');
    expect(
      await h.runs.updateLeased({
        orgId: h.orgId,
        runId: run.id,
        owner: 'stale-worker',
        epoch: run.leaseEpoch,
        patch: { status: 'completed', outcome: 'completed' },
        now: new Date(h.clock.nowMs()).toISOString(),
      }),
    ).toBeUndefined();
    closed = true;
    await h.tick();
    const late = await h.settlement.settle({
      orgId: h.orgId,
      runId: run.id,
      status: 'completed',
      outcome: 'completed',
      stopReason: null,
      outputs: { out: true },
    });
    expect(late.status).toBe('cancelled');
    const final = await h.run(run.id);
    expect(final.status).toBe('cancelled');
    expect(final.outcome).toBe('cancelled');
    expect(final.settledAt).toBe(cancelled.run.settledAt);
    const settledEvents = (await h.runEvents(run.id)).filter(
      (event) => event.type === 'run.settled',
    );
    expect(settledEvents).toHaveLength(1);
  });
});
