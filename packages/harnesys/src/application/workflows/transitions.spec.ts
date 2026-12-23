import { describe, expect, test } from 'bun:test';
import type {
  BranchNode,
  SubflowNode,
  WorkflowForeachNode,
  WorkflowGraph,
  WorkflowLoopNode,
  WorkflowRunError,
  WorkflowRunErrorCode,
} from '@harnesys/contracts';
import type {
  WorkflowBranchResult,
  WorkflowExpressionContext,
  WorkflowExpressionPort,
  WorkflowItemResult,
} from './index.ts';
import {
  branchNoMatchError,
  collectForeachResults,
  collectParallelResults,
  decideBranch,
  decideLoopAfterIteration,
  enterSubflow,
  evaluateCondition,
  loopHandleForDecision,
  planLoopIteration,
  resolveForeachPlan,
  resolveReferencePath,
  resolveSubflowInputs,
  WorkflowSemanticError,
} from './index.ts';

function pathPort(): WorkflowExpressionPort {
  return {
    async evaluateExpression(expression, context) {
      return resolveReferencePath(expression, context);
    },
  };
}

function scriptedPort(
  handlers: Record<string, (context: WorkflowExpressionContext) => unknown>,
): WorkflowExpressionPort {
  return {
    async evaluateExpression(expression, context) {
      const handler = handlers[expression];
      if (handler === undefined) {
        throw new Error(`unexpected expression: ${expression}`);
      }
      return handler(context);
    },
  };
}

function ctx(inputs: Record<string, unknown> = {}): WorkflowExpressionContext {
  return { inputs, steps: {} };
}

function foreachNode(overrides: Partial<WorkflowForeachNode> = {}): WorkflowForeachNode {
  return {
    id: 'audit',
    type: 'foreach',
    items: 'inputs.files',
    maxItems: 4096,
    errorMode: 'fail-fast',
    streaming: false,
    body: { nodes: [], edges: [] } satisfies WorkflowGraph,
    ...overrides,
  };
}

function loopNode(overrides: Partial<WorkflowLoopNode> = {}): WorkflowLoopNode {
  return {
    id: 'fix',
    type: 'loop',
    maxIterations: 3,
    errorMode: 'fail-fast',
    body: { nodes: [], edges: [] } satisfies WorkflowGraph,
    ...overrides,
  };
}

function failure(code: WorkflowRunErrorCode = 'script_failed'): WorkflowRunError {
  return { code, message: 'boom' };
}

describe('branch decisions', () => {
  const node: BranchNode = {
    id: 'route',
    type: 'branch',
    cases: [
      { id: 'yes', when: 'inputs.flag' },
      { id: 'other', when: 'inputs.other' },
    ],
  };

  test('selects the first truthy case and falls back to default', async () => {
    const port = pathPort();
    const matched = await decideBranch(node, port, ctx({ flag: true }));
    expect(matched).toEqual({
      handle: 'case:yes',
      caseId: 'yes',
      matched: true,
      value: true,
    });
    const second = await decideBranch(node, port, ctx({ flag: false, other: true }));
    expect(second.handle).toBe('case:other');
    const none = await decideBranch(node, port, ctx({ flag: false, other: false }));
    expect(none).toEqual({ handle: 'default', matched: false });
    expect(branchNoMatchError(node, 'root/branch:route').code).toBe('branch_no_match');
  });

  test('evaluates generic conditions through the port', async () => {
    const port = scriptedPort({
      'inputs.count > 2': (context) => Number(context.inputs.count) > 2,
    });
    expect(await evaluateCondition('inputs.count > 2', port, ctx({ count: 3 }))).toBe(true);
    expect(await evaluateCondition('inputs.count > 2', port, ctx({ count: 1 }))).toBe(false);
  });
});

describe('foreach planning and result collection', () => {
  test('resolves items, itemKey and concurrency deterministically', async () => {
    const port = pathPort();
    const plan = await resolveForeachPlan(
      foreachNode({ itemKey: 'item.path', concurrency: 'inputs.concurrency' }),
      port,
      ctx({
        files: [{ path: 'a.ts' }, { path: 'b.ts' }],
        concurrency: 2,
      }),
    );
    expect(plan.items).toEqual([
      { index: 0, key: 'a.ts', value: { path: 'a.ts' } },
      { index: 1, key: 'b.ts', value: { path: 'b.ts' } },
    ]);
    expect(plan.keys).toEqual(['a.ts', 'b.ts']);
    expect(plan.concurrency).toBe(2);

    const fallback = await resolveForeachPlan(foreachNode(), port, ctx({ files: ['x', 'y'] }));
    expect(fallback.keys).toEqual(['0', '1']);
    expect(fallback.concurrency).toBe(2);

    const missingKeys = await resolveForeachPlan(
      foreachNode({ itemKey: 'item.path', concurrency: 'inputs.limit' }),
      port,
      ctx({ files: [{ other: 1 }, { path: 'ok' }], limit: 100 }),
    );
    expect(missingKeys.keys).toEqual(['0', 'ok']);
    expect(missingKeys.concurrency).toBe(100);
  });

  test('clamps concurrency and rejects invalid items or limit overflow', async () => {
    const port = pathPort();
    const clamped = await resolveForeachPlan(
      foreachNode({ concurrency: 'inputs.limit' }),
      port,
      ctx({ files: ['a'], limit: 100 }),
      { limits: { agentConcurrencyMax: 8, agentConcurrencyMin: 1 } },
    );
    expect(clamped.concurrency).toBe(8);

    await expect(
      resolveForeachPlan(
        foreachNode({ concurrency: 'inputs.limit' }),
        port,
        ctx({ files: ['a'], limit: 0 }),
      ),
    ).rejects.toMatchObject({ code: 'limit_max_concurrent_agents' });

    await expect(
      resolveForeachPlan(foreachNode({ maxItems: 2 }), port, ctx({ files: [1, 2, 3] })),
    ).rejects.toMatchObject({ code: 'limit_max_items', details: { limit: 'fanoutMaxItems' } });

    await expect(
      resolveForeachPlan(foreachNode(), port, ctx({ files: 'nope' })),
    ).rejects.toMatchObject({
      code: 'foreach_items_not_array',
      details: { kind: 'foreach_items_not_array', actualType: 'string' },
    });

    await expect(
      resolveForeachPlan(
        foreachNode({ items: 'not-callable' }),
        {
          async evaluateExpression() {
            return [1, 2, 3];
          },
        },
        ctx(),
        { limits: { fanoutMaxItems: 2 } },
      ),
    ).rejects.toBeInstanceOf(WorkflowSemanticError);
  });

  test('collects foreach results according to errorMode in index order', () => {
    const results: WorkflowItemResult[] = [
      { index: 1, key: 'b', ok: false, error: failure() },
      { index: 2, key: 'c', ok: true, output: 'C' },
      { index: 0, key: 'a', ok: true, output: 'A' },
    ];
    const failFast = collectForeachResults('fail-fast', results);
    expect(failFast.ok).toBe(false);
    expect(failFast.failedIndex).toBe(1);
    expect(failFast.failedKey).toBe('b');
    expect(failFast.error?.code).toBe('script_failed');

    const collectNull = collectForeachResults('collect-null', results);
    expect(collectNull.ok).toBe(true);
    expect(collectNull.output).toEqual(['A', null, 'C']);
    expect(collectNull.errors).toHaveLength(1);

    const collectErrors = collectForeachResults('collect-errors', results);
    expect(collectErrors.ok).toBe(true);
    expect(collectErrors.output).toEqual({
      values: ['A', null, 'C'],
      errors: [{ index: 1, key: 'b', error: failure() }],
    });
    expect(collectForeachResults('collect-null', []).output).toEqual([]);
    expect(collectForeachResults('collect-errors', []).output).toEqual({
      values: [],
      errors: [],
    });
  });

  test('collects parallel results in branch declaration order', () => {
    const branchIds = ['left', 'right'];
    const results: WorkflowBranchResult[] = [
      { branchId: 'right', ok: true, output: 'R' },
      { branchId: 'left', ok: false, error: failure('agent_failed') },
    ];
    const failFast = collectParallelResults('fail-fast', branchIds, results);
    expect(failFast.ok).toBe(false);
    expect(failFast.failedBranchId).toBe('left');
    expect(failFast.error?.code).toBe('agent_failed');

    const collectNull = collectParallelResults('collect-null', branchIds, results);
    expect(collectNull.ok).toBe(true);
    expect(collectNull.output).toEqual({ left: null, right: 'R' });
    expect(Object.keys(collectNull.output as Record<string, unknown>)).toEqual(['left', 'right']);

    const collectErrors = collectParallelResults('collect-errors', branchIds, results);
    expect(collectErrors.output).toEqual({
      values: { left: null, right: 'R' },
      errors: [{ branchId: 'left', error: failure('agent_failed') }],
    });

    const ok = collectParallelResults('fail-fast', branchIds, [
      { branchId: 'left', ok: true, output: 'L' },
      { branchId: 'right', ok: true, output: 'R' },
    ]);
    expect(ok.output).toEqual({ left: 'L', right: 'R' });
  });
});

describe('loop decisions', () => {
  test('handles until-only loops, while pre-check and maxIterations exhaustion', async () => {
    const untilPort = scriptedPort({
      'iteration >= 2': (context) => Number(context.iteration) >= 2,
    });
    const untilNode = loopNode({ until: 'iteration >= 2', maxIterations: 3 });
    expect(
      await planLoopIteration({
        node: untilNode,
        port: untilPort,
        context: ctx(),
        completedIterations: 0,
      }),
    ).toEqual({
      action: 'run',
      iteration: 0,
    });
    expect(
      await decideLoopAfterIteration({
        node: untilNode,
        port: untilPort,
        context: ctx(),
        iteration: 0,
      }),
    ).toEqual({ done: false });
    expect(
      await decideLoopAfterIteration({
        node: untilNode,
        port: untilPort,
        context: ctx(),
        iteration: 2,
      }),
    ).toEqual({ done: true, reason: 'until' });
    const exhausted = await planLoopIteration({
      node: untilNode,
      port: untilPort,
      context: ctx(),
      completedIterations: 3,
    });
    expect(exhausted).toEqual({ action: 'exhausted', iteration: 3, reason: 'maxIterations' });
    expect(loopHandleForDecision(exhausted)).toBe('exhausted');

    const whilePort = scriptedPort({
      'iteration < 2': (context) => Number(context.iteration) < 2,
      'iteration >= 0': () => true,
    });
    const whileNode = loopNode({ while: 'iteration < 2', maxIterations: 5 });
    expect(
      await planLoopIteration({
        node: whileNode,
        port: whilePort,
        context: ctx(),
        completedIterations: 0,
      }),
    ).toEqual({ action: 'run', iteration: 0 });
    const stopped = await planLoopIteration({
      node: whileNode,
      port: whilePort,
      context: ctx(),
      completedIterations: 2,
    });
    expect(stopped).toEqual({ action: 'done', iteration: 2, reason: 'while' });
    expect(loopHandleForDecision(stopped)).toBe('done');
    const maxed = await planLoopIteration({
      node: loopNode({ while: 'iteration >= 0', maxIterations: 5 }),
      port: whilePort,
      context: ctx(),
      completedIterations: 5,
    });
    expect(maxed).toEqual({ action: 'exhausted', iteration: 5, reason: 'maxIterations' });
    await expect(
      planLoopIteration({
        node: whileNode,
        port: whilePort,
        context: ctx(),
        completedIterations: -1,
      }),
    ).rejects.toMatchObject({ code: 'internal_error' });
  });
});

describe('subflow links and inputs', () => {
  const node: SubflowNode = {
    id: 'call',
    type: 'subflow',
    workflowId: '33333333-3333-4333-8333-333333333333',
    inputs: {},
  };

  test('enforces subflow depth limits', () => {
    expect(enterSubflow({ node, parentDepth: 0 })).toEqual({ allowed: true, nextDepth: 1 });
    const exceeded = enterSubflow({
      node,
      parentDepth: 8,
      pathKey: 'root/subflow:call',
    });
    expect(exceeded.allowed).toBe(false);
    if (!exceeded.allowed) {
      expect(exceeded.nextDepth).toBe(9);
      expect(exceeded.error.code).toBe('subflow_depth_exceeded');
      expect(exceeded.error.nodeId).toBe('call');
      expect(exceeded.error.pathKey).toBe('root/subflow:call');
    }
    expect(enterSubflow({ node, parentDepth: 1, maxDepth: 2 })).toEqual({
      allowed: true,
      nextDepth: 2,
    });
  });

  test('renders typed subflow inputs from templates', () => {
    const inputs = resolveSubflowInputs(
      {
        ...node,
        inputs: {
          target: '{{ inputs.target }}',
          nested: { list: ['{{ steps.plan.output.n }}', 5] },
        },
      },
      {
        inputs: { target: 'main' },
        steps: { plan: { output: { n: 7 } } },
      },
    );
    expect(inputs).toEqual({ target: 'main', nested: { list: [7, 5] } });
  });
});
