import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  AGENT_ID,
  WORKFLOW_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
} from './workflow-spec.fixtures.ts';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { orderItemsForPromptCache } from './workflow-fanout.scheduler.ts';

const CHILD_ID = '44444444-4444-4444-8444-444444444444';

describe('workflow containers', () => {
  test('parallel collect-null preserves declaration order and reports null for failed branch', async () => {
    const h = createRuntimeHarness();
    const branch = (ok: boolean) =>
      makeSpec({
        nodes: [
          startNode(),
          ok
            ? { id: 'ok', type: 'transform', code: 'return { ok: true };' }
            : { id: 'bad', type: 'transform', code: 'throw new Error("branch failed");' },
          endNode(),
        ],
        edges: [
          edge('start', ok ? 'ok' : 'bad'),
          edge(ok ? 'ok' : 'bad', 'end'),
        ],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'good', graph: branch(true).graph },
            { id: 'bad', graph: branch(false).graph },
          ],
          errorMode: 'collect-null',
        },
        endNode(),
      ],
      edges: [
        edge('start', 'par'),
        edge('par', 'end', 'done', 'done'),
        edge('par', 'end', 'error', 'error-edge'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ good: { ok: true }, bad: null });
  });

  test('parallel fail-fast fails the run with branch error', async () => {
    const h = createRuntimeHarness();
    const branch = (ok: boolean) =>
      makeSpec({
        nodes: [
          startNode(),
          ok
            ? { id: 'ok', type: 'transform', code: 'return 1;' }
            : { id: 'bad', type: 'transform', code: 'throw new Error("nope");' },
          endNode(),
        ],
        edges: [edge('start', ok ? 'ok' : 'bad'), edge(ok ? 'ok' : 'bad', 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'first', graph: branch(true).graph },
            { id: 'second', graph: branch(false).graph },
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
    expect((await h.run(run.id)).error?.code).toBe('transform_failed');
  });

  test('loop runs body until condition and returns iterations', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'inc', type: 'transform', code: 'return { iteration: iteration + 1 };' },
        endNode('end', { iteration: '{{ steps.inc.output.iteration }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'steps.inc.output.iteration >= 2',
          maxIterations: 5,
          errorMode: 'fail-fast',
        },
        endNode('done', { iterations: '{{ steps.retry.output.iterations }}' }),
        endNode('exhausted', { exhausted: '{{ steps.retry.output.exhausted }}' }),
      ],
      edges: [
        edge('start', 'retry'),
        edge('retry', 'done', 'done'),
        edge('retry', 'exhausted', 'exhausted'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({
      iterations: [{ iteration: 1 }, { iteration: 2 }],
    });
  });

  test('loop exhausts maxIterations and routes exhausted handle', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'inc', type: 'transform', code: 'return { iteration: iteration + 1 };' },
        endNode('end', { iteration: '{{ steps.inc.output.iteration }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'iteration > 99',
          maxIterations: 3,
          errorMode: 'fail-fast',
        },
        endNode('done', { iterations: '{{ steps.retry.output.iterations }}' }),
        endNode('exhausted', { exhausted: '{{ steps.retry.output.exhausted }}' }),
      ],
      edges: [
        edge('start', 'retry'),
        edge('retry', 'done', 'done'),
        edge('retry', 'exhausted', 'exhausted'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ exhausted: true });
    const loopStep = await h.step(run.id, 'root/loop:retry');
    expect(loopStep.output).toEqual({
      iterations: [{ iteration: 1 }, { iteration: 2 }, { iteration: 3 }],
      exhausted: true,
    });
  });

  test('subflow starts a pinned child run and returns its outputs', async () => {
    const h = createRuntimeHarness();
    const childSpec = makeSpec({
      inputs: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: ['n'],
      },
      nodes: [
        startNode(),
        { id: 'double', type: 'transform', code: 'return { value: inputs.n * 2 };' },
        endNode('end', { value: '{{ steps.double.output.value }}' }),
      ],
      edges: [edge('start', 'double'), edge('double', 'end')],
    });
    h.registerWorkflow(CHILD_ID, childSpec);
    const parentSpec: WorkflowSpec = makeSpec({
      inputs: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: ['n'],
      },
      nodes: [
        startNode(),
        {
          id: 'call',
          type: 'subflow',
          workflowId: CHILD_ID,
          inputs: { n: '{{ inputs.n }}' },
        },
        endNode('end', { value: '{{ steps.call.output.value }}' }),
      ],
      edges: [edge('start', 'call'), edge('call', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, parentSpec);
    const run = await h.start(WORKFLOW_ID, { n: 7 });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ value: 14 });
    const children = await h.runs.listChildRuns(h.orgId, run.id);
    expect(children).toHaveLength(1);
    const child = children[0]!;
    expect(child.origin).toBe('subflow');
    expect(child.parentRunId).toBe(run.id);
    expect(child.parentStepPath).toBe('root/subflow:call');
    expect(child.definitionId).toBe(CHILD_ID);
    expect(child.outputs).toEqual({ value: 14 });
    const childVersion = await h.definitions.resolvePublishedVersion(h.orgId, CHILD_ID);
    expect(child.versionId).toBe(childVersion?.versionId ?? '');
  });

  test('subflow starts a confirmation-required child from a trusted parent run', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { ok: true },
      });
    h.registerWorkflow(
      CHILD_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'do child work' },
          endNode('end', { ok: '{{ steps.work.output.ok }}' }),
        ],
        edges: [edge('start', 'work'), edge('work', 'end')],
      }),
    );
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'call', type: 'subflow', workflowId: CHILD_ID, inputs: {} },
          endNode('end', { ok: '{{ steps.call.output.ok }}' }),
        ],
        edges: [edge('start', 'call'), edge('call', 'end')],
      }),
    );
    // The parent itself needs no confirmation; the child has an agent step and does.
    const parent = await h.start(WORKFLOW_ID, {}, { confirm: false });
    await h.driveUntil(async () => (await h.run(parent.id)).status === 'completed');
    const settled = await h.run(parent.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ ok: true });
    const children = await h.runs.listChildRuns(h.orgId, parent.id);
    expect(children).toHaveLength(1);
    expect(children[0]?.definitionId).toBe(CHILD_ID);
    expect(children[0]?.origin).toBe('subflow');
    expect(children[0]?.status).toBe('completed');
  });

  test('subflow child start keeps policy_denied when workflows are disabled mid-run', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      CHILD_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'noop', type: 'transform', code: 'return { ok: true };' },
          endNode(),
        ],
        edges: [edge('start', 'noop'), edge('noop', 'end')],
      }),
    );
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'gate',
            type: 'human',
            kind: 'approval',
            title: 'Continue?',
            allowAttachments: false,
            onTimeout: 'fail',
          },
          { id: 'call', type: 'subflow', workflowId: CHILD_ID, inputs: {} },
          endNode(),
        ],
        edges: [edge('start', 'gate'), edge('gate', 'call'), edge('call', 'end')],
      }),
    );
    const parent = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(parent.id)).status === 'waiting');
    const task = (await h.tasks(parent.id))[0]!;
    h.settings.set({ workflowsEnabled: false });
    await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'approval', decision: 'approved' } },
      principal: { kind: 'user', userId: h.userId, capabilities: ['desk.write'], orgId: h.orgId },
    });
    await h.driveUntil(async () => (await h.run(parent.id)).status === 'failed');
    const settled = await h.run(parent.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('policy_denied');
    expect(settled.stopReason).toBe('policy-denied');
    expect(await h.runs.listChildRuns(h.orgId, parent.id)).toHaveLength(0);
  });

  test('fan-out scheduling groups prompt-cache keys in staggered rounds', () => {
    const items = [
      { index: 0, key: '0', value: 0 },
      { index: 1, key: '1', value: 1 },
      { index: 2, key: '2', value: 2 },
      { index: 3, key: '3', value: 3 },
    ];
    const keys = ['A', 'B', 'A', 'B'];
    const ordered = orderItemsForPromptCache(
      items as never,
      (item) => keys[(item as { index: number }).index] ?? 'A',
    );
    expect(ordered.map((item: { index: number }) => item.index)).toEqual([0, 1, 2, 3]);
    const keys2 = ['A', 'A', 'B'];
    const ordered2 = orderItemsForPromptCache(
      (items.slice(0, 3) as never),
      (item) => keys2[(item as { index: number }).index] ?? 'A',
    );
    expect(ordered2.map((item: { index: number }) => item.index)).toEqual([0, 2, 1]);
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
          input: { title: 'Child {{ inputs.name }}' },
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
});
