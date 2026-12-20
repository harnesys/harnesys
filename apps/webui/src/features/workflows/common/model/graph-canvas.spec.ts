import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import {
  buildWorkflowCanvas,
  buildWorkflowCanvasEdges,
  buildWorkflowCanvasNodes,
  workflowCanvasNodeLabel,
} from './graph-canvas';

const START: WorkflowNode = { id: 'start', type: 'start' };
const BRANCH: WorkflowNode = {
  id: 'branch',
  label: 'Route',
  type: 'branch',
  cases: [
    { id: 'yes', when: 'x', label: 'Yes' },
    { id: 'no', when: 'y' },
  ],
};
const FOREACH: WorkflowNode = {
  id: 'each',
  type: 'foreach',
  items: 'inputs.items',
  body: { nodes: [START, { id: 'end', type: 'end' }], edges: [] },
  maxItems: 10,
  errorMode: 'fail-fast',
  streaming: false,
};
const END: WorkflowNode = { id: 'end', type: 'end' };
const GRAPH: WorkflowGraph = {
  nodes: [START, BRANCH, FOREACH, END],
  edges: [
    { id: 'e1', from: 'start', fromHandle: 'out', to: 'branch' },
    { id: 'e2', from: 'branch', fromHandle: 'case:yes', to: 'each' },
    { id: 'e3', from: 'branch', fromHandle: 'case:no', to: 'end' },
    { id: 'e4', from: 'each', fromHandle: 'error', to: 'end' },
    { id: 'bad', from: 'start', fromHandle: 'out', to: 'missing' },
  ],
  layout: { nodes: { start: { x: 5, y: 6 } } },
};

describe('workflow canvas builders', () => {
  test('builds nodes with saved positions, overlays, issues and drill metadata', () => {
    const nodes = buildWorkflowCanvasNodes({
      graph: GRAPH,
      rankdir: 'TB',
      positions: { branch: { x: 100, y: 200 } },
      overlays: {
        each: {
          status: 'running',
          attempt: 2,
          progress: { done: 3, total: 10, failed: 1, running: 2 },
        },
      },
      issues: [
        { nodeId: 'branch', message: 'branch has no default', severity: 'warning' },
        { nodeId: 'branch', message: 'duplicate case' },
      ],
    });
    expect(nodes.map((node) => node.id)).toEqual(['start', 'branch', 'each', 'end']);
    expect(nodes.every((node) => node.type === 'workflow-node')).toBe(true);
    expect(nodes.find((node) => node.id === 'start')?.position).toEqual({ x: 5, y: 6 });
    expect(nodes.find((node) => node.id === 'branch')?.position).toEqual({ x: 100, y: 200 });
    expect(nodes.find((node) => node.id === 'end')?.position).toEqual({ x: 0, y: 0 });
    const branch = nodes.find((node) => node.id === 'branch');
    expect(branch?.data.rankdir).toBe('TB');
    expect(branch?.data.issues).toEqual([
      { message: 'branch has no default', severity: 'warning' },
      { message: 'duplicate case', severity: 'error' },
    ]);
    const each = nodes.find((node) => node.id === 'each');
    expect(each?.data.overlay?.status).toBe('running');
    expect(each?.data.drillable).toBe(true);
    expect(each?.data.childCount).toBe(2);
    expect(workflowCanvasNodeLabel(BRANCH)).toBe('Route');
  });

  test('builds typed edges with labels, tones and derived live status', () => {
    const edges = buildWorkflowCanvasEdges({
      graph: GRAPH,
      overlays: {
        start: { status: 'ok' },
        branch: { status: 'running', locked: true },
        each: { status: 'failed' },
      },
      edgeOverlays: { e4: { active: true, status: 'running', locked: false } },
    });
    expect(edges.map((edge) => edge.id)).toEqual(['e1', 'e2', 'e3', 'e4']);
    const e1 = edges.find((edge) => edge.id === 'e1');
    expect(e1).toMatchObject({
      source: 'start',
      target: 'branch',
      sourceHandle: 'out',
      type: 'workflow-edge',
      data: { label: 'out', handle: 'out', tone: 'default', active: false, status: 'ok' },
    });
    const e2 = edges.find((edge) => edge.id === 'e2');
    expect(e2?.data).toMatchObject({
      label: 'Yes',
      tone: 'branch',
      active: true,
      status: 'running',
      locked: true,
    });
    const e4 = edges.find((edge) => edge.id === 'e4');
    expect(e4?.data).toMatchObject({
      label: 'error',
      tone: 'error',
      active: true,
      status: 'running',
      locked: false,
    });
  });

  test('buildWorkflowCanvas combines both lists', () => {
    const canvas = buildWorkflowCanvas({ graph: GRAPH });
    expect(canvas.nodes).toHaveLength(4);
    expect(canvas.edges).toHaveLength(4);
    expect(canvas.edges.every((edge) => edge.data?.tone !== undefined)).toBe(true);
  });
});
