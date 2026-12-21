import { describe, expect, test } from 'bun:test';
import { type WorkflowSpec, WorkflowSpecSchema } from '@harnesys/contracts';
import {
  expandWorkflowPreflight,
  type WorkflowSubflowResolution,
} from './workflow-preflight-expansion.ts';

const A_ID = '11111111-1111-4111-8111-111111111111';
const B_ID = '22222222-2222-4222-8222-222222222222';

function subflowSpec(workflowId: string, name = 'Parent'): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name },
    inputs: { type: 'object' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'call', type: 'subflow', workflowId, inputs: {} },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'call' },
        { id: 'e2', from: 'call', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

function scriptSpec(name: string): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name },
    inputs: { type: 'object', required: ['topic'] },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'run', type: 'script', command: 'echo ok' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'run' },
        { id: 'e2', from: 'run', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

describe('workflow preflight expansion', () => {
  test('ignores child invalid_inputs warnings while keeping child scripts', async () => {
    const specs = new Map<string, WorkflowSpec>([[B_ID, scriptSpec('Child')]]);
    const result = await expandWorkflowPreflight({
      spec: subflowSpec(B_ID),
      inputs: {},
      resolveSubflow: async (workflowId): Promise<WorkflowSubflowResolution> => {
        const spec = specs.get(workflowId);
        return spec === undefined ? { ok: false, missing: 'workflow' } : { ok: true, spec };
      },
    });
    expect(result.preflight.scripts).toHaveLength(1);
    expect(result.preflight.confirmationRequired).toBe(true);
    expect(result.preflight.warnings.some((warning) => warning.code === 'invalid_inputs')).toBe(
      false,
    );
  });

  test('reports subflow cycles and depth overflow as errors', async () => {
    const specs = new Map<string, WorkflowSpec>([
      [A_ID, subflowSpec(B_ID, 'A')],
      [B_ID, subflowSpec(A_ID, 'B')],
    ]);
    const cycle = await expandWorkflowPreflight({
      spec: subflowSpec(A_ID, 'Root'),
      inputs: {},
      resolveSubflow: async (workflowId): Promise<WorkflowSubflowResolution> => {
        const spec = specs.get(workflowId);
        return spec === undefined ? { ok: false, missing: 'workflow' } : { ok: true, spec };
      },
    });
    expect(cycle.preflight.warnings).toContainEqual(
      expect.objectContaining({ code: 'subflow_cycle', severity: 'error' }),
    );

    const depth = await expandWorkflowPreflight({
      spec: subflowSpec(B_ID, 'Root'),
      inputs: {},
      maxDepth: 1,
      resolveSubflow: async (workflowId): Promise<WorkflowSubflowResolution> => {
        const spec = specs.get(workflowId);
        return spec === undefined ? { ok: false, missing: 'workflow' } : { ok: true, spec };
      },
    });
    expect(depth.preflight.warnings).toContainEqual(
      expect.objectContaining({ code: 'subflow_depth_exceeded', severity: 'error' }),
    );
  });
});
