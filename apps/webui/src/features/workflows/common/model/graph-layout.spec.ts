import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import { drillPathKey, isWorkflowContainer } from './graph-drill';
import {
  estimateWorkflowNodeSize,
  layoutWorkflowGraph,
  layoutWorkflowGraphAtPath,
  toWorkflowGraphLayout,
  WORKFLOW_NODE_CONTAINER_WIDTH,
  WORKFLOW_NODE_WIDTH,
} from './graph-layout';
import { workflowNodeHandles } from './node-handles';

const START: WorkflowNode = { id: 'start', type: 'start' };
const AGENT: WorkflowNode = {
  id: 'agent',
  type: 'agent',
  prompt: 'go',
  agentId: '11111111-1111-4111-8111-111111111111',
};
const END: WorkflowNode = { id: 'end', type: 'end' };
const BRANCH: WorkflowNode = {
  id: 'branch',
  type: 'branch',
  cases: [
    { id: 'a', when: 'true' },
    { id: 'b', when: 'false' },
  ],
};
const FOREACH: WorkflowNode = {
  id: 'each',
  type: 'foreach',
  items: 'inputs.items',
  body: { nodes: [START, AGENT, END], edges: [] },
  maxItems: 10,
  errorMode: 'fail-fast',
  streaming: false,
};
const GRAPH: WorkflowGraph = {
  nodes: [START, AGENT, BRANCH, FOREACH, END],
  edges: [
    { id: 'e1', from: 'start', fromHandle: 'out', to: 'agent' },
    { id: 'e2', from: 'agent', fromHandle: 'out', to: 'branch' },
    { id: 'e3', from: 'branch', fromHandle: 'case:a', to: 'each' },
    { id: 'e4', from: 'branch', fromHandle: 'case:b', to: 'end' },
    { id: 'e5', from: 'each', fromHandle: 'done', to: 'end' },
    { id: 'e6', from: 'missing', fromHandle: 'out', to: 'end' },
  ],
};

describe('workflow graph layout', () => {
  test('dagre places every node at finite coordinates', () => {
    const layout = layoutWorkflowGraph(GRAPH);
    expect(layout.rankdir).toBe('LR');
    expect(Object.keys(layout.positions).sort()).toEqual([
      'agent',
      'branch',
      'each',
      'end',
      'start',
    ]);
    for (const position of Object.values(layout.positions)) {
      expect(Number.isFinite(position.x)).toBe(true);
      expect(Number.isFinite(position.y)).toBe(true);
    }
    expect(layout.positions.agent?.x).toBeGreaterThan(layout.positions.start?.x ?? 0);
    expect(layout.savedNodeIds).toEqual([]);
  });

  test('supports TB layout and empty graphs', () => {
    const layout = layoutWorkflowGraph(GRAPH, { rankdir: 'TB' });
    expect(layout.rankdir).toBe('TB');
    expect(layout.positions.end?.y).toBeGreaterThan(layout.positions.start?.y ?? 0);
    expect(layoutWorkflowGraph({ nodes: [], edges: [] }).positions).toEqual({});
  });

  test('preserves saved positions and can ignore them for re-layout', () => {
    const saved: WorkflowGraph = {
      ...GRAPH,
      layout: { nodes: { agent: { x: 111, y: 222 }, ghost: { x: 1, y: 2 } } },
    };
    const preserved = layoutWorkflowGraph(saved);
    expect(preserved.positions.agent).toEqual({ x: 111, y: 222 });
    expect(preserved.savedNodeIds).toEqual(['agent']);
    expect(preserved.positions.start).toBeDefined();
    const fresh = layoutWorkflowGraph(saved, { useSavedPositions: false });
    expect(fresh.positions.agent).not.toEqual({ x: 111, y: 222 });
    expect(fresh.savedNodeIds).toEqual([]);
  });

  test('container nodes are wider and branch nodes grow with ports', () => {
    expect(isWorkflowContainer(FOREACH)).toBe(true);
    expect(estimateWorkflowNodeSize(FOREACH).width).toBe(WORKFLOW_NODE_CONTAINER_WIDTH);
    expect(estimateWorkflowNodeSize(START).width).toBe(WORKFLOW_NODE_WIDTH);
    expect(estimateWorkflowNodeSize(BRANCH).height).toBeGreaterThan(
      estimateWorkflowNodeSize(AGENT).height,
    );
    expect(workflowNodeHandles(BRANCH)).toHaveLength(3);
  });

  test('layouts a nested drill path and round-trips saved layout', () => {
    const nested = layoutWorkflowGraphAtPath(GRAPH, [{ nodeId: 'each' }]);
    expect(nested).not.toBeNull();
    expect(Object.keys(nested?.layout.positions ?? {}).sort()).toEqual(['agent', 'end', 'start']);
    expect(layoutWorkflowGraphAtPath(GRAPH, [{ nodeId: 'nope' }])).toBeNull();
    expect(drillPathKey([{ nodeId: 'each' }])).toBe('each');
    expect(toWorkflowGraphLayout({ a: { x: 1, y: 2 }, b: { x: Number.NaN, y: 0 } })).toEqual({
      nodes: { a: { x: 1, y: 2 } },
    });
  });
});
