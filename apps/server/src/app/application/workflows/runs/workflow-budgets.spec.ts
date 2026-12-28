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

describe('workflow budgets, limits, capacity and artifacts', () => {
  test('workflow budget maxAgentCalls fails with named limit error', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    const spec = makeSpec({
      inputs: { type: 'object' },
      budget: { maxAgentCalls: 1, onExhaustion: 'error' },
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
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('limit_max_agent_calls');
    expect(settled.stopReason).toBe('budget-exhausted');
    expect(settled.error?.message).toContain('limit_max_agent_calls');
    expect(h.agentSteps.requests).toHaveLength(1);
  });

  test('budget onExhaustion=ask creates approval task and resumes after approval', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      budget: { maxSteps: 1, onExhaustion: 'ask' },
      nodes: [
        startNode(),
        { id: 'one', type: 'transform', code: 'return { first: true };' },
        { id: 'two', type: 'transform', code: 'return { second: true };' },
        endNode('end', { second: '{{ steps.two.output.second }}' }),
      ],
      edges: [edge('start', 'one'), edge('one', 'two'), edge('two', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(
      async () => (await h.run(run.id)).status === 'waiting' && (await h.tasks(run.id)).length > 0,
    );
    const waiting = await h.run(run.id);
    expect(waiting.status).toBe('waiting');
    expect(waiting.waitingReason).toContain('budget-ask:budget_max_steps');
    const tasks = await h.tasks(run.id);
    expect(tasks).toHaveLength(1);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    expect(task.kind).toBe('approval');
    expect(task.payload.title).toContain('budget_max_steps');
    await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'approval', decision: 'approved' } },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ second: true });
    expect((await h.run(run.id)).budget?.maxSteps).toBeUndefined();
  });

  test('budget onExhaustion=close settles cancelled', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      budget: { maxSteps: 1, onExhaustion: 'close' },
      nodes: [
        startNode(),
        { id: 'one', type: 'transform', code: 'return 1;' },
        { id: 'two', type: 'transform', code: 'return 2;' },
        endNode(),
      ],
      edges: [edge('start', 'one'), edge('one', 'two'), edge('two', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'cancelled');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('cancelled');
    expect(settled.outcome).toBe('cancelled');
    expect(settled.stopReason).toBe('budget-exhausted');
  });

  test('run exposes graph budget and launch override', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      budget: { maxSteps: 5, onExhaustion: 'error' },
      nodes: [startNode(), endNode()],
      edges: [edge('start', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    expect(run.budget).toEqual({ maxSteps: 5, onExhaustion: 'error' });
    expect((await h.getRun.execute({ orgId: h.orgId, runId: run.id })).run.budget).toEqual({
      maxSteps: 5,
      onExhaustion: 'error',
    });
    const overridden = await h.start(
      WORKFLOW_ID,
      {},
      { budget: { maxSteps: 2, onExhaustion: 'close' } },
    );
    expect((await h.getRun.execute({ orgId: h.orgId, runId: overridden.id })).run.budget).toEqual({
      maxSteps: 2,
      onExhaustion: 'close',
    });
  });

  test('foreach enforces maxItems with limit_max_items', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [startNode(), { id: 'work', type: 'transform', code: 'return item;' }, endNode()],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    const foreach: WorkflowNode = {
      id: 'each',
      type: 'foreach',
      items: 'inputs.items.filter((value) => value > 0)',
      body: body.graph,
      maxItems: 2,
      errorMode: 'fail-fast',
      streaming: false,
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), foreach, endNode()],
      edges: [
        edge('start', 'each'),
        edge('each', 'end', 'done'),
        edge('each', 'end', 'empty', 'empty-edge'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { items: [1, 2, 3] });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect((await h.run(run.id)).error?.code).toBe('limit_max_items');

    const literalForeach: WorkflowNode = {
      ...foreach,
      items: 'inputs.items',
    };
    const literalSpec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), literalForeach, endNode()],
      edges: [
        edge('start', 'each'),
        edge('each', 'end', 'done'),
        edge('each', 'end', 'empty', 'empty-edge'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, literalSpec);
    await expect(h.start(WORKFLOW_ID, { items: [1, 2, 3] })).rejects.toThrow(/maxItems/);
  });

  test('workflowAgentConcurrency queues extra agent steps as waiting_capacity', async () => {
    const h = createRuntimeHarness();
    h.settings.set({ workflowAgentConcurrency: 1 });
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.stepPathKey}`,
        runId: `child-${request.stepPathKey}`,
      });
    const branch = (id: string) =>
      makeSpec({
        nodes: [
          startNode(),
          { id: `${id}_agent`, type: 'agent', agentId: AGENT_ID, prompt: id },
          endNode(),
        ],
        edges: [edge('start', `${id}_agent`), edge(`${id}_agent`, 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'a', graph: branch('a').graph },
            { id: 'b', graph: branch('b').graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode(),
      ],
      edges: [
        edge('start', 'par'),
        edge('par', 'end', 'done'),
        edge('par', 'end', 'error', 'err-edge'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect(h.agentSteps.requests).toHaveLength(1);
    const firstRequest = h.agentSteps.requests[0];
    if (firstRequest === undefined) {
      throw new Error('expected a first agent request');
    }
    expect((await h.run(run.id)).status).toBe('waiting_capacity');
    const waiting = (await h.steps.listByRun(run.id)).find(
      (step) => step.pathKey !== firstRequest.stepPathKey && step.status === 'waiting_capacity',
    );
    expect(waiting).toBeDefined();
    expect(waiting?.nodeType).toBe('agent');
    h.agentSteps.setState(
      `child-${firstRequest.stepPathKey}`,
      agentState('completed', {
        threadId: `thread-${firstRequest.stepPathKey}`,
        runId: `child-${firstRequest.stepPathKey}`,
        output: { ok: true },
      }),
    );
    await h.driveUntil(async () => h.agentSteps.requests.length === 2);
    const secondRequest = h.agentSteps.requests[1];
    if (secondRequest === undefined) {
      throw new Error('expected a second agent request');
    }
    h.agentSteps.setState(
      `child-${secondRequest.stepPathKey}`,
      agentState('completed', {
        threadId: `thread-${secondRequest.stepPathKey}`,
        runId: `child-${secondRequest.stepPathKey}`,
        output: { ok: true },
      }),
    );
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
  });

  test('agent admission denial maps to policy_denied and queued admission to waiting_capacity', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'work' },
          endNode(),
        ],
        edges: [edge('start', 'work'), edge('work', 'end')],
      }),
    );
    h.admission.decision = {
      kind: 'denied',
      code: 'org_daily_budget_exceeded',
      message: 'Daily org budget exceeded',
      details: { spentUsd: 5, limitUsd: 5 },
    };
    const denied = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(denied.id)).status === 'failed');
    const deniedRun = await h.run(denied.id);
    expect(deniedRun.error?.code).toBe('policy_denied');
    expect(deniedRun.stopReason).toBe('policy-denied');

    h.admission.decision = {
      kind: 'queued',
      reason: 'queued: 1 of 1 runs busy',
      scope: 'organization',
      limit: 1,
      usage: 1,
      position: 2,
    };
    const queued = await h.start(WORKFLOW_ID, {});
    await h.tick();
    const queuedRun = await h.run(queued.id);
    expect(queuedRun.status).toBe('waiting_capacity');
    expect(queuedRun.waitingReason).toContain('1 of 1');
    const step = await h.step(queued.id, 'root/agent:work');
    expect(step.status).toBe('waiting_capacity');
    h.admission.decision = { kind: 'allowed' };
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    await h.driveUntil(async () => (await h.run(queued.id)).status === 'completed');
    expect((await h.run(queued.id)).status).toBe('completed');
  });

  test('large outputs spill into artifacts and retention sweep deletes them', async () => {
    const h = createRuntimeHarness();
    h.settings.set({ artifactThresholdBytes: 32, artifactRetention: '1d' });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'big', type: 'transform', code: 'return { text: "x".repeat(200) };' },
        endNode(),
      ],
      edges: [edge('start', 'big'), edge('big', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const step = await h.step(run.id, 'root/transform:big');
    const artifacts = await h.artifactsOf(run.id);
    expect(artifacts).toHaveLength(1);
    const artifact = artifacts[0];
    if (artifact === undefined) {
      throw new Error('expected an artifact');
    }
    expect(step.output).toEqual({ $artifact: artifact.id });
    expect(step.artifactRefs).toEqual([artifact.id]);
    expect(artifact.bytes).toBeGreaterThan(32);
    expect(h.artifactStore.files.has(`${h.orgId}:${artifact.storageRef}`)).toBe(true);
    expect((await h.runEvents(run.id)).some((event) => event.type === 'artifact.created')).toBe(
      true,
    );
    h.clock.advance(2 * 24 * 60 * 60 * 1000);
    expect(await h.artifactService.sweepExpired()).toBe(1);
    expect(await h.artifactsOf(run.id)).toHaveLength(0);
    expect(h.artifactStore.files.size).toBe(0);
  });
});
