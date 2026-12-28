import { describe, expect, test } from 'bun:test';
import { WORKFLOW_SUBFLOW_MAX_DEPTH, type WorkflowSpec } from '@harnesys/contracts';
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

const CHILD_ID = '44444444-4444-4444-8444-444444444444';

describe('workflow container subflows', () => {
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
    const child = children[0];
    if (child === undefined) {
      throw new Error('expected a child run');
    }
    expect(child.origin).toBe('subflow');
    expect(child.parentRunId).toBe(run.id);
    expect(child.parentStepPath).toBe('root/subflow:call');
    expect(child.definitionId).toBe(CHILD_ID);
    expect(child.outputs).toEqual({ value: 14 });
    const childVersion = await h.definitions.resolvePublishedVersion(h.orgId, CHILD_ID);
    expect(child.versionId).toBe(childVersion?.versionId ?? '');
  });

  test('subflow failure keeps subflow_failed and exposes child error code in details', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      CHILD_ID,
      makeSpec({
        name: 'Child fails',
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'boom', type: 'fail', code: 'child-failed', message: 'child exploded' },
          endNode(),
        ],
        edges: [edge('start', 'boom'), edge('boom', 'end')],
      }),
    );
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        name: 'Parent',
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'call', type: 'subflow', workflowId: CHILD_ID, inputs: {} },
          endNode(),
        ],
        edges: [edge('start', 'call'), edge('call', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('subflow_failed');
    expect(settled.error?.details).toMatchObject({
      childStatus: 'failed',
      childErrorCode: 'child-failed',
    });
    expect(settled.error?.message).toContain('child-failed');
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
    // Preflight includes the child's agent step, so the parent is confirmed once;
    // the confirmation-required child must start without asking again.
    const parent = await h.start(WORKFLOW_ID, {}, { confirm: true });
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
    const tasks = await h.tasks(parent.id);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    h.settings.set({ workflowsEnabled: false });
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
    await h.driveUntil(async () => (await h.run(parent.id)).status === 'failed');
    const settled = await h.run(parent.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('policy_denied');
    expect(settled.stopReason).toBe('policy-denied');
    expect(await h.runs.listChildRuns(h.orgId, parent.id)).toHaveLength(0);
  });

  test('nested subflow chain accumulates parentStepPath and terminates at MAX_DEPTH + 1 with subflow_depth_exceeded', async () => {
    const h = createRuntimeHarness();
    const chainIds = Array.from(
      { length: WORKFLOW_SUBFLOW_MAX_DEPTH + 2 },
      (_, idx) => `55555555-5555-4555-8555-${String(idx).padStart(12, '0')}`,
    );
    const leafId = chainIds[WORKFLOW_SUBFLOW_MAX_DEPTH + 1] as string;
    const deepestCallerId = chainIds[WORKFLOW_SUBFLOW_MAX_DEPTH] as string;
    const leafSpec = makeSpec({
      name: 'Leaf',
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'noop', type: 'transform', code: 'return { ok: true };' },
        endNode('end', { ok: '{{ steps.noop.output.ok }}' }),
      ],
      edges: [edge('start', 'noop'), edge('noop', 'end')],
    });
    const callerSpec = (targetId: string, name: string): WorkflowSpec =>
      makeSpec({
        name,
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'call', type: 'subflow', workflowId: targetId, inputs: {} },
          endNode('end', { ok: '{{ steps.call.output.ok }}' }),
        ],
        edges: [edge('start', 'call'), edge('call', 'end')],
      });

    // Register depth 0..MAX_DEPTH chain so root preflight is at the exact allowed limit.
    h.registerWorkflow(leafId, leafSpec);
    h.registerWorkflow(deepestCallerId, leafSpec);
    for (let i = WORKFLOW_SUBFLOW_MAX_DEPTH - 1; i >= 0; i -= 1) {
      h.registerWorkflow(
        chainIds[i] as string,
        callerSpec(chainIds[i + 1] as string, `Level ${i}`),
      );
    }
    const rootRun = await h.start(chainIds[0] as string, {});
    // Republish the depth-MAX_DEPTH workflow to call one level deeper (depth MAX_DEPTH + 1).
    h.registerWorkflow(deepestCallerId, callerSpec(leafId, 'Deepest caller'));
    await h.driveUntil(async () => (await h.run(rootRun.id)).status === 'failed', {
      maxTicks: 200,
    });

    const settledRoot = await h.run(rootRun.id);
    expect(settledRoot.status).toBe('failed');
    expect(settledRoot.error?.code).toBe('subflow_failed');

    let current = settledRoot;
    let depth = 0;
    while (true) {
      const children = await h.runs.listChildRuns(h.orgId, current.id);
      if (children.length === 0) {
        break;
      }
      expect(children).toHaveLength(1);
      const child = children[0];
      if (child === undefined) {
        throw new Error('expected child');
      }
      depth += 1;
      const expectedPath = `root/${Array.from({ length: depth }, () => 'subflow:call').join('/')}`;
      expect(child.parentStepPath).toBe(expectedPath);
      current = child;
    }
    expect(depth).toBe(WORKFLOW_SUBFLOW_MAX_DEPTH);
    expect(current.status).toBe('failed');
    expect(current.error?.code).toBe('subflow_depth_exceeded');
    expect(current.error?.details).toMatchObject({
      parentDepth: WORKFLOW_SUBFLOW_MAX_DEPTH,
      nextDepth: WORKFLOW_SUBFLOW_MAX_DEPTH + 1,
      maxDepth: WORKFLOW_SUBFLOW_MAX_DEPTH,
    });
  });

  test('ancestor parentRunId chain enforces subflow depth even when parentStepPath is null', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      CHILD_ID,
      makeSpec({
        name: 'Leaf',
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
        name: 'Caller with corrupted path',
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'call', type: 'subflow', workflowId: CHILD_ID, inputs: {} },
          endNode(),
        ],
        edges: [edge('start', 'call'), edge('call', 'end')],
      }),
    );

    // Create a chain of WORKFLOW_SUBFLOW_MAX_DEPTH + 1 runs with null parentStepPath
    let parentId: string | undefined;
    for (let i = 0; i <= WORKFLOW_SUBFLOW_MAX_DEPTH; i += 1) {
      const run = await h.start(
        WORKFLOW_ID,
        {},
        parentId === undefined ? {} : { parentRunId: parentId },
      );
      expect(run.parentStepPath).toBeNull();
      parentId = run.id;
    }
    if (parentId === undefined) {
      throw new Error('expected deepest run');
    }
    const deepestId = parentId;
    await h.driveUntil(async () => (await h.run(deepestId)).status === 'failed', { maxTicks: 50 });
    const settled = await h.run(deepestId);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('subflow_depth_exceeded');
    expect(await h.runs.listChildRuns(h.orgId, deepestId)).toHaveLength(0);
  });
});
