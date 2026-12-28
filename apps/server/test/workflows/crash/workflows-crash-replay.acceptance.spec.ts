import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  applyWorkflowPatch,
  compileWorkflow,
  computeStepInputHash,
  decideStepReplay,
  hasWorkflowSpecChanges,
  parseWorkflowSpec,
  planStepInvalidation,
  resolveStepFailure,
  resolveRetryPolicy,
  shouldRetryFailure,
  validateWorkflowAmendment,
} from 'harnesys';
import {
  AGENT_ID,
  WORKFLOW_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
} from '../../../src/app/application/workflows/runs/workflow-spec.fixtures.ts';
import { createRuntimeHarness } from '../../../src/app/application/workflows/runs/workflow-runtime.fixture.ts';

const PATH_A = 'root/agent:a';
const PATH_B = 'root/agent:b';
const PATH_C = 'root/agent:c';

function linearAgentsSpec(): WorkflowSpec {
  return parseWorkflowSpec({
    meta: { name: 'Replay workflow' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'a', type: 'agent', agentId: AGENT_ID, prompt: 'A' },
        { id: 'b', type: 'agent', agentId: AGENT_ID, prompt: 'B' },
        { id: 'c', type: 'agent', agentId: AGENT_ID, prompt: 'C' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'a' },
        { id: 'e2', from: 'a', fromHandle: 'out', to: 'b' },
        { id: 'e3', from: 'b', fromHandle: 'out', to: 'c' },
        { id: 'e4', from: 'c', fromHandle: 'out', to: 'end' },
      ],
    },
  });
}

function agentNodeOf(spec: WorkflowSpec, id: string): WorkflowNode {
  const node = spec.graph.nodes.find((entry) => entry.id === id);
  if (node === undefined) {
    throw new Error(`missing node ${id}`);
  }
  return node;
}

function derivedWithPrompt(spec: WorkflowSpec, id: string, prompt: string): unknown {
  const cloned = structuredClone(spec) as unknown as {
    graph: { nodes: Array<{ id: string; prompt?: string }> };
  };
  const node = cloned.graph.nodes.find((entry) => entry.id === id);
  if (node !== undefined) {
    node.prompt = prompt;
  }
  return cloned;
}

describe('durable replay and effect semantics (CORE acceptance)', () => {
  test('completed steps reuse stored output only for identical input; indeterminate never auto-retries', () => {
    const spec = linearAgentsSpec();
    const nodeA = agentNodeOf(spec, 'a');
    const inputHash = computeStepInputHash({ node: nodeA, input: { topic: 'x' } });
    const completed = {
      pathKey: PATH_A,
      nodeId: 'a',
      status: 'ok' as const,
      inputHash,
      output: { answer: 'stored' },
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:00:01.000Z',
    };
    expect(
      decideStepReplay({
        existing: completed,
        pathKey: PATH_A,
        node: nodeA,
        input: { topic: 'x' },
      }),
    ).toEqual({ kind: 'reuse', pathKey: PATH_A, output: { answer: 'stored' } });

    expect(
      decideStepReplay({
        existing: completed,
        pathKey: PATH_A,
        node: nodeA,
        input: { topic: 'changed' },
      }),
    ).toEqual({ kind: 'execute', pathKey: PATH_A, reason: 'input-changed' });

    expect(
      decideStepReplay({
        existing: {
          ...completed,
          status: 'indeterminate',
          error: { code: 'indeterminate', message: 'unknown effect outcome' },
        },
        pathKey: PATH_A,
        node: nodeA,
        input: { topic: 'x' },
      }),
    ).toEqual({
      kind: 'indeterminate',
      pathKey: PATH_A,
      error: { code: 'indeterminate', message: 'unknown effect outcome' },
    });

    for (const status of ['running', 'waiting', 'waiting_capacity'] as const) {
      expect(
        decideStepReplay({
          existing: { ...completed, status },
          pathKey: PATH_A,
          node: nodeA,
          input: { topic: 'x' },
        }),
      ).toEqual({ kind: 'await', pathKey: PATH_A, status });
    }

    const policy = resolveRetryPolicy({
      retry: { maxAttempts: 5, backoffMs: 10, backoffMultiplier: 1, retryOn: ['failed'] },
    });
    expect(shouldRetryFailure(policy, 1, 'failed')).toBe(true);
    expect(shouldRetryFailure(policy, 1, 'indeterminate')).toBe(false);
    const resolution = resolveStepFailure({
      node: nodeA,
      failedAttempt: 1,
      failure: 'indeterminate',
      error: { code: 'indeterminate', message: 'unknown' },
      hasErrorEdge: true,
      retryPolicy: policy,
    });
    expect(resolution.action).toBe('indeterminate');
  });

  test('changing a node invalidates its descendants but preserves unrelated completed steps', () => {
    const spec = linearAgentsSpec();
    const plan = compileWorkflow(spec, { validate: false });
    const previousSteps = [
      { pathKey: PATH_A, nodeId: 'a', status: 'ok' as const, inputHash: 'ha', output: { a: 1 } },
      { pathKey: PATH_B, nodeId: 'b', status: 'ok' as const, inputHash: 'hb', output: { b: 1 } },
      { pathKey: PATH_C, nodeId: 'c', status: 'ok' as const, inputHash: 'hc', output: { c: 1 } },
    ];
    const invalidation = planStepInvalidation({
      previousSteps,
      plan,
      changedNodeIds: ['b'],
    });
    expect(invalidation.invalidatedPathKeys.sort()).toEqual([PATH_B, PATH_C].sort());
    expect(invalidation.reusablePathKeys).toEqual([PATH_A]);
    expect(invalidation.reasons[PATH_B]).toBe('node-changed');

    const pathInvalidation = planStepInvalidation({
      previousSteps,
      plan,
      changedPathKeys: [PATH_B],
    });
    // Path-key invalidation covers the changed path subtree; sibling paths stay reusable.
    expect(pathInvalidation.invalidatedPathKeys).toEqual([PATH_B]);
    expect(pathInvalidation.reusablePathKeys.sort()).toEqual([PATH_A, PATH_C].sort());
    const rootInvalidation = planStepInvalidation({
      previousSteps,
      plan,
      changedPathKeys: ['root'],
    });
    expect(rootInvalidation.invalidatedPathKeys.sort()).toEqual(
      [PATH_A, PATH_B, PATH_C].sort(),
    );
  });

  test('amendments lock started/completed nodes and edges, and reject invalid or no-op edits', () => {
    const base = linearAgentsSpec();
    const lockedSteps = [
      {
        pathKey: PATH_A,
        nodeId: 'a',
        status: 'ok' as const,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:01.000Z',
        currentAttempt: 1,
      },
      {
        pathKey: PATH_B,
        nodeId: 'b',
        status: 'running' as const,
        startedAt: '2026-01-01T00:00:02.000Z',
        currentAttempt: 1,
      },
    ];

    const changeLocked = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: derivedWithPrompt(base, 'a', 'MUTATED'),
      steps: lockedSteps,
    });
    expect(changeLocked.valid).toBe(false);
    const lockedIssue = changeLocked.issues.find(
      (issue) => issue.code === 'locked_node_changed' && issue.nodeId === 'a',
    );
    expect(lockedIssue).toBeDefined();
    expect(lockedIssue?.path.length).toBeGreaterThan(0);

    const lockedEdgeSpec = structuredClone(base) as unknown as {
      graph: { edges: Array<Record<string, unknown>> };
    };
    const edgeAtoB = lockedEdgeSpec.graph.edges.find((entry) => entry.id === 'e2');
    if (edgeAtoB !== undefined) {
      edgeAtoB.fromHandle = 'error';
    }
    const changedEdge = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: lockedEdgeSpec,
      steps: lockedSteps,
    });
    expect(changedEdge.valid).toBe(false);
    expect(changedEdge.issues.some((issue) => issue.code === 'locked_edge_changed')).toBe(true);

    const changeFuture = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: derivedWithPrompt(base, 'c', 'NEW PROMPT'),
      steps: lockedSteps,
    });
    expect(changeFuture.valid).toBe(true);
    expect(changeFuture.diff?.changedNodeIds).toEqual(['c']);
    expect(changeFuture.diff === undefined ? true : hasWorkflowSpecChanges(changeFuture.diff)).toBe(
      true,
    );
    expect(changeFuture.derivedSpec?.graph.nodes.find((node) => node.id === 'c')).toMatchObject({
      prompt: 'NEW PROMPT',
    });

    const noOp = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: base,
      steps: lockedSteps,
    });
    expect(noOp.valid).toBe(true);
    expect(noOp.diff === undefined ? false : hasWorkflowSpecChanges(noOp.diff)).toBe(false);

    const invalidFuture = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: {
        ...base,
        graph: { nodes: [], edges: [] },
      },
      steps: lockedSteps,
    });
    expect(invalidFuture.valid).toBe(false);
    expect(invalidFuture.issues.length).toBeGreaterThan(0);
  });

  test('patch application is atomic and reports the failing operation index', () => {
    const base = linearAgentsSpec();
    const snapshot = JSON.stringify(base);
    const result = applyWorkflowPatch(base, [
      { op: 'replace', path: '/meta/name', value: 'Patched' },
      { op: 'replace', path: '/graph/nodes/999/id', value: 'missing' },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.opIndex).toBe(1);
      expect(result.error.path).toBe('/graph/nodes/999/id');
    }
    expect(JSON.stringify(base)).toBe(snapshot);
  });
});

describe('crash recovery and indeterminate effects (SR-RUN in-memory harness)', () => {
  test('mid-effect crash marks step indeterminate, keeps completed steps, retries only with idempotency key', async () => {
    const h = createRuntimeHarness();
    const script: WorkflowNode = {
      id: 'effect',
      type: 'script',
      command: 'echo',
      shell: 'bash',
      timeoutS: 30,
      workspace: { kind: 'folder', path: '/tmp/work' },
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'compute', type: 'transform', code: 'return { value: 21 };' },
        script,
        endNode('end', { out: '{{ steps.effect.output.echoed }}' }),
      ],
      edges: [
        edge('start', 'compute'),
        edge('compute', 'effect'),
        edge('effect', 'end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    const now = new Date(h.clock.nowMs()).toISOString();

    // Persist a completed pure step and a crashed in-flight effect attempt.
    await h.steps.insert({
      id: 'step-compute',
      runId: run.id,
      pathKey: 'root/transform:compute',
      nodeId: 'compute',
      nodeType: 'transform',
      status: 'ok',
      currentAttempt: 1,
      inputHash: 'compute',
      input: {},
      output: { value: 21 },
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: now,
    });
    const effectStep = await h.steps.insert({
      id: 'step-effect',
      runId: run.id,
      pathKey: 'root/script:effect',
      nodeId: 'effect',
      nodeType: 'script',
      status: 'running',
      currentAttempt: 1,
      inputHash: 'effect',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: null,
    });
    await h.steps.insertAttempt({
      id: 'attempt-effect-1',
      stepId: effectStep.id,
      attempt: 1,
      status: 'running',
      error: null,
      stallReason: null,
      childRunId: null,
      childThreadId: null,
      childWorkflowRunId: null,
      scriptRunId: null,
      humanTaskId: null,
      idempotencyKey: 'wf-effect-1',
      costUsd: 0,
      tokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      startedAt: now,
      settledAt: null,
      durationMs: null,
    });

    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const failed = await h.run(run.id);
    expect(failed.status).toBe('failed');
    expect(failed.error?.code).toBe('indeterminate');
    expect((await h.step(run.id, 'root/script:effect')).status).toBe('indeterminate');
    expect((await h.step(run.id, 'root/transform:compute')).status).toBe('ok');
    expect(h.scripts.executes).toHaveLength(0);

    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };
    await expect(
      h.retryStep.execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: 'root/script:effect',
        body: {},
        principal,
      }),
    ).rejects.toThrow(/idempotencyKey/);

    await h.retryStep.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: 'root/script:effect',
      body: { idempotencyKey: 'explicit-retry-qa' },
      principal,
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const completed = await h.run(run.id);
    expect(completed.status).toBe('completed');
    expect(h.scripts.executes).toHaveLength(1);
    expect((await h.step(run.id, 'root/transform:compute')).status).toBe('ok');
    const events = (await h.runEvents(run.id)).map((event) => event.type);
    expect(events).toContain('run.error');
    expect(events).toContain('run.settled');
  });
});
