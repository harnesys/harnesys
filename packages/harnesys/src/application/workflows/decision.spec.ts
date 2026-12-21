import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';
import {
  buildWorkflowDryRun,
  compileWorkflow,
  computeStepInputHash,
  defaultFailureErrorCode,
  effectiveStepTimeoutMs,
  isTimeoutErrorCode,
  isWorkflowEffectNode,
  mapRunOutcome,
  nodeDefinitionHash,
  parseWorkflowSpec,
  preflightWorkflow,
  resolveCompiledRoute,
  resolveStepFailure,
  validateWorkflowSpec,
  workflowSpecHash,
} from './index.ts';

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specOf(value: WorkflowGraph, extra: Record<string, unknown> = {}): WorkflowSpec {
  return parseWorkflowSpec({ meta: { name: 'Decision test' }, graph: value, ...extra });
}

function decisionNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

function linearDecisionSpec(overrides: Record<string, unknown> = {}): WorkflowSpec {
  return specOf(
    graph(
      [
        { id: 'start', type: 'start' },
        decisionNode(overrides),
        { id: 'done', type: 'end' },
      ],
      [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
        { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
      ],
    ),
  );
}

function startEndWith(node: Record<string, unknown>, extraEdges: unknown[] = []) {
  return {
    meta: { name: 'Decision validation' },
    graph: graph(
      [
        { id: 'start', type: 'start' },
        node,
        { id: 'done', type: 'end' },
      ],
      [
        { id: 'e1', from: 'start', fromHandle: 'out', to: node.id },
        { id: 'e2', from: node.id, fromHandle: 'out', to: 'done' },
        ...extraEdges,
      ],
    ),
  };
}

describe('decision node validation and compilation', () => {
  test('validates and compiles start -> decision -> branch/end as a leaf step', () => {
    const spec = parseWorkflowSpec({
      meta: { name: 'Decision graph' },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          decisionNode({
            state: { summary: '{{ inputs.summary }}' },
            model: { provider: 'openrouter', model: 'decider' },
          }),
          {
            id: 'route',
            type: 'branch',
            cases: [
              { id: 'yes', when: 'steps.judge.output.answers.pass.probability > 0.5' },
              { id: 'no', when: 'true' },
            ],
          },
          { id: 'done', type: 'end' },
          { id: 'failed', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e2', from: 'judge', fromHandle: 'out', to: 'route' },
          { id: 'e3', from: 'judge', fromHandle: 'error', to: 'failed' },
          { id: 'e4', from: 'route', fromHandle: 'case:yes', to: 'done' },
          { id: 'e5', from: 'route', fromHandle: 'case:no', to: 'failed' },
          { id: 'e6', from: 'route', fromHandle: 'default', to: 'failed' },
        ],
      ),
    });
    const validation = validateWorkflowSpec(spec);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);

    const plan = compileWorkflow(spec);
    const compiled = plan.graph.nodes.judge;
    expect(compiled?.segment).toBe('decision:judge');
    expect(compiled?.handles).toEqual(['out', 'error']);
    expect(compiled?.route).toEqual({ out: 'route', error: 'failed' });
    expect(resolveCompiledRoute(plan.graph, 'judge', 'out')).toBe('route');
    expect(resolveCompiledRoute(plan.graph, 'judge', 'error')).toBe('failed');
    expect(plan.graph.order).toEqual(['start', 'judge', 'route', 'done', 'failed']);
    expect(plan.capabilities.agents).toEqual([]);
    expect(plan.capabilities.usesScripts).toBe(false);
  });

  test('validates template fields in state, images and question instructions/criteria', () => {
    const valid = validateWorkflowSpec({
      meta: { name: 'Decision templates' },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          { id: 'prep', type: 'note', text: 'Prepare {{ inputs.target }}' },
          decisionNode({
            state: {
              text: 'Review {{ inputs.target }}',
              nested: { summary: '{{ steps.prep.output }}', labels: ['{{ inputs.label }}'] },
            },
            questions: {
              pass: {
                type: 'boolean',
                instructions: 'Check {{ inputs.target }}',
                criteria: { true: 'Matches {{ inputs.expected }}', false: 'Differs' },
              },
              owner: {
                type: 'choice',
                instructions: 'Who owns {{ inputs.target }}?',
                criteria: { backend: '{{ steps.prep.output }}', ui: 'Frontend' },
              },
              risk: {
                type: 'score',
                instructions: 'Rate {{ inputs.target }}',
                criteria: ['Low {{ inputs.min }}', 'Medium', 'High'],
              },
              location: {
                type: 'box',
                instructions: 'Locate {{ inputs.target }}',
              },
            },
            images: [PNG_DATA_URL],
          }),
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'prep' },
          { id: 'e2', from: 'prep', fromHandle: 'out', to: 'judge' },
          { id: 'e3', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      ),
    });
    expect(valid.valid).toBe(true);
    expect(valid.issues).toEqual([]);
  });

  test('reports template issues with paths in decision state and questions', () => {
    const unknownState = validateWorkflowSpec({
      meta: { name: 'Decision templates' },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          { id: 'prep', type: 'note', text: 'prep' },
          decisionNode({
            state: { nested: { value: '{{ steps.ghost.output }}' } },
          }),
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'prep' },
          { id: 'e2', from: 'prep', fromHandle: 'out', to: 'judge' },
          { id: 'e3', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      ),
    });
    expect(unknownState.valid).toBe(false);
    const unknownIssue = unknownState.issues.find(
      (issue) => issue.code === 'unknown_step_reference',
    );
    expect(unknownIssue?.nodeId).toBe('judge');
    expect(unknownIssue?.path).toEqual(['graph', 'nodes', 2, 'state', 'nested', 'value']);

    const badQuestion = validateWorkflowSpec({
      meta: { name: 'Decision templates' },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          decisionNode({
            state: 'State {{ item.name }}',
            images: ['{{ inputs.image', '{{ steps.ghost.output }}'],
            questions: {
              owner: {
                type: 'choice',
                instructions: 'Broken {{ inputs.target',
                criteria: { yes: 'Use {{ inputs.count + 1 }}' },
              },
              flag: {
                type: 'boolean',
                instructions: 'Flag?',
                criteria: { false: '{{ steps.ghost.output }}' },
              },
              rank: {
                type: 'score',
                instructions: 'Rank?',
                criteria: ['Low', '{{ unknown.value }}'],
              },
            },
          }),
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      ),
    });
    expect(badQuestion.valid).toBe(false);
    const issues = badQuestion.issues;
    expect(issues.some((issue) => issue.code === 'scope_variable_unavailable')).toBe(true);
    const syntax = issues.find(
      (issue) => issue.code === 'template_syntax' && issue.path.includes('instructions'),
    );
    expect(syntax?.nodeId).toBe('judge');
    expect(syntax?.path).toEqual([
      'graph',
      'nodes',
      1,
      'questions',
      'owner',
      'instructions',
    ]);
    const invalidExpression = issues.find(
      (issue) =>
        issue.code === 'template_expression_invalid' &&
        issue.path.includes('criteria') &&
        issue.path.includes('owner'),
    );
    expect(invalidExpression?.path).toEqual([
      'graph',
      'nodes',
      1,
      'questions',
      'owner',
      'criteria',
      'yes',
    ]);
    const unknownBoolean = issues.find(
      (issue) =>
        issue.code === 'unknown_step_reference' &&
        issue.nodeId === 'judge' &&
        issue.path.includes('criteria'),
    );
    expect(unknownBoolean?.path).toEqual([
      'graph',
      'nodes',
      1,
      'questions',
      'flag',
      'criteria',
      'false',
    ]);
    const templateUnknown = issues.find((issue) => issue.code === 'template_reference_unknown');
    expect(templateUnknown?.path).toEqual([
      'graph',
      'nodes',
      1,
      'questions',
      'rank',
      'criteria',
      1,
    ]);
    const imageSyntax = issues.find(
      (issue) => issue.code === 'template_syntax' && issue.path.includes('images'),
    );
    expect(imageSyntax?.path).toEqual(['graph', 'nodes', 1, 'images', 0]);
    const imageUnknown = issues.find(
      (issue) =>
        issue.code === 'unknown_step_reference' &&
        issue.path.includes('images'),
    );
    expect(imageUnknown?.path).toEqual(['graph', 'nodes', 1, 'images', 1]);
  });

  test('validates box/images contract through schema validation', () => {
    const boxQuestion = {
      locate: { type: 'box', instructions: 'Find the defect' },
    };
    const missing = validateWorkflowSpec(
      startEndWith(decisionNode({ questions: boxQuestion })),
    );
    expect(missing.valid).toBe(false);
    const missingIssue = missing.issues.find((issue) => issue.code === 'schema_invalid');
    expect(missingIssue?.nodeId).toBe('judge');
    expect(missingIssue?.path).toEqual(['graph', 'nodes', 1, 'images']);
    expect(missingIssue?.message).toContain('exactly one image');

    const two = validateWorkflowSpec(
      startEndWith(
        decisionNode({
          questions: boxQuestion,
          images: [PNG_DATA_URL, PNG_DATA_URL],
        }),
      ),
    );
    expect(two.valid).toBe(false);
    expect(two.issues.some((issue) => issue.code === 'schema_invalid')).toBe(true);

    const one = validateWorkflowSpec(
      startEndWith(decisionNode({ questions: boxQuestion, images: [PNG_DATA_URL] })),
    );
    expect(one.valid).toBe(true);
  });

  test('hashes decision node logic but ignores presentation label', () => {
    const base = linearDecisionSpec({
      model: { provider: 'openrouter', model: 'decider' },
    });
    const relabeled = linearDecisionSpec({
      label: 'Judge output',
      model: { provider: 'openrouter', model: 'decider' },
    });
    const changedState = linearDecisionSpec({
      state: 'Different state',
      model: { provider: 'openrouter', model: 'decider' },
    });
    const changedModel = linearDecisionSpec({
      model: { provider: 'openrouter', model: 'other-decider' },
    });
    const nodeOf = (spec: WorkflowSpec) =>
      spec.graph.nodes.find((node) => node.id === 'judge') as NonNullable<
        WorkflowSpec['graph']['nodes'][number]
      >;
    expect(nodeDefinitionHash(nodeOf(base))).toBe(nodeDefinitionHash(nodeOf(relabeled)));
    expect(
      computeStepInputHash({ node: nodeOf(base), input: { same: true } }),
    ).toBe(computeStepInputHash({ node: nodeOf(relabeled), input: { same: true } }));
    expect(workflowSpecHash(base)).not.toBe(workflowSpecHash(changedState));
    expect(workflowSpecHash(base)).not.toBe(workflowSpecHash(changedModel));
    expect(nodeDefinitionHash(nodeOf(base))).not.toBe(nodeDefinitionHash(nodeOf(changedState)));
    expect(nodeDefinitionHash(nodeOf(base))).not.toBe(nodeDefinitionHash(nodeOf(changedModel)));
    expect(
      computeStepInputHash({ node: nodeOf(base), input: { same: true } }),
    ).not.toBe(computeStepInputHash({ node: nodeOf(changedState), input: { same: true } }));
  });
});

describe('decision preflight and estimate', () => {
  test('counts a decision node as one step, not an agent call, with canonical warnings', () => {
    const spec = linearDecisionSpec();
    const dry = buildWorkflowDryRun(spec);
    expect(dry.preflight.steps).toEqual({ kind: 'exact', value: 1 });
    expect(dry.preflight.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(dry.preflight.agents).toEqual([]);
    expect(dry.preflight.scripts).toEqual([]);
    expect(dry.preflight.costUsd).toEqual({ kind: 'unknown' });
    expect(dry.preflight.confirmationRequired).toBe(true);
    expect(dry.steps).toHaveLength(1);
    expect(dry.steps[0]).toMatchObject({
      nodeId: 'judge',
      nodeType: 'decision',
      pathTemplate: 'root/decision:judge',
      executions: { kind: 'exact', value: 1 },
    });
    const warningCodes = dry.preflight.warnings.map((warning) => warning.code);
    expect(warningCodes).toContain('decision_model_default');
    expect(warningCodes).toContain('cost_estimate_unknown');
    const modelWarning = dry.preflight.warnings.find(
      (warning) => warning.code === 'decision_model_default',
    );
    expect(modelWarning?.nodeId).toBe('judge');
    expect(modelWarning?.severity).toBe('warning');

    const explicitModel = preflightWorkflow(
      linearDecisionSpec({ model: { provider: 'openrouter', model: 'decider' } }),
    );
    expect(
      explicitModel.warnings.some((warning) => warning.code === 'decision_model_default'),
    ).toBe(false);
    expect(
      explicitModel.warnings.some((warning) => warning.code === 'cost_estimate_unknown'),
    ).toBe(true);
    expect(explicitModel.costUsd).toEqual({ kind: 'unknown' });
  });

  test('counts decision steps inside foreach, loop and parallel bodies', () => {
    const decisionBody = graph(
      [
        { id: 'body-start', type: 'start' },
        decisionNode({
          id: 'judge-item',
          model: { provider: 'openrouter', model: 'decider' },
        }),
        { id: 'body-end', type: 'end' },
      ],
      [
        { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'judge-item' },
        { id: 'b2', from: 'judge-item', fromHandle: 'out', to: 'body-end' },
      ],
    );
    const foreachSpec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'each',
            type: 'foreach',
            items: 'inputs.files',
            body: decisionBody,
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'each' },
          { id: 'e2', from: 'each', fromHandle: 'done', to: 'done' },
          { id: 'e3', from: 'each', fromHandle: 'empty', to: 'done' },
        ],
      ),
      {
        inputs: {
          type: 'object',
          properties: { files: { type: 'array' } },
          required: ['files'],
        },
      },
    );
    const foreachDry = buildWorkflowDryRun(foreachSpec, {
      inputs: { files: ['a', 'b', 'c'] },
    });
    expect(foreachDry.preflight.steps).toEqual({ kind: 'exact', value: 4 });
    expect(foreachDry.preflight.agentCalls).toEqual({ kind: 'exact', value: 0 });
    const foreachDecisionStep = foreachDry.steps.find((step) => step.nodeId === 'judge-item');
    expect(foreachDecisionStep?.executions).toEqual({ kind: 'exact', value: 3 });
    expect(foreachDecisionStep?.pathTemplate).toBe(
      'root/foreach:each[i]/decision:judge-item',
    );

    const loopSpec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'fix',
            type: 'loop',
            until: 'iteration >= 1',
            maxIterations: 2,
            body: decisionBody,
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'fix' },
          { id: 'e2', from: 'fix', fromHandle: 'done', to: 'done' },
          { id: 'e3', from: 'fix', fromHandle: 'exhausted', to: 'done' },
        ],
      ),
    );
    const loopPreflight = preflightWorkflow(loopSpec);
    expect(loopPreflight.steps).toEqual({ kind: 'range', min: 2, max: 3 });
    expect(loopPreflight.agentCalls).toEqual({ kind: 'exact', value: 0 });

    const parallelSpec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'fan',
            type: 'parallel',
            branches: [
              {
                id: 'left',
                graph: graph(
                  [
                    { id: 'ls', type: 'start' },
                    decisionNode({
                      id: 'left-judge',
                      model: { provider: 'openrouter', model: 'decider' },
                    }),
                    { id: 'le', type: 'end' },
                  ],
                  [
                    { id: 'l1', from: 'ls', fromHandle: 'out', to: 'left-judge' },
                    { id: 'l2', from: 'left-judge', fromHandle: 'out', to: 'le' },
                  ],
                ),
              },
              {
                id: 'right',
                graph: graph(
                  [
                    { id: 'rs', type: 'start' },
                    decisionNode({
                      id: 'right-judge',
                      model: { provider: 'openrouter', model: 'decider' },
                    }),
                    { id: 're', type: 'end' },
                  ],
                  [
                    { id: 'r1', from: 'rs', fromHandle: 'out', to: 'right-judge' },
                    { id: 'r2', from: 'right-judge', fromHandle: 'out', to: 're' },
                  ],
                ),
              },
            ],
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
          { id: 'e2', from: 'fan', fromHandle: 'done', to: 'done' },
        ],
      ),
    );
    const parallelDry = buildWorkflowDryRun(parallelSpec);
    expect(parallelDry.preflight.steps).toEqual({ kind: 'exact', value: 3 });
    expect(parallelDry.preflight.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(
      parallelDry.steps
        .filter((step) => step.nodeType === 'decision')
        .map((step) => step.nodeId)
        .sort(),
    ).toEqual(['left-judge', 'right-judge']);
  });
});

describe('decision failure policies', () => {
  test('maps decision failures and timeouts to decision error codes', () => {
    expect(defaultFailureErrorCode('decision', 'failed')).toBe('decision_failed');
    expect(defaultFailureErrorCode('decision', 'timeout')).toBe('decision_timeout');
    expect(defaultFailureErrorCode('decision', 'stalled')).toBe('decision_failed');
    expect(isTimeoutErrorCode('decision_timeout')).toBe(true);
    const decision = linearDecisionSpec().graph.nodes.find((node) => node.id === 'judge');
    expect(decision).toBeDefined();
    if (decision !== undefined) {
      expect(isWorkflowEffectNode(decision)).toBe(false);
    }
    expect(mapRunOutcome({ error: { code: 'decision_timeout' } })).toEqual({
      outcome: 'timeout',
      status: 'timeout',
    });
    expect(mapRunOutcome({ error: { code: 'decision_failed' } })).toEqual({
      outcome: 'failed',
      status: 'failed',
    });
  });

  test('supports retry, error-edge fallback and timeoutMs on decision nodes', () => {
    const node = linearDecisionSpec({
      timeoutMs: 60_000,
      retry: { maxAttempts: 2, backoffMs: 25, retryOn: ['failed', 'timeout'] },
    }).graph.nodes.find((entry) => entry.id === 'judge');
    if (node === undefined) {
      throw new Error('decision node missing');
    }
    expect(effectiveStepTimeoutMs(node)).toBe(60_000);
    expect(effectiveStepTimeoutMs(node, { maxTimeoutMs: 10_000 })).toBe(10_000);

    const error = { code: 'decision_failed' as const, message: 'model declined' };
    expect(
      resolveStepFailure({
        node,
        failedAttempt: 1,
        failure: 'failed',
        error,
        hasErrorEdge: true,
        pathKey: 'root/decision:judge',
      }),
    ).toEqual({
      action: 'retry',
      nextAttempt: 2,
      delayMs: 25,
      error: { ...error, pathKey: 'root/decision:judge' },
    });
    expect(
      resolveStepFailure({
        node,
        failedAttempt: 2,
        failure: 'failed',
        error,
        hasErrorEdge: true,
      }),
    ).toMatchObject({ action: 'error-edge', handle: 'error' });
    expect(
      resolveStepFailure({
        node,
        failedAttempt: 2,
        failure: 'failed',
        error,
        hasErrorEdge: false,
      }),
    ).toMatchObject({ action: 'fail', stopReason: 'step-error' });
  });
});
