import { describe, expect, test } from 'bun:test';
import { WorkflowRunConflictException } from '../../../domain/workflow/run/workflow-run.errors.ts';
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

describe('workflow control restart restrictions', () => {
  test('rejects restart of a completed step and restart on a terminal run', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('completed', {
        threadId: `thread-${request.workflowRunId}-${request.attempt}`,
        runId: `child-${request.workflowRunId}-${request.attempt}`,
        output: { ok: true },
      });
    h.registerWorkflow(WORKFLOW_ID, agentSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const conflict = await h.retryStep
      .execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: 'root/agent:work',
        body: { restart: true },
        principal: {
          kind: 'user',
          userId: h.userId,
          capabilities: ['desk.write'],
          orgId: h.orgId,
          isHostAdmin: false,
        },
      })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(WorkflowRunConflictException);
    expect((conflict as Error).message).toContain('completed steps cannot be retried');
    expect((await h.run(run.id)).status).toBe('completed');
    expect((await h.step(run.id, 'root/agent:work')).status).toBe('ok');

    const h2 = createRuntimeHarness();
    queuedAgent(h2);
    h2.registerWorkflow(WORKFLOW_ID, agentSpec());
    const live = await h2.start(WORKFLOW_ID, {});
    await h2.tick();
    await h2.controlRun.execute({
      orgId: h2.orgId,
      runId: live.id,
      body: { action: 'stop', reason: 'enough' },
      principal: {
        kind: 'user',
        userId: h2.userId,
        capabilities: ['desk.write'],
        orgId: h2.orgId,
        isHostAdmin: false,
      },
    });
    expect((await h2.run(live.id)).status).toBe('cancelled');
    expect((await h2.step(live.id, 'root/agent:work')).status).toBe('cancelled');
    const terminalConflict = await h2.retryStep
      .execute({
        orgId: h2.orgId,
        runId: live.id,
        pathKey: 'root/agent:work',
        body: { restart: true },
        principal: {
          kind: 'user',
          userId: h2.userId,
          capabilities: ['desk.write'],
          orgId: h2.orgId,
          isHostAdmin: false,
        },
      })
      .catch((error: unknown) => error);
    expect(terminalConflict).toBeInstanceOf(WorkflowRunConflictException);
    expect((terminalConflict as Error).message).toContain('cannot restart in a finished run');
    expect((await h2.run(live.id)).status).toBe('cancelled');
    expect((await h2.step(live.id, 'root/agent:work')).status).toBe('cancelled');
  });
});
