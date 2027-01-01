import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowLoopNode, WorkflowSpec } from '@harnesys/contracts';
import { resolveWorkflowNodeNavigation } from './graph-navigation';
import type { WorkflowSubflowCatalog } from './inline-subflow-types';

const LOOP: WorkflowLoopNode = {
  id: 'loop',
  type: 'loop',
  until: 'true',
  maxIterations: 3,
  errorMode: 'fail-fast',
  body: {
    nodes: [
      { id: 'ls', type: 'start' },
      { id: 'le', type: 'end' },
    ],
    edges: [{ id: 'e', from: 'ls', fromHandle: 'out', to: 'le' }],
  },
};

const ROOT_GRAPH: WorkflowGraph = {
  nodes: [
    { id: 'start', type: 'start' },
    LOOP,
    { id: 'sub', type: 'subflow', workflowId: 'child', inputs: {} },
    { id: 'end', type: 'end' },
  ],
  edges: [],
};

const CHILD_GRAPH: WorkflowGraph = {
  nodes: [{ id: 'cstart', type: 'start' }, LOOP, { id: 'cend', type: 'end' }],
  edges: [],
};

function specOf(graph: WorkflowGraph): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: 'Spec', tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph,
  };
}

const CATALOG: WorkflowSubflowCatalog = {
  child: {
    workflowId: 'child',
    name: 'Child',
    spec: specOf(CHILD_GRAPH),
    availability: 'available',
  },
};

describe('workflow node navigation', () => {
  test('resolves container and subflow targets from the root graph', () => {
    expect(
      resolveWorkflowNodeNavigation({
        graph: ROOT_GRAPH,
        workflowId: 'root',
        catalog: CATALOG,
        nodeId: 'loop',
        inlinePath: [],
      }),
    ).toEqual({
      kind: 'container',
      workflowId: 'root',
      drillPath: [{ nodeId: 'loop' }],
    });
    expect(
      resolveWorkflowNodeNavigation({
        graph: ROOT_GRAPH,
        workflowId: 'root',
        catalog: CATALOG,
        nodeId: 'sub',
        inlinePath: [],
      }),
    ).toMatchObject({ kind: 'subflow', workflowId: 'child', drillPath: [] });
  });

  test('resolves a container inside an expanded subflow preview to the subflow workflow', () => {
    expect(
      resolveWorkflowNodeNavigation({
        graph: ROOT_GRAPH,
        workflowId: 'root',
        catalog: CATALOG,
        nodeId: 'loop',
        inlinePath: ['sub'],
      }),
    ).toEqual({
      kind: 'container',
      workflowId: 'child',
      drillPath: [{ nodeId: 'loop' }],
    });
  });

  test('keeps the current drill path for a nested container', () => {
    expect(
      resolveWorkflowNodeNavigation({
        graph: LOOP.body,
        workflowId: 'root',
        baseDrillPath: [{ nodeId: 'loop' }],
        catalog: CATALOG,
        nodeId: 'inner',
        inlinePath: [],
      }),
    ).toBeNull();
    expect(
      resolveWorkflowNodeNavigation({
        graph: ROOT_GRAPH,
        workflowId: 'root',
        baseDrillPath: [{ nodeId: 'outer' }],
        catalog: CATALOG,
        nodeId: 'loop',
        inlinePath: [],
      }),
    ).toEqual({
      kind: 'container',
      workflowId: 'root',
      drillPath: [{ nodeId: 'outer' }, { nodeId: 'loop' }],
    });
  });
});
