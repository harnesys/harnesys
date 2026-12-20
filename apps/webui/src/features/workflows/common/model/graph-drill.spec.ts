import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import {
  drillBreadcrumbs,
  drillIntoContainer,
  drillPathKey,
  drillTargetsForNode,
  findWorkflowNode,
  graphAtDrillPath,
  isWorkflowBodyContainer,
  isWorkflowContainer,
  workflowContainerChildCount,
  workflowContainerSummary,
  workflowNodeLabel,
} from './graph-drill';

const START: WorkflowNode = { id: 'start', type: 'start' };
const END: WorkflowNode = { id: 'end', type: 'end' };
const INNER_AGENT: WorkflowNode = {
  id: 'inner-agent',
  type: 'agent',
  prompt: 'inner',
  agentId: '11111111-1111-4111-8111-111111111111',
};
const LEAF_GRAPH: WorkflowGraph = { nodes: [START, END], edges: [] };
const BRANCH_A_GRAPH: WorkflowGraph = { nodes: [START, INNER_AGENT, END], edges: [] };
const FOREACH: WorkflowNode = {
  id: 'each',
  label: 'Audit files',
  type: 'foreach',
  items: 'inputs.files',
  body: LEAF_GRAPH,
  maxItems: 10,
  errorMode: 'fail-fast',
  streaming: false,
};
const PARALLEL: WorkflowNode = {
  id: 'par',
  label: 'Fan out',
  type: 'parallel',
  errorMode: 'fail-fast',
  branches: [
    { id: 'a', graph: BRANCH_A_GRAPH },
    { id: 'b', label: 'Branch B', graph: LEAF_GRAPH },
  ],
};
const SUBFLOW: WorkflowNode = {
  id: 'sub',
  type: 'subflow',
  workflowId: '22222222-2222-4222-8222-222222222222',
  inputs: {},
};
const ROOT: WorkflowGraph = {
  nodes: [START, FOREACH, PARALLEL, SUBFLOW, END],
  edges: [],
};

describe('workflow graph drill-in', () => {
  test('classifies containers and labels', () => {
    expect(isWorkflowBodyContainer(FOREACH)).toBe(true);
    expect(isWorkflowBodyContainer(PARALLEL)).toBe(true);
    expect(isWorkflowContainer(SUBFLOW)).toBe(true);
    expect(isWorkflowBodyContainer(SUBFLOW)).toBe(false);
    expect(isWorkflowContainer(START)).toBe(false);
    expect(workflowNodeLabel({ id: 'x', type: 'note', text: 't', level: 'info' })).toBe('x');
    expect(workflowNodeLabel(FOREACH)).toBe('Audit files');
  });

  test('container summaries and child counts', () => {
    expect(workflowContainerChildCount(FOREACH)).toBe(2);
    expect(workflowContainerChildCount(PARALLEL)).toBe(5);
    expect(workflowContainerChildCount(SUBFLOW)).toBe(0);
    expect(workflowContainerSummary(FOREACH)).toBe('body: 2 nodes');
    expect(workflowContainerSummary(PARALLEL)).toBe('2 branches');
    expect(workflowContainerSummary(SUBFLOW)).toBe('subflow');
    expect(workflowContainerSummary(START)).toBe('');
  });

  test('drill targets expose parallel branches and loop bodies', () => {
    expect(drillTargetsForNode(PARALLEL)).toEqual([
      { step: { nodeId: 'par', branchId: 'a' }, label: 'Fan out / a', childCount: 3 },
      { step: { nodeId: 'par', branchId: 'b' }, label: 'Fan out / Branch B', childCount: 2 },
    ]);
    expect(drillTargetsForNode(FOREACH)).toEqual([
      { step: { nodeId: 'each' }, label: 'Audit files', childCount: 2 },
    ]);
    expect(drillTargetsForNode(SUBFLOW)).toEqual([]);
  });

  test('walks nested graphs and rejects invalid paths', () => {
    expect(drillPathKey([])).toBe('');
    expect(drillPathKey([{ nodeId: 'par', branchId: 'a' }])).toBe('par@a');
    expect(drillPathKey([{ nodeId: 'each' }])).toBe('each');
    expect(graphAtDrillPath(ROOT, [])).toBe(ROOT);
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'each' }])).toBe(LEAF_GRAPH);
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'par', branchId: 'a' }])).toBe(BRANCH_A_GRAPH);
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'par' }])).toBeNull();
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'par', branchId: 'nope' }])).toBeNull();
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'sub' }])).toBeNull();
    expect(graphAtDrillPath(ROOT, [{ nodeId: 'missing' }])).toBeNull();
    expect(
      graphAtDrillPath(ROOT, [{ nodeId: 'par', branchId: 'a' }, { nodeId: 'inner-agent' }]),
    ).toBeNull();
  });

  test('drillIntoContainer resolves body graphs', () => {
    const next = drillIntoContainer(ROOT, 'par', 'b');
    expect(next?.graph).toBe(LEAF_GRAPH);
    expect(next?.step).toEqual({ nodeId: 'par', branchId: 'b' });
    expect(next?.label).toBe('Fan out / Branch B');
    expect(drillIntoContainer(ROOT, 'each')).toMatchObject({ step: { nodeId: 'each' } });
    expect(drillIntoContainer(ROOT, 'each', 'a')).toBeNull();
    expect(drillIntoContainer(ROOT, 'missing')).toBeNull();
    expect(findWorkflowNode(ROOT, 'par')).toBe(PARALLEL);
    expect(findWorkflowNode(ROOT, 'missing')).toBeNull();
  });

  test('breadcrumbs stop at the first invalid step', () => {
    expect(drillBreadcrumbs(ROOT, [])).toEqual([{ key: 'root', label: 'Root', path: [] }]);
    const crumbs = drillBreadcrumbs(ROOT, [{ nodeId: 'par', branchId: 'a' }, { nodeId: 'nope' }]);
    expect(crumbs).toEqual([
      { key: 'root', label: 'Root', path: [] },
      {
        key: 'par@a',
        label: 'Fan out / a',
        path: [{ nodeId: 'par', branchId: 'a' }],
      },
    ]);
    expect(drillBreadcrumbs(ROOT, [{ nodeId: 'each' }], 'Workflow')[1]?.label).toBe('Audit files');
  });
});
