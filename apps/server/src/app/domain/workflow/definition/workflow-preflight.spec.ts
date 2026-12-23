import { describe, expect, test } from 'bun:test';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import { buildWorkflowPreflight } from './workflow-preflight.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';

function minimalSpec() {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Audit' },
    phases: [{ id: 'scan', title: 'Scan' }],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    },
  });
}

function agentSpec() {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Audit' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'ask', type: 'agent', agentId: AGENT_ID, prompt: 'Check' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

function foreachSpec(options: { maxItems?: number; items?: string } = {}) {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Fanout' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'each',
          type: 'foreach',
          items: options.items ?? 'inputs.files',
          maxItems: options.maxItems ?? 10,
          body: {
            nodes: [
              { id: 'body-start', type: 'start' },
              { id: 'run', type: 'script', command: 'test -f "$FILE"', timeoutS: 30 },
              { id: 'body-end', type: 'end' },
            ],
            edges: [
              { id: 'be1', from: 'body-start', fromHandle: 'out', to: 'run' },
              { id: 'be2', from: 'run', fromHandle: 'out', to: 'body-end' },
            ],
          },
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'each' },
        { id: 'e2', from: 'each', fromHandle: 'done', to: 'done' },
      ],
    },
  });
}

function loopSpec(maxIterations: number) {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Loop' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'loop',
          type: 'loop',
          maxIterations,
          until: 'steps.inner.output.ok',
          body: {
            nodes: [
              { id: 'inner-start', type: 'start' },
              { id: 'inner', type: 'agent', agentId: AGENT_ID, prompt: 'Try' },
              { id: 'inner-end', type: 'end' },
            ],
            edges: [
              { id: 'ie1', from: 'inner-start', fromHandle: 'out', to: 'inner' },
              { id: 'ie2', from: 'inner', fromHandle: 'out', to: 'inner-end' },
            ],
          },
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'loop' },
        { id: 'e2', from: 'loop', fromHandle: 'done', to: 'done' },
      ],
    },
  });
}

describe('workflow preflight', () => {
  test('minimal spec has exact zero cost/agents and phases', () => {
    const result = buildWorkflowPreflight(minimalSpec());
    expect(result.phases).toEqual([{ id: 'scan', title: 'Scan' }]);
    expect(result.steps).toEqual({ kind: 'exact', value: 2 });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(result.costUsd).toEqual({ kind: 'exact', value: 0 });
    expect(result.agents).toEqual([]);
    expect(result.scripts).toEqual([]);
    expect(result.confirmationRequired).toBe(false);
    expect(result.limits.maxAgentCalls).toBe(1000);
  });

  test('deterministic transform workflow does not require confirmation', () => {
    const spec = WorkflowSpecSchema.parse({
      meta: { name: 'Transform' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'shape', type: 'transform', code: 'return { ok: true };' },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'shape' },
          { id: 'e2', from: 'shape', fromHandle: 'out', to: 'done' },
        ],
      },
    });
    const result = buildWorkflowPreflight(spec);
    expect(result.confirmationRequired).toBe(false);
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(result.scripts).toEqual([]);
  });

  test('agent spec reports exact calls and unknown cost warning', () => {
    const result = buildWorkflowPreflight(agentSpec());
    expect(result.steps).toEqual({ kind: 'exact', value: 3 });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 1 });
    expect(result.costUsd).toEqual({ kind: 'unknown' });
    expect(result.agents).toEqual([
      { agentId: AGENT_ID, nodeIds: ['ask'], calls: { kind: 'exact', value: 1 } },
    ]);
    expect(result.warnings.map((warning) => warning.code)).toContain('cost_estimate_unknown');
  });

  test('foreach uses a direct input array length when provided', () => {
    const result = buildWorkflowPreflight(foreachSpec(), { files: ['a', 'b', 'c'] });
    expect(result.steps).toEqual({ kind: 'exact', value: 12 });
    expect(result.scripts).toEqual([{ nodeId: 'run', command: 'test -f "$FILE"', timeoutS: 30 }]);
    expect(result.warnings).toEqual([]);
  });

  test('foreach without a known array is a range and warns on dynamic and large fanout', () => {
    const result = buildWorkflowPreflight(foreachSpec({ maxItems: 500 }));
    expect(result.steps).toEqual({ kind: 'range', min: 3, max: 1503 });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: 'dynamic_fanout', nodeId: 'each', severity: 'warning' }),
    );
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: 'large_fanout', nodeId: 'each', severity: 'warning' }),
    );
  });

  test('foreach input exceeding maxItems is an error warning', () => {
    const result = buildWorkflowPreflight(foreachSpec({ maxItems: 2 }), {
      files: ['a', 'b', 'c'],
    });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'foreach_items_exceed_max',
        nodeId: 'each',
        severity: 'error',
      }),
    );
  });

  test('foreach literal array gets an exact count without dynamic fanout warnings', () => {
    const result = buildWorkflowPreflight(foreachSpec({ items: '[1, 2, 3]', maxItems: 10 }));
    expect(result.steps).toEqual({ kind: 'exact', value: 12 });
    expect(result.warnings).toEqual([]);
    const exceeded = buildWorkflowPreflight(foreachSpec({ items: '[1, 2, 3]', maxItems: 2 }));
    expect(exceeded.warnings).toContainEqual(
      expect.objectContaining({
        code: 'foreach_items_exceed_max',
        nodeId: 'each',
        severity: 'error',
      }),
    );
  });

  test('loop expands range and warns about large iterations and runs', () => {
    const result = buildWorkflowPreflight(loopSpec(500));
    expect(result.steps).toEqual({ kind: 'range', min: 6, max: 1503 });
    expect(result.agentCalls).toEqual({ kind: 'range', min: 1, max: 500 });
    expect(result.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining(['large_loop', 'large_run']),
    );
  });

  test('agent call estimate above the hard limit is an error warning', () => {
    const items = Array.from({ length: 1001 }, (_, index) => index);
    const result = buildWorkflowPreflight(foreachSpec({ maxItems: 4096 }), { files: items });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(result.scripts).toHaveLength(1);
  });

  test('foreach with agents reports multiplied calls', () => {
    const spec = WorkflowSpecSchema.parse({
      meta: { name: 'Agent fanout' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'each',
            type: 'foreach',
            items: 'inputs.files',
            maxItems: 4096,
            body: {
              nodes: [
                { id: 'body-start', type: 'start' },
                { id: 'inner', type: 'agent', agentId: AGENT_ID, prompt: 'Check' },
                { id: 'body-end', type: 'end' },
              ],
              edges: [
                { id: 'ie1', from: 'body-start', fromHandle: 'out', to: 'inner' },
                { id: 'ie2', from: 'inner', fromHandle: 'out', to: 'body-end' },
              ],
            },
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'each' },
          { id: 'e2', from: 'each', fromHandle: 'done', to: 'done' },
        ],
      },
    });
    const items = Array.from({ length: 1001 }, (_, index) => index);
    const result = buildWorkflowPreflight(spec, { files: items });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 1001 });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: 'agent_calls_exceed_limit', severity: 'error' }),
    );
  });

  test('decision node counts as a step, not an agent call, and warns on default model', () => {
    const spec = WorkflowSpecSchema.parse({
      meta: { name: 'Decision' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'judge',
            type: 'decision',
            state: 'Check the artifact',
            questions: { pass: { type: 'boolean', instructions: 'Is it good?' } },
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      },
    });
    const result = buildWorkflowPreflight(spec);
    expect(result.steps).toEqual({ kind: 'exact', value: 3 });
    expect(result.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(result.agents).toEqual([]);
    expect(result.scripts).toEqual([]);
    expect(result.costUsd).toEqual({ kind: 'unknown' });
    expect(result.confirmationRequired).toBe(true);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'decision_model_default',
        nodeId: 'judge',
        severity: 'warning',
      }),
    );
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: 'cost_estimate_unknown', severity: 'warning' }),
    );

    const explicitSpec = WorkflowSpecSchema.parse({
      ...spec,
      graph: {
        ...spec.graph,
        nodes: spec.graph.nodes.map((node) =>
          node.id === 'judge'
            ? { ...node, model: { provider: 'openrouter', model: 'decider' } }
            : node,
        ),
      },
    });
    const explicit = buildWorkflowPreflight(explicitSpec);
    expect(explicit.steps).toEqual({ kind: 'exact', value: 3 });
    expect(explicit.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(explicit.costUsd).toEqual({ kind: 'unknown' });
    expect(explicit.warnings.some((warning) => warning.code === 'decision_model_default')).toBe(
      false,
    );
    expect(explicit.warnings.some((warning) => warning.code === 'cost_estimate_unknown')).toBe(
      true,
    );
  });
});
