import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow control pause of waiting runs', () => {
  test('pause keeps a waiting timer run frozen until resume', async () => {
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
    expect(await h.run(run.id)).toMatchObject({
      status: 'waiting',
      waitingReason: 'wait:root/wait:pause',
    });
    const paused = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'pause', reason: 'hold on' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(paused.run).toMatchObject({
      status: 'paused',
      outcome: null,
      waitingReason: 'wait:root/wait:pause',
    });
    expect((await h.runs.listRecoverable(h.orgId)).map((item) => item.id)).not.toContain(run.id);

    // Wall-clock time passes past the timer deadline while the run is paused.
    await h.tick(10_000);
    await h.tick();
    const stillPaused = await h.run(run.id);
    expect(stillPaused.status).toBe('paused');
    expect(stillPaused.outcome).toBeNull();
    expect(stillPaused.settledAt).toBeNull();
    expect(stillPaused.waitingReason).toBe('wait:root/wait:pause');
    expect((await h.step(run.id, 'root/wait:pause')).status).toBe('waiting');
    const beforeResume = (await h.runEvents(run.id)).map((event) => event.type);
    expect(beforeResume).toContain('run.paused');
    expect(beforeResume).not.toContain('run.resumed');
    expect(beforeResume).not.toContain('run.settled');

    const resumed = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'resume', reason: 'continue' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(resumed.run.status).toBe('queued');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ kind: 'timer' });
    const events = (await h.runEvents(run.id)).map((event) => event.type);
    expect(events).toContain('run.resumed');
    expect(events).toContain('run.settled');
    expect(events.indexOf('run.paused')).toBeLessThan(events.indexOf('run.resumed'));
    expect(events.indexOf('run.resumed')).toBeLessThan(events.indexOf('run.settled'));
  });
});
