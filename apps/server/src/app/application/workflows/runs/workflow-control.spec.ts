import { describe, expect, test } from 'bun:test';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

function agentSpec(id = 'work'): ReturnType<typeof makeSpec> {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      { id, type: 'agent', agentId: AGENT_ID, prompt: 'do work' },
      endNode('end', { out: '{{ steps.work.output.ok }}' }),
    ],
    edges: [edge('start', id), edge(id, 'end')],
  });
}

function queuedAgent(h: ReturnType<typeof createRuntimeHarness>): void {
  h.agents.add(h.orgId, AGENT_ID, 'Worker');
  h.agentSteps.onStart = (request) =>
    agentState('queued', {
      threadId: `thread-${request.workflowRunId}-${request.attempt}`,
      runId: `child-${request.workflowRunId}-${request.attempt}`,
    });
}

describe('workflow control and retry', () => {
  test('pause freezes scheduling and resume finishes the active step', async () => {
    const h = createRuntimeHarness();
    queuedAgent(h);
    h.registerWorkflow(WORKFLOW_ID, agentSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    const running = await h.run(run.id);
    expect(running.status).toBe('running');
    const childRunId = h.agentSteps.requests.length === 1 ? `child-${run.id}-1` : '';
    const paused = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'pause', reason: 'hold on' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    expect(paused.run.status).toBe('paused');
    h.agentSteps.setState(
      childRunId,
      agentState('completed', {
        threadId: `thread-${run.id}-1`,
        runId: childRunId,
        output: { ok: true },
      }),
    );
    await h.tick();
    expect((await h.run(run.id)).status).toBe('paused');
    expect((await h.step(run.id, 'root/agent:work')).status).toBe('running');
    const resumed = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'resume' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    expect(resumed.run.status).toBe('queued');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.step(run.id, 'root/agent:work')).status).toBe('ok');
    expect((await h.run(run.id)).outputs).toEqual({ out: true });
  });

  test('stop cancels active agent run and settles cancelled', async () => {
    const h = createRuntimeHarness();
    queuedAgent(h);
    h.registerWorkflow(WORKFLOW_ID, agentSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    const stopped = await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'stop', reason: 'enough' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    expect(stopped.run.status).toBe('cancelled');
    expect(stopped.run.outcome).toBe('cancelled');
    expect(stopped.run.stopReason).toBe('user-stop');
    expect(h.agentSteps.cancels).toHaveLength(1);
    expect((await h.step(run.id, 'root/agent:work')).status).toBe('cancelled');
    await h.tick();
    expect((await h.run(run.id)).status).toBe('cancelled');
  });

  test('soft-stop lets active step finish then cancels before next step', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `child-${request.workflowRunId}`,
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'one', type: 'agent', agentId: AGENT_ID, prompt: 'one' },
        { id: 'two', type: 'agent', agentId: AGENT_ID, prompt: 'two' },
        endNode('end', { out: '{{ steps.two.output.ok }}' }),
      ],
      edges: [edge('start', 'one'), edge('one', 'two'), edge('two', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'soft-stop' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    expect(h.agentSteps.requests).toHaveLength(1);
    h.agentSteps.setState(
      `child-${run.id}`,
      agentState('completed', {
        threadId: `thread-${run.id}`,
        runId: `child-${run.id}`,
        output: { ok: true },
      }),
    );
    await h.driveUntil(async () => (await h.run(run.id)).status === 'cancelled');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('cancelled');
    expect(settled.stopReason).toBe('user-stop');
    expect(h.agentSteps.requests).toHaveLength(1);
  });

  test('agent retry policy retries failed attempts and succeeds', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    let attemptCount = 0;
    h.agentSteps.onStart = (request) => {
      attemptCount += 1;
      if (attemptCount === 1) {
        return agentState('failed', {
          threadId: `thread-${request.workflowRunId}-1`,
          runId: `child-${request.workflowRunId}-1`,
          error: { code: 'run_failed', message: 'flaky' },
        });
      }
      return agentState('completed', {
        threadId: `thread-${request.workflowRunId}-2`,
        runId: `child-${request.workflowRunId}-2`,
        output: { ok: true },
      });
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'work',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'do work',
          retry: { maxAttempts: 2, backoffMs: 0, backoffMultiplier: 1 },
        },
        endNode('end', { out: '{{ steps.work.output.ok }}' }),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    const waiting = await h.run(run.id);
    expect(waiting.status).toBe('waiting');
    expect((await h.step(run.id, 'root/agent:work')).status).toBe('waiting');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
    const step = await h.step(run.id, 'root/agent:work');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts.map((attempt) => [attempt.attempt, attempt.status])).toEqual([
      [1, 'failed'],
      [2, 'ok'],
    ]);
  });

  test('explicit retry of failed step and restart of live agent preserve journal', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    let fail = true;
    h.agentSteps.onStart = (request) =>
      fail
        ? agentState('failed', {
            threadId: `thread-${request.workflowRunId}-${request.attempt}`,
            runId: `child-${request.workflowRunId}-${request.attempt}`,
            error: { code: 'run_failed', message: 'boom' },
          })
        : agentState('completed', {
            threadId: `thread-${request.workflowRunId}-${request.attempt}`,
            runId: `child-${request.workflowRunId}-${request.attempt}`,
            output: { ok: true },
          });
    h.registerWorkflow(WORKFLOW_ID, agentSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    fail = false;
    const retried = await h.retryRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { reason: 'try again' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    expect(retried.run.status).toBe('queued');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ out: true });
    const step = await h.step(run.id, 'root/agent:work');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts.map((attempt) => attempt.status)).toEqual(['failed', 'ok']);

    // restart of a live agent cancels current attempt and starts another
    const h2 = createRuntimeHarness();
    h2.agents.add(h2.orgId, AGENT_ID, 'Worker');
    h2.agentSteps.onStart = (request) => {
      if (request.attempt === 1) {
        return agentState('queued', {
          threadId: `thread-${request.workflowRunId}-${request.attempt}`,
          runId: `child-${request.workflowRunId}-${request.attempt}`,
        });
      }
      return agentState('completed', {
        threadId: `thread-${request.workflowRunId}-${request.attempt}`,
        runId: `child-${request.workflowRunId}-${request.attempt}`,
        output: { ok: true },
      });
    };
    h2.registerWorkflow(WORKFLOW_ID, agentSpec());
    const live = await h2.start(WORKFLOW_ID, {});
    await h2.tick();
    const restarted = await h2.retryStep.execute({
      orgId: h2.orgId,
      runId: live.id,
      pathKey: 'root/agent:work',
      body: { restart: true, reason: 'stuck' },
      principal: { kind: 'user', userId: h2.userId, capabilities: ['desk.write'], orgId: h2.orgId },
    });
    expect(restarted.step.status).toBe('queued');
    expect(h2.agentSteps.cancels).toHaveLength(1);
    await h2.driveUntil(async () => (await h2.run(live.id)).status === 'completed');
    const liveStep = await h2.step(live.id, 'root/agent:work');
    const liveAttempts = await h2.steps.listAttempts(liveStep.id);
    expect(liveAttempts.map((attempt) => [attempt.attempt, attempt.status])).toEqual([
      [1, 'cancelled'],
      [2, 'ok'],
    ]);
  });

  test('resume replays completed transform without re-executing it', async () => {
    const h = createRuntimeHarness();
    queuedAgent(h);
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'prep', type: 'transform', code: 'return { prepared: inputs.n + 1 };' },
        {
          id: 'work',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'value {{ steps.prep.output.prepared }}',
        },
        endNode('end', { out: '{{ steps.work.output.ok }}' }),
      ],
      edges: [edge('start', 'prep'), edge('prep', 'work'), edge('work', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { n: 4 });
    await h.tick();
    expect((await h.step(run.id, 'root/transform:prep')).status).toBe('ok');
    await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'pause' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    h.agentSteps.setState(
      `child-${run.id}-1`,
      agentState('completed', {
        threadId: `thread-${run.id}-1`,
        runId: `child-${run.id}-1`,
        output: { ok: true },
      }),
    );
    await h.tick();
    expect((await h.run(run.id)).status).toBe('paused');
    await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'resume' },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const prepStep = await h.step(run.id, 'root/transform:prep');
    expect(await h.steps.listAttempts(prepStep.id)).toHaveLength(1);
    expect((await h.run(run.id)).outputs).toEqual({ out: true });
    expect(h.agentSteps.requests[0]?.prompt).toContain('5');
  });
});
