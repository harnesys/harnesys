import { describe, expect, test } from 'bun:test';
import {
  type DecisionNode,
  type WorkflowDecisionOutput,
  WorkflowDecisionOutputSchema,
} from '@harnesys/contracts';
import { WorkflowDecisionStepError } from '../../../domain/workflow/run/workflow-decision.port.ts';
import { WORKFLOW_ID, edge, endNode, makeSpec, startNode } from './workflow-spec.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

function decisionNode(overrides: Partial<DecisionNode> = {}): DecisionNode {
  return {
    id: 'judge',
    type: 'decision',
    state: 'Check the artifact',
    questions: {
      pass: { type: 'boolean', instructions: 'Is it good?' },
    },
    ...overrides,
  };
}

function decisionSpec(node: DecisionNode, edges = [edge('start', node.id), edge(node.id, 'end')]) {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [startNode(), node, endNode()],
    edges,
  });
}

function fullOutput(overrides: Partial<WorkflowDecisionOutput> = {}): WorkflowDecisionOutput {
  return {
    answers: {
      pass: { type: 'boolean', probability: 0.9 },
      team: { type: 'choice', choice: 'billing', probabilities: { billing: 0.8, sales: 0.2 } },
      score: { type: 'score', score: 1.5, probabilities: { '0': 0.2, '1': 0.1, '2': 0.7 } },
      box: { type: 'box', box: { top: 0.1, bottom: 0.9, left: 0.2, right: 0.8 } },
    },
    confidence: { pass: 0.9, team: 0.8, score: 0.7, box: 0.6 },
    legend: {},
    usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15, cost: 0.125 },
    warnings: ['provider warning'],
    modelId: 'decider-model-id',
    model: { provider: 'openrouter', model: 'decider' },
    ...overrides,
  };
}

describe('workflow decision handler', () => {
  test('renders templates, passes all question types, validates output and records usage', async () => {
    const h = createRuntimeHarness();
    let received: Parameters<NonNullable<typeof h.decisionSteps.onEvaluate>>[0] | undefined;
    h.decisionSteps.onEvaluate = (request) => {
      received = request;
      return fullOutput({ model: { provider: 'Alibaba', model: 'qwen-vl' } });
    };
    const node = decisionNode({
      state: { summary: '{{ inputs.summary }}', count: 2 },
      images: ['{{ inputs.screenshot }}'],
      model: { provider: 'Alibaba', model: 'qwen-vl' },
      timeoutMs: 5_000,
      questions: {
        pass: {
          type: 'boolean',
          instructions: 'Is {{ inputs.summary }} ok?',
          criteria: { true: 'Good {{ inputs.summary }}', false: 'Bad' },
        },
        team: {
          type: 'choice',
          instructions: 'Team for {{ inputs.summary }}?',
          criteria: {
            billing: 'Bills {{ inputs.summary }}',
            sales: 'Sales',
          },
        },
        score: {
          type: 'score',
          instructions: 'Score {{ inputs.summary }}',
          criteria: ['Low {{ inputs.summary }}', 'High'],
        },
        box: {
          type: 'box',
          instructions: 'Box for {{ inputs.summary }}',
        },
      },
    });
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          screenshot: { type: 'string' },
        },
        required: ['summary', 'screenshot'],
      },
      nodes: [startNode(), node, endNode('end', { pass: '{{ steps.judge.output.answers.pass.probability }}' })],
      edges: [edge('start', 'judge'), edge('judge', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { summary: 'Hello', screenshot: PNG_DATA_URL });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');

    expect(h.decisionSteps.requests).toHaveLength(1);
    expect(received).toMatchObject({
      orgId: h.orgId,
      runId: run.id,
      workflowRunId: run.id,
      nodeId: 'judge',
      pathKey: 'root/decision:judge',
      attempt: 1,
      timeoutMs: 5_000,
      state: { summary: 'Hello', count: 2 },
      images: [PNG_DATA_URL],
      model: { provider: 'Alibaba', model: 'qwen-vl' },
    });
    expect(received?.questions).toEqual({
      pass: {
        type: 'boolean',
        instructions: 'Is Hello ok?',
        criteria: { true: 'Good Hello', false: 'Bad' },
      },
      team: {
        type: 'choice',
        instructions: 'Team for Hello?',
        criteria: { billing: 'Bills Hello', sales: 'Sales' },
      },
      score: {
        type: 'score',
        instructions: 'Score Hello',
        criteria: ['Low Hello', 'High'],
      },
      box: { type: 'box', instructions: 'Box for Hello' },
    });
    expect(JSON.stringify(received?.questions)).not.toContain('{{');

    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ pass: 0.9 });
    expect(settled.usage).toMatchObject({
      usd: 0.125,
      tokens: 15,
      steps: 1,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    const step = await h.step(run.id, 'root/decision:judge');
    expect(step.status).toBe('ok');
    expect(WorkflowDecisionOutputSchema.safeParse(step.output).success).toBe(true);
    expect(step.output).toEqual(fullOutput({ model: { provider: 'Alibaba', model: 'qwen-vl' } }));
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ status: 'ok', costUsd: 0.125, tokens: 15 });
  });

  test('renders string state and runs without an explicit model', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = (request) => {
      expect(request.state).toBe('Review: draft text');
      expect(request.model).toBeUndefined();
      return fullOutput({
        answers: { pass: { type: 'boolean', probability: 0.4 } },
        confidence: { pass: 0.4 },
        usage: { inputTokens: 4, outputTokens: 1, cost: 0.01 },
        model: { provider: 'openrouter', model: 'org-decider' },
      });
    };
    const node = decisionNode({
      state: 'Review: {{ inputs.text }}',
      questions: { pass: { type: 'boolean', instructions: 'Pass?' } },
    });
    h.registerWorkflow(WORKFLOW_ID, decisionSpec(node));
    const run = await h.start(WORKFLOW_ID, { text: 'draft text' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect(h.decisionSteps.requests).toHaveLength(1);
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.usage).toMatchObject({ usd: 0.01, tokens: 5 });
    const step = await h.step(run.id, 'root/decision:judge');
    expect(step.output).toMatchObject({
      answers: { pass: { type: 'boolean', probability: 0.4 } },
      model: { provider: 'openrouter', model: 'org-decider' },
    });
    expect(WorkflowDecisionOutputSchema.safeParse(step.output).success).toBe(true);
  });

  test('port failure maps to decision_failed with node, path and details', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = () => {
      throw new WorkflowDecisionStepError('decision_failed', 'model declined the request', {
        reason: 'refusal',
      });
    };
    h.registerWorkflow(WORKFLOW_ID, decisionSpec(decisionNode()));
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error).toMatchObject({
      code: 'decision_failed',
      message: 'model declined the request',
      nodeId: 'judge',
      pathKey: 'root/decision:judge',
      details: { reason: 'refusal' },
    });
    const step = await h.step(run.id, 'root/decision:judge');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts[0]?.status).toBe('failed');
  });

  test('timeout maps to decision_timeout and failing run status', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = (request) => {
      expect(request.timeoutMs).toBe(25);
      throw new WorkflowDecisionStepError('decision_timeout', 'decision timed out after 25ms', {
        timeoutMs: 25,
      });
    };
    const node = decisionNode({ timeoutMs: 25 });
    h.registerWorkflow(WORKFLOW_ID, decisionSpec(node));
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'timeout');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('timeout');
    expect(settled.error).toMatchObject({
      code: 'decision_timeout',
      message: 'decision timed out after 25ms',
      nodeId: 'judge',
      pathKey: 'root/decision:judge',
    });
    const step = await h.step(run.id, 'root/decision:judge');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts[0]?.status).toBe('timeout');
  });

  test('retry policy retries a failed decision attempt', async () => {
    const h = createRuntimeHarness();
    let attemptCount = 0;
    h.decisionSteps.onEvaluate = () => {
      attemptCount += 1;
      if (attemptCount === 1) {
        throw new WorkflowDecisionStepError('decision_failed', 'transient failure');
      }
      return fullOutput({
        answers: { pass: { type: 'boolean', probability: 0.9 } },
        confidence: { pass: 0.9 },
      });
    };
    const node = decisionNode({
      retry: { maxAttempts: 2, backoffMs: 0, backoffMultiplier: 1 },
    });
    h.registerWorkflow(WORKFLOW_ID, decisionSpec(node));
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    expect((await h.step(run.id, 'root/decision:judge')).status).toBe('waiting');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const step = await h.step(run.id, 'root/decision:judge');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts.map((attempt) => [attempt.attempt, attempt.status])).toEqual([
      [1, 'failed'],
      [2, 'ok'],
    ]);
    expect(h.decisionSteps.requests).toHaveLength(2);
  });

  test('error edge receives decision failure instead of failing the run', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = () => {
      throw new WorkflowDecisionStepError('decision_failed', 'no verdict');
    };
    const node = decisionNode({ onError: 'error-edge' });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        node,
        endNode('ok-end', { branch: 'ok' }),
        endNode('error-end', { branch: 'error' }),
      ],
      edges: [
        edge('start', 'judge'),
        edge('judge', 'ok-end', 'out'),
        edge('judge', 'error-end', 'error', 'judge:error->error-end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ branch: 'error' });
    expect((await h.step(run.id, 'root/decision:judge')).status).toBe('failed');
  });

  test('completed decision step is replayed on resume without calling the port again', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = () => fullOutput();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        decisionNode(),
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 1_000 } },
        endNode(),
      ],
      edges: [edge('start', 'judge'), edge('judge', 'pause'), edge('pause', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    expect(h.decisionSteps.requests).toHaveLength(1);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed', {
      maxTicks: 20,
      advanceMs: 1_000,
    });
    expect((await h.run(run.id)).status).toBe('completed');
    expect(h.decisionSteps.requests).toHaveLength(1);
    await h.tick();
    await h.coordinator.tickOrg(h.orgId);
    expect(h.decisionSteps.requests).toHaveLength(1);
  });

  test('decision cost and tokens count toward workflow budget checks for following steps', async () => {
    const h = createRuntimeHarness();
    h.decisionSteps.onEvaluate = () => fullOutput();
    const spec = makeSpec({
      inputs: { type: 'object' },
      budget: { maxCostUsd: 0.1, onExhaustion: 'error' },
      nodes: [
        startNode(),
        decisionNode(),
        { id: 'after', type: 'transform', code: 'return { done: true };' },
        endNode(),
      ],
      edges: [edge('start', 'judge'), edge('judge', 'after'), edge('after', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('budget_max_cost');
    expect(settled.stopReason).toBe('budget-exhausted');
    expect(settled.usage).toMatchObject({ usd: 0.125, tokens: 15, steps: 1 });
    expect((await h.step(run.id, 'root/decision:judge')).status).toBe('ok');
  });
});
