import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';
import { buildWorkflowDryRun, parseWorkflowSpec, preflightWorkflow } from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specOf(value: WorkflowGraph, extra: Record<string, unknown> = {}): WorkflowSpec {
  return parseWorkflowSpec({ meta: { name: 'Test' }, graph: value, ...extra });
}

function foreachSpec(maxItems = 4096): WorkflowSpec {
  return specOf(
    graph(
      [
        { id: 'start', type: 'start' },
        {
          id: 'audit',
          type: 'foreach',
          items: 'inputs.files',
          maxItems,
          body: graph(
            [
              { id: 'bs', type: 'start' },
              { id: 'verify', type: 'agent', prompt: 'Verify', agentId: AGENT_A },
              { id: 'be', type: 'end' },
            ],
            [
              { id: 'b1', from: 'bs', fromHandle: 'out', to: 'verify' },
              { id: 'b2', from: 'verify', fromHandle: 'out', to: 'be' },
            ],
          ),
        },
        { id: 'done', type: 'end' },
      ],
      [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
        { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
        { id: 'e3', from: 'audit', fromHandle: 'empty', to: 'done' },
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
}

describe('buildWorkflowDryRun and preflightWorkflow', () => {
  test('estimates a simple agent workflow with cost unknown warning', () => {
    const spec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          { id: 'work', type: 'agent', prompt: 'Do', agentId: AGENT_A },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
          { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
        ],
      ),
    );
    const dry = buildWorkflowDryRun(spec);
    expect(dry.preflight.steps).toEqual({ kind: 'exact', value: 1 });
    expect(dry.preflight.agentCalls).toEqual({ kind: 'exact', value: 1 });
    expect(dry.preflight.costUsd).toEqual({ kind: 'unknown' });
    expect(dry.preflight.warnings.some((warning) => warning.code === 'cost_estimate_unknown')).toBe(
      true,
    );
    expect(dry.preflight.agents).toEqual([
      { agentId: AGENT_A, nodeIds: ['work'], calls: { kind: 'exact', value: 1 } },
    ]);
    expect(dry.steps).toHaveLength(1);
    expect(dry.steps[0]?.pathTemplate).toBe('root/agent:work');
    expect(dry.preflight.confirmationRequired).toBe(true);
    const priced = preflightWorkflow(spec, {}, { costPerAgentCallUsd: 0.25 });
    expect(priced.costUsd).toEqual({ kind: 'exact', value: 0.25 });
  });

  test('lists scripts and uses exact counts for static foreach inputs', () => {
    const scriptSpec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          { id: 'shell', type: 'script', command: 'echo hi', timeoutS: 10 },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'shell' },
          { id: 'e2', from: 'shell', fromHandle: 'out', to: 'done' },
        ],
      ),
    );
    const scriptPreflight = preflightWorkflow(scriptSpec);
    expect(scriptPreflight.scripts).toEqual([
      { nodeId: 'shell', command: 'echo hi', timeoutS: 10 },
    ]);
    expect(scriptPreflight.costUsd).toEqual({ kind: 'exact', value: 0 });
    expect(scriptPreflight.confirmationRequired).toBe(true);

    const foreach = foreachSpec();
    const staticDry = buildWorkflowDryRun(foreach, {
      inputs: { files: ['a', 'b', 'c'] },
    });
    expect(staticDry.inputValidation.ok).toBe(true);
    expect(staticDry.preflight.steps).toEqual({ kind: 'exact', value: 4 });
    expect(staticDry.preflight.agentCalls).toEqual({ kind: 'exact', value: 3 });
    expect(staticDry.preflight.agents[0]?.calls).toEqual({ kind: 'exact', value: 3 });
    const verifyStep = staticDry.steps.find((step) => step.nodeId === 'verify');
    expect(verifyStep?.pathTemplate).toBe('root/foreach:audit[i]/agent:verify');
    expect(verifyStep?.executions).toEqual({ kind: 'exact', value: 3 });
    expect(staticDry.warnings.some((warning) => warning.code === 'dynamic_fanout')).toBe(false);
  });

  test('uses exact counts for literal foreach arrays and omits dynamic fanout warnings', () => {
    const literal = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'audit',
            type: 'foreach',
            items: '[1, 2, 3]',
            maxItems: 10,
            body: graph(
              [
                { id: 'bs', type: 'start' },
                { id: 'verify', type: 'agent', prompt: 'Verify', agentId: AGENT_A },
                { id: 'be', type: 'end' },
              ],
              [
                { id: 'b1', from: 'bs', fromHandle: 'out', to: 'verify' },
                { id: 'b2', from: 'verify', fromHandle: 'out', to: 'be' },
              ],
            ),
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
          { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
          { id: 'e3', from: 'audit', fromHandle: 'empty', to: 'done' },
        ],
      ),
    );
    const result = preflightWorkflow(literal);
    expect(result.steps).toEqual({ kind: 'exact', value: 4 });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 3 });
    expect(result.warnings.some((warning) => warning.code === 'dynamic_fanout')).toBe(false);
    expect(result.warnings.some((warning) => warning.code === 'large_fanout')).toBe(false);

    const small = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'audit',
            type: 'foreach',
            items: "['a', 'b', 'c']",
            maxItems: 2,
            body: graph(
              [
                { id: 'bs', type: 'start' },
                { id: 'verify', type: 'agent', prompt: 'Verify', agentId: AGENT_A },
                { id: 'be', type: 'end' },
              ],
              [
                { id: 'b1', from: 'bs', fromHandle: 'out', to: 'verify' },
                { id: 'b2', from: 'verify', fromHandle: 'out', to: 'be' },
              ],
            ),
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
          { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
          { id: 'e3', from: 'audit', fromHandle: 'empty', to: 'done' },
        ],
      ),
    );
    const exceeded = preflightWorkflow(small);
    expect(exceeded.warnings).toContainEqual(
      expect.objectContaining({
        code: 'foreach_items_exceed_max',
        severity: 'error',
        nodeId: 'audit',
      }),
    );
  });

  test('estimates deterministic workflows without requiring confirmation', () => {
    const deterministic = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          { id: 'shape', type: 'transform', code: 'return { ok: true };' },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'shape' },
          { id: 'e2', from: 'shape', fromHandle: 'out', to: 'done' },
        ],
      ),
    );
    const preflight = preflightWorkflow(deterministic);
    expect(preflight.confirmationRequired).toBe(false);
    expect(preflight.steps).toEqual({ kind: 'exact', value: 1 });
    expect(preflight.agentCalls).toEqual({ kind: 'exact', value: 0 });
  });

  test('estimates dynamic foreach and loop ranges with warnings', () => {
    const dynamic = buildWorkflowDryRun(foreachSpec(4), {
      inputs: {},
      largeFanoutThreshold: 2,
    });
    expect(dynamic.preflight.agentCalls).toEqual({ kind: 'range', min: 0, max: 4 });
    expect(dynamic.preflight.steps).toEqual({ kind: 'range', min: 1, max: 5 });
    expect(dynamic.warnings.some((warning) => warning.code === 'dynamic_fanout')).toBe(true);
    expect(dynamic.warnings.some((warning) => warning.code === 'large_fanout')).toBe(true);

    const loopSpec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'fix',
            type: 'loop',
            until: 'iteration >= 2',
            maxIterations: 5,
            body: graph(
              [
                { id: 'bs', type: 'start' },
                { id: 'work', type: 'agent', prompt: 'Fix', agentId: AGENT_A },
                { id: 'be', type: 'end' },
              ],
              [
                { id: 'b1', from: 'bs', fromHandle: 'out', to: 'work' },
                { id: 'b2', from: 'work', fromHandle: 'out', to: 'be' },
              ],
            ),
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
    expect(loopPreflight.agentCalls).toEqual({ kind: 'range', min: 1, max: 5 });
    expect(loopPreflight.steps).toEqual({ kind: 'range', min: 2, max: 6 });
    expect(loopPreflight.confirmationRequired).toBe(true);
  });

  test('estimates parallel branches and reports invalid inputs and limits', () => {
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
                    { id: 's1', type: 'start' },
                    { id: 'a', type: 'agent', prompt: 'A', agentId: AGENT_A },
                    { id: 'e1', type: 'end' },
                  ],
                  [
                    { id: 'l1', from: 's1', fromHandle: 'out', to: 'a' },
                    { id: 'l2', from: 'a', fromHandle: 'out', to: 'e1' },
                  ],
                ),
              },
              {
                id: 'right',
                graph: graph(
                  [
                    { id: 's2', type: 'start' },
                    { id: 'b', type: 'agent', prompt: 'B', agentId: AGENT_A },
                    { id: 'e2', type: 'end' },
                  ],
                  [
                    { id: 'r1', from: 's2', fromHandle: 'out', to: 'b' },
                    { id: 'r2', from: 'b', fromHandle: 'out', to: 'e2' },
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
    const parallel = preflightWorkflow(parallelSpec);
    expect(parallel.steps).toEqual({ kind: 'exact', value: 3 });
    expect(parallel.agentCalls).toEqual({ kind: 'exact', value: 2 });
    expect(parallel.agents[0]?.nodeIds).toEqual(['a', 'b']);

    const foreach = foreachSpec();
    const invalidInputs = preflightWorkflow(foreach, {});
    expect(invalidInputs.warnings.some((warning) => warning.code === 'invalid_inputs')).toBe(true);
    const limited = preflightWorkflow(
      foreach,
      { files: ['a', 'b', 'c'] },
      { limits: { maxAgentCalls: 2 } },
    );
    expect(
      limited.warnings.some(
        (warning) => warning.code === 'agent_calls_exceed_limit' && warning.severity === 'error',
      ),
    ).toBe(true);
  });

  test('uses the canonical preflight warning codes instead of legacy limit/cost names', () => {
    const foreach = foreachSpec(2);
    const exceeded = preflightWorkflow(foreach, { files: ['a', 'b', 'c'] });
    expect(exceeded.warnings.some((warning) => warning.code === 'foreach_items_exceed_max')).toBe(
      true,
    );
    expect(
      exceeded.warnings.some(
        (warning) => warning.code === 'foreach_items_exceed_max' && warning.severity === 'error',
      ),
    ).toBe(true);

    const limited = preflightWorkflow(
      foreachSpec(),
      { files: ['a', 'b', 'c'] },
      { limits: { maxAgentCalls: 2 } },
    );
    const codes = new Set(limited.warnings.map((warning) => warning.code));
    expect(codes.has('agent_calls_exceed_limit')).toBe(true);
    expect(codes.has('cost_estimate_unknown')).toBe(true);
    expect(codes.has('limit_max_agent_calls')).toBe(false);
    expect(codes.has('limit_max_items')).toBe(false);
    expect(codes.has('cost_unknown')).toBe(false);

    const invalid = preflightWorkflow(foreach, {});
    expect(invalid.warnings.some((warning) => warning.code === 'invalid_inputs')).toBe(true);
  });
});
