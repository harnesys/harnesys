import { describe, expect, test } from 'bun:test';
import type { ForeachItem } from 'harnesys';
import { orderItemsForPromptCache } from './workflow-fanout.scheduler.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow container actions', () => {
  test('fan-out scheduling groups prompt-cache keys in staggered rounds', () => {
    const items: ForeachItem[] = [
      { index: 0, key: '0', value: 0 },
      { index: 1, key: '1', value: 1 },
      { index: 2, key: '2', value: 2 },
      { index: 3, key: '3', value: 3 },
    ];
    const keys = ['A', 'B', 'A', 'B'];
    const ordered = orderItemsForPromptCache(items, (item) => keys[item.index] ?? 'A');
    expect(ordered.map((item) => item.index)).toEqual([0, 1, 2, 3]);
    const keys2 = ['A', 'A', 'B'];
    const ordered2 = orderItemsForPromptCache(
      items.slice(0, 3),
      (item) => keys2[item.index] ?? 'A',
    );
    expect(ordered2.map((item) => item.index)).toEqual([0, 2, 1]);
  });

  test('issueOp, notify and fail nodes execute through ports and notifications', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
      nodes: [
        startNode(),
        {
          id: 'create',
          type: 'issueOp',
          operation: 'create',
          input: {
            boardId: 'c5ee5d0f-700e-4588-9799-d656e7a8d847',
            title: 'Child {{ inputs.name }}',
          },
        },
        {
          id: 'tell',
          type: 'notify',
          title: 'Done {{ inputs.name }}',
          text: 'Workflow body',
          targets: [{ kind: 'initiator' }],
        },
        endNode(),
      ],
      edges: [edge('start', 'create'), edge('create', 'tell'), edge('tell', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { name: 'demo' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
    expect(h.issueOperations.calls[0]).toMatchObject({
      operation: 'create',
      input: { title: 'Child demo' },
    });
    expect(h.sinkCalls.find((call) => call.title === 'Done demo')?.recipientActorIds).toEqual([
      h.actorRef.id,
    ]);
    const failSpec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'stop', type: 'fail', code: 'agent_failed', message: 'controlled failure' },
        endNode(),
      ],
      edges: [edge('start', 'stop'), edge('stop', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, failSpec);
    const failedRun = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(failedRun.id)).status === 'failed');
    const failed = await h.run(failedRun.id);
    expect(failed.status).toBe('failed');
    expect(failed.error).toMatchObject({ code: 'agent_failed', message: 'controlled failure' });
  });

  test('fail node preserves custom slug error code and stop reason', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'stop',
          type: 'fail',
          code: 'lab-fail-node',
          message: 'custom failure {{ inputs.reason }}',
          details: { reason: 'expected' },
        },
        endNode(),
      ],
      edges: [edge('start', 'stop'), edge('stop', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { reason: 'unit' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const failed = await h.run(run.id);
    expect(failed.status).toBe('failed');
    expect(failed.outcome).toBe('failed');
    expect(failed.errorCode).toBe('lab-fail-node');
    expect(failed.stopReason).toBe('step-error');
    expect(failed.error).toEqual({
      code: 'lab-fail-node',
      message: 'custom failure unit',
      nodeId: 'stop',
      pathKey: 'root/fail:stop',
      details: { reason: 'expected' },
    });
    const step = await h.step(run.id, 'root/fail:stop');
    expect(step.status).toBe('failed');
    expect(step.error).toEqual(failed.error);

    const known = createRuntimeHarness();
    known.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'stop', type: 'fail', code: 'script_failed', message: 'known failure' },
          endNode(),
        ],
        edges: [edge('start', 'stop'), edge('stop', 'end')],
      }),
    );
    const knownRun = await known.start(WORKFLOW_ID, {});
    await known.driveUntil(async () => (await known.run(knownRun.id)).status === 'failed');
    const knownFailed = await known.run(knownRun.id);
    expect(knownFailed.status).toBe('failed');
    expect(knownFailed.errorCode).toBe('script_failed');
    expect(knownFailed.error?.code).toBe('script_failed');
    expect(knownFailed.stopReason).toBe('step-error');
    expect(knownFailed.error?.details).toBeUndefined();
  });
});
