import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import { buildWorkflowContainerRows } from './workflow-container-tree';

const SPEC: WorkflowSpec = {
  schemaVersion: 1,
  meta: { name: 'Spec', tags: [] },
  inputs: {},
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start', type: 'start' },
      {
        id: 'outer',
        label: 'Outer loop',
        type: 'loop',
        until: 'true',
        maxIterations: 2,
        errorMode: 'fail-fast',
        body: {
          nodes: [
            {
              id: 'inner',
              type: 'foreach',
              items: 'inputs.items',
              errorMode: 'fail-fast',
              maxItems: 5,
              streaming: false,
              body: { nodes: [], edges: [] },
            },
          ],
          edges: [],
        },
      },
      { id: 'end', type: 'end' },
    ],
    edges: [],
  },
};

describe('workflow container sidebar rows', () => {
  test('lists container drill levels with nested children and paths', () => {
    const rows = buildWorkflowContainerRows(SPEC, 'root');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      nodeId: 'outer',
      label: 'Outer loop',
      nodeType: 'loop',
      drillPath: [{ nodeId: 'outer' }],
    });
    expect(rows[0]?.children).toHaveLength(1);
    expect(rows[0]?.children[0]).toMatchObject({
      nodeId: 'inner',
      nodeType: 'foreach',
      drillPath: [{ nodeId: 'outer' }, { nodeId: 'inner' }],
    });
  });
});
