import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow soft-stop on waiting and queued runs', () => {
  test('soft-stop cancels a waiting timer run immediately and cancels the wait event', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 5_000 } },
        endNode('end', { kind: '{{ steps.pause.output.kind }}' }),
      ],
      edges: [edge('start', 'pause'), edge('pause', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    const stopped = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'soft-stop' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(stopped.run.status).toBe('cancelled');
    expect(stopped.run.outcome).toBe('cancelled');
    expect(stopped.run.stopReason).toBe('user-stop');
    expect((await h.step(run.id, 'root/wait:pause')).status).toBe('cancelled');
    expect(h.waitEvents.cancels).toContainEqual({
      orgId: h.orgId,
      runId: run.id,
      stepPathKey: 'root/wait:pause',
    });
    await h.tick(10_000);
    const settled = await h.run(run.id);
    expect(settled.status).toBe('cancelled');
    expect(settled.stopReason).toBe('user-stop');
    expect((await h.step(run.id, 'root/wait:pause')).status).toBe('cancelled');
  });

  test('soft-stop cancels a waiting human approval run and its pending task', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Ship it?',
          prompt: 'Please approve',
          allowAttachments: false,
          onTimeout: 'fail',
          assignee: { actorIds: [h.actor.id] },
        },
        endNode('end', { decision: '{{ steps.approve.output.decision }}' }),
      ],
      edges: [edge('start', 'approve'), edge('approve', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    expect((await h.tasks(run.id))[0]?.status).toBe('pending');
    const stopped = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'soft-stop', reason: 'no longer needed' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(stopped.run.status).toBe('cancelled');
    expect(stopped.run.stopReason).toBe('user-stop');
    expect((await h.tasks(run.id))[0]?.status).toBe('cancelled');
    expect((await h.step(run.id, 'root/human:approve')).status).toBe('cancelled');
    await h.tick();
    expect((await h.run(run.id)).status).toBe('cancelled');
    expect((await h.tasks(run.id))[0]?.status).toBe('cancelled');
    const events = (await h.runEvents(run.id)).map((event) => event.type);
    expect(events).toContain('human.cancelled');
  });

  test('soft-stop cancels a queued run immediately', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), endNode()],
      edges: [edge('start', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    expect(run.status).toBe('queued');
    const stopped = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'soft-stop' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(stopped.run.status).toBe('cancelled');
    expect(stopped.run.stopReason).toBe('user-stop');
    await h.tick();
    expect((await h.run(run.id)).status).toBe('cancelled');
  });
});
