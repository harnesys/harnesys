import { describe, expect, test } from 'bun:test';
import type { WorkflowNode } from '@harnesys/contracts';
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

describe('workflow recovery and fail-fast', () => {
  test('parallel fail-fast cancels active sibling branches', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.stepPathKey}`,
        runId: `child-${request.stepPathKey}`,
      });
    const agentBranch = makeSpec({
      nodes: [
        startNode(),
        { id: 'slow', type: 'agent', agentId: AGENT_ID, prompt: 'slow' },
        endNode(),
      ],
      edges: [edge('start', 'slow'), edge('slow', 'end')],
    });
    const failingBranch = makeSpec({
      nodes: [
        startNode(),
        { id: 'fail', type: 'transform', code: 'throw new Error("boom");' },
        endNode(),
      ],
      edges: [edge('start', 'fail'), edge('fail', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'slow', graph: agentBranch.graph },
            { id: 'fast', graph: failingBranch.graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode(),
      ],
      edges: [edge('start', 'par'), edge('par', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect((await h.run(run.id)).status).toBe('failed');
    expect(h.agentSteps.cancels).toHaveLength(1);
  });

  test('crash recovery marks running effect attempt indeterminate and requires idempotency key', async () => {
    const h = createRuntimeHarness();
    const script: WorkflowNode = {
      id: 'effect',
      type: 'script',
      command: 'echo',
      shell: 'bash',
      timeoutS: 10,
      workspace: { kind: 'folder', path: '/tmp/work' },
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), script, endNode('end', { out: '{{ steps.effect.output.echoed }}' })],
      edges: [edge('start', 'effect'), edge('effect', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    const now = new Date(h.clock.nowMs()).toISOString();
    const step = await h.steps.insert({
      id: 'step-1',
      runId: run.id,
      pathKey: 'root/script:effect',
      nodeId: 'effect',
      nodeType: 'script',
      status: 'running',
      currentAttempt: 1,
      inputHash: 'old',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: null,
    });
    await h.steps.insertAttempt({
      id: 'attempt-1',
      stepId: step.id,
      attempt: 1,
      status: 'running',
      error: null,
      stallReason: null,
      childRunId: null,
      childThreadId: null,
      childWorkflowRunId: null,
      scriptRunId: null,
      humanTaskId: null,
      idempotencyKey: 'wf-old',
      costUsd: 0,
      tokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      startedAt: now,
      settledAt: null,
      durationMs: null,
    });
    await h.tick();
    const recovered = await h.run(run.id);
    expect(recovered.status).toBe('failed');
    expect(recovered.error?.code).toBe('indeterminate');
    expect((await h.step(run.id, 'root/script:effect')).status).toBe('indeterminate');
    await expect(
      h.retryStep.execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: 'root/script:effect',
        body: {},
        principal: {
          kind: 'user',
          userId: h.userId,
          capabilities: ['desk.write'],
          orgId: h.orgId,
          isHostAdmin: false,
        },
      }),
    ).rejects.toThrow(/idempotencyKey/);
    await expect(
      h.retryStep.execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: 'root/script:effect',
        body: { restart: true },
        principal: {
          kind: 'user',
          userId: h.userId,
          capabilities: ['desk.write'],
          orgId: h.orgId,
          isHostAdmin: false,
        },
      }),
    ).rejects.toThrow(/idempotencyKey/);
    await h.retryStep.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: 'root/script:effect',
      body: { idempotencyKey: 'explicit-retry-1' },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
    expect(h.scripts.executes).toHaveLength(1);
  });
});
