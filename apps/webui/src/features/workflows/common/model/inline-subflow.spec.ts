// biome-ignore-all lint/style/noExcessiveLinesPerFile: inline model cases cover subflows and nested containers together
import { describe, expect, test } from 'bun:test';
import type {
  SubflowNode,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';
import { buildWorkflowInlineCanvas } from './inline-subflow-canvas';
import {
  buildWorkflowInlineModel,
  computeWorkflowInlineFocus,
  resolveWorkflowInlineEdgeSelection,
  resolveWorkflowInlineSelection,
} from './inline-subflow-model';
import { WORKFLOW_INLINE_DIM_OPACITY, type WorkflowSubflowCatalog } from './inline-subflow-types';

function specOf(nodes: WorkflowNode[], edges: WorkflowEdge[] = []): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: 'Spec', tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph: { nodes, edges },
  };
}

function subflow(id: string, workflowId: string, versionId?: string): SubflowNode {
  return {
    id,
    type: 'subflow',
    workflowId,
    inputs: {},
    ...(versionId === undefined ? {} : { versionId }),
  };
}

const CHILD_GRAPH: WorkflowGraph = {
  nodes: [
    { id: 'cstart', type: 'start' },
    {
      id: 'agent',
      type: 'agent',
      prompt: 'go',
      agentId: '11111111-1111-4111-8111-111111111111',
    },
    { id: 'cend', type: 'end' },
  ],
  edges: [
    { id: 'ce1', from: 'cstart', fromHandle: 'out', to: 'agent' },
    { id: 'ce2', from: 'agent', fromHandle: 'out', to: 'cend' },
  ],
};

const CHILD_SOURCE = {
  workflowId: 'child',
  name: 'Child Flow',
  spec: specOf(CHILD_GRAPH.nodes, CHILD_GRAPH.edges),
  availability: 'available' as const,
};

const PARENT_GRAPH: WorkflowGraph = {
  nodes: [{ id: 'start', type: 'start' }, subflow('sub', 'child'), { id: 'end', type: 'end' }],
  edges: [
    { id: 'e1', from: 'start', fromHandle: 'out', to: 'sub' },
    { id: 'e2', from: 'sub', fromHandle: 'out', to: 'end' },
  ],
};

function expandedModel(catalog: WorkflowSubflowCatalog = { child: CHILD_SOURCE }) {
  return buildWorkflowInlineModel({
    graph: PARENT_GRAPH,
    catalog,
    rootWorkflowId: 'root',
  });
}

describe('workflow inline subflow model', () => {
  test('expands subflow inline inside a frame with contained children', () => {
    const model = expandedModel();
    expect(model.nodes.map((node) => node.id)).toEqual([
      'start',
      'sub',
      'end',
      'sub/cstart',
      'sub/agent',
      'sub/cend',
    ]);
    expect(model.groups).toHaveLength(1);
    const group = model.groups[0];
    expect(group?.id).toBe('sub');
    expect(group?.workflowName).toBe('Child Flow');
    expect(group?.childNodeCount).toBe(3);
    expect(group?.directChildIds).toEqual(['sub/cstart', 'sub/agent', 'sub/cend']);
    expect(group?.frame.headerHeight).toBeGreaterThan(0);
    const subNode = model.nodes.find((node) => node.id === 'sub');
    expect(subNode?.subflow?.state).toBe('expanded');
    expect(subNode?.size).toEqual({ width: group?.frame.width, height: group?.frame.height });
    expect(model.nodes.find((node) => node.id === 'start')?.readOnly).toBe(false);
    expect(model.nodes.find((node) => node.id === 'sub/agent')?.readOnly).toBe(true);
    expect(model.nodes.find((node) => node.id === 'sub/agent')?.ancestorGroupIds).toEqual(['sub']);
    for (const childId of ['sub/cstart', 'sub/agent', 'sub/cend']) {
      const child = model.nodes.find((node) => node.id === childId);
      expect(child).toBeDefined();
      if (child === undefined || group === undefined) {
        continue;
      }
      expect(child.position.x).toBeGreaterThanOrEqual(group.position.x);
      expect(child.position.y).toBeGreaterThanOrEqual(group.position.y + group.frame.headerHeight);
      expect(child.position.x + child.size.width).toBeLessThanOrEqual(
        group.position.x + group.frame.width,
      );
      expect(child.position.y + child.size.height).toBeLessThanOrEqual(
        group.position.y + group.frame.height,
      );
    }
    expect(model.edges.map((edge) => edge.id)).toEqual(['e1', 'e2', 'sub/ce1', 'sub/ce2']);
    expect(model.edges.find((edge) => edge.id === 'sub/ce1')).toMatchObject({
      source: 'sub/cstart',
      target: 'sub/agent',
      containingGroupId: 'sub',
    });
  });

  test('collapses and expands by path key with node counts', () => {
    const model = buildWorkflowInlineModel({
      graph: PARENT_GRAPH,
      catalog: { child: CHILD_SOURCE },
      collapsed: ['sub'],
    });
    expect(model.groups).toEqual([]);
    expect(model.nodes.map((node) => node.id)).toEqual(['start', 'sub', 'end']);
    expect(model.nodes.find((node) => node.id === 'sub')?.subflow).toMatchObject({
      state: 'collapsed',
      childNodeCount: 3,
      availability: 'available',
    });
  });

  test('recursively expands nested subflows with deterministic path ids', () => {
    const grand = specOf([
      { id: 'gstart', type: 'start' },
      { id: 'gend', type: 'end' },
    ]);
    const middle = specOf([
      { id: 'mstart', type: 'start' },
      subflow('inner', 'grand'),
      { id: 'mend', type: 'end' },
    ]);
    const model = buildWorkflowInlineModel({
      graph: { nodes: [subflow('sub', 'child')], edges: [] },
      catalog: {
        child: { workflowId: 'child', name: 'Child', spec: middle, availability: 'available' },
        grand: { workflowId: 'grand', name: 'Grand', spec: grand, availability: 'available' },
      },
    });
    expect(model.groups.map((group) => group.id)).toEqual(['sub', 'sub/inner']);
    expect(model.nodes.map((node) => node.id)).toContain('sub/inner/gstart');
    expect(model.groups[1]?.depth).toBe(1);
    expect(model.nodes.find((node) => node.id === 'sub/inner')?.readOnly).toBe(true);
  });

  test('returns compact unavailable views for missing, draft, cycle and depth limit', () => {
    const missing = buildWorkflowInlineModel({ graph: PARENT_GRAPH });
    expect(missing.nodes.find((node) => node.id === 'sub')?.subflow).toMatchObject({
      state: 'unavailable',
      availability: 'missing',
    });
    expect(missing.groups).toEqual([]);

    const draft = expandedModel({
      child: { ...CHILD_SOURCE, availability: 'draft' },
    });
    expect(draft.nodes.find((node) => node.id === 'sub')?.subflow).toMatchObject({
      state: 'unavailable',
      availability: 'draft',
    });
    expect(draft.nodes.find((node) => node.id === 'sub')?.subflow?.message).toContain('draft');

    const backRef = specOf([subflow('back', 'root')]);
    const cycle = buildWorkflowInlineModel({
      graph: PARENT_GRAPH,
      rootWorkflowId: 'root',
      catalog: {
        child: {
          workflowId: 'child',
          name: 'Child',
          spec: backRef,
          availability: 'available',
        },
      },
    });
    expect(cycle.nodes.find((node) => node.id === 'sub/back')?.subflow).toMatchObject({
      state: 'unavailable',
      availability: 'cycle',
    });
    expect(cycle.groups.map((group) => group.id)).toEqual(['sub']);

    const nested = specOf([subflow('inner', 'grand')]);
    const depth = buildWorkflowInlineModel({
      graph: { nodes: [subflow('sub', 'child')], edges: [] },
      maxDepth: 1,
      catalog: {
        child: { workflowId: 'child', spec: nested, availability: 'available' },
        grand: {
          workflowId: 'grand',
          spec: specOf([{ id: 's', type: 'start' }]),
          availability: 'available',
        },
      },
    });
    expect(depth.nodes.find((node) => node.id === 'sub/inner')?.subflow).toMatchObject({
      state: 'unavailable',
      availability: 'depth-limit',
    });
  });

  test('expands loop and parallel container bodies inline and keeps collapsed info', () => {
    const loopGraph: WorkflowGraph = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'loop',
          label: 'Loop body',
          type: 'loop',
          until: 'true',
          maxIterations: 2,
          errorMode: 'fail-fast',
          body: {
            nodes: [
              { id: 'ls', type: 'start' },
              { id: 'le', type: 'end' },
            ],
            edges: [{ id: 'le1', from: 'ls', fromHandle: 'out', to: 'le' }],
          },
        },
        { id: 'end', type: 'end' },
      ],
      edges: [],
    };
    const collapsed = buildWorkflowInlineModel({ graph: loopGraph, expandByDefault: false });
    expect(collapsed.groups).toEqual([]);
    expect(collapsed.nodes.find((node) => node.id === 'loop')?.container).toMatchObject({
      state: 'collapsed',
      childNodeCount: 2,
    });
    const expanded = buildWorkflowInlineModel({
      graph: loopGraph,
      expanded: ['loop'],
      expandByDefault: false,
    });
    const group = expanded.groups.find((entry) => entry.id === 'loop');
    expect(group?.kind).toBe('container');
    expect(group?.directChildIds).toEqual(['loop/ls', 'loop/le']);
    expect(expanded.nodes.find((node) => node.id === 'loop/ls')?.ancestorGroupIds).toEqual([
      'loop',
    ]);
    expect(expanded.edges.find((edge) => edge.id === 'loop/le1')).toMatchObject({
      source: 'loop/ls',
      target: 'loop/le',
      containingGroupId: 'loop',
    });
  });

  test('expands parallel branches under one container group', () => {
    const parallelGraph: WorkflowGraph = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'par',
          type: 'parallel',
          errorMode: 'fail-fast',
          branches: [
            {
              id: 'a',
              graph: {
                nodes: [
                  { id: 'as', type: 'start' },
                  { id: 'ae', type: 'end' },
                ],
                edges: [],
              },
            },
            {
              id: 'b',
              graph: {
                nodes: [
                  { id: 'bs', type: 'start' },
                  { id: 'be', type: 'end' },
                ],
                edges: [],
              },
            },
          ],
        },
        { id: 'end', type: 'end' },
      ],
      edges: [],
    };
    const model = buildWorkflowInlineModel({
      graph: parallelGraph,
      expanded: ['par'],
      expandByDefault: false,
    });
    const group = model.groups.find((entry) => entry.id === 'par');
    expect(group?.kind).toBe('container');
    expect(group?.branchCount).toBe(2);
    expect(group?.directChildIds).toEqual(['par/a/as', 'par/a/ae', 'par/b/bs', 'par/b/be']);
    expect(model.nodes.find((node) => node.id === 'par/a/as')?.ancestorGroupIds).toEqual(['par']);
    expect(model.nodes.find((node) => node.id === 'par/b/bs')?.ancestorGroupIds).toEqual(['par']);
  });

  test('resolves version-specific catalog entries and root saved positions', () => {
    const v2 = specOf([{ id: 'v2start', type: 'start' }]);
    const withVersion = buildWorkflowInlineModel({
      graph: { nodes: [subflow('sub', 'child', 'v2')], edges: [] },
      catalog: {
        child: CHILD_SOURCE,
        'child:v2': { workflowId: 'child', versionId: 'v2', spec: v2, availability: 'available' },
      },
    });
    expect(withVersion.nodes.map((node) => node.id)).toEqual(['sub', 'sub/v2start']);
    const saved = buildWorkflowInlineModel({
      graph: {
        ...PARENT_GRAPH,
        layout: { nodes: { start: { x: 500, y: 300 } } },
      },
      catalog: { child: CHILD_SOURCE },
      positions: { sub: { x: 900, y: 400 } },
    });
    expect(saved.nodes.find((node) => node.id === 'start')?.position).toEqual({ x: 500, y: 300 });
    expect(saved.nodes.find((node) => node.id === 'sub')?.position).toEqual({ x: 900, y: 400 });
  });

  test('computes focus dimming for child nodes and restores overview for headers/root', () => {
    const model = expandedModel();
    const focus = computeWorkflowInlineFocus(model, 'sub/agent');
    expect(focus.focusGroupId).toBe('sub');
    expect(focus.focusedPath).toEqual(['sub']);
    expect(focus.focusedNodeIds.sort()).toEqual(['sub', 'sub/agent', 'sub/cend', 'sub/cstart']);
    expect(focus.dimmedNodeIds.sort()).toEqual(['end', 'start']);
    expect(focus.focusedEdgeIds.sort()).toEqual(['sub/ce1', 'sub/ce2']);
    expect(focus.dimmedEdgeIds.sort()).toEqual(['e1', 'e2']);
    expect(computeWorkflowInlineFocus(model, 'sub').dimmedNodeIds).toEqual([]);
    expect(computeWorkflowInlineFocus(model, 'start').dimmedNodeIds).toEqual([]);
    expect(computeWorkflowInlineFocus(model, null).dimmedNodeIds).toEqual([]);
  });

  test('focus on a nested subflow dims outer siblings and ancestor frames stay visible', () => {
    const middle = specOf(
      [{ id: 'mstart', type: 'start' }, subflow('inner', 'grand'), { id: 'mend', type: 'end' }],
      [
        { id: 'me1', from: 'mstart', fromHandle: 'out', to: 'inner' },
        { id: 'me2', from: 'inner', fromHandle: 'out', to: 'mend' },
      ],
    );
    const grand = specOf(
      [
        { id: 'gstart', type: 'start' },
        {
          id: 'gagent',
          type: 'agent',
          prompt: 'go',
          agentId: '11111111-1111-4111-8111-111111111111',
        },
        { id: 'gend', type: 'end' },
      ],
      [
        { id: 'ge1', from: 'gstart', fromHandle: 'out', to: 'gagent' },
        { id: 'ge2', from: 'gagent', fromHandle: 'out', to: 'gend' },
      ],
    );
    const model = buildWorkflowInlineModel({
      graph: { nodes: [subflow('sub', 'child')], edges: [] },
      catalog: {
        child: { workflowId: 'child', name: 'Child', spec: middle, availability: 'available' },
        grand: { workflowId: 'grand', name: 'Grand', spec: grand, availability: 'available' },
      },
    });
    const focus = computeWorkflowInlineFocus(model, 'sub/inner/gagent');
    expect(focus.focusGroupId).toBe('sub/inner');
    expect(focus.focusedPath).toEqual(['sub', 'sub/inner']);
    expect(focus.focusedNodeIds).toContain('sub');
    expect(focus.focusedNodeIds).toContain('sub/inner');
    expect(focus.focusedNodeIds).toContain('sub/inner/gagent');
    expect(focus.dimmedNodeIds).toContain('sub/mstart');
    expect(focus.dimmedNodeIds).toContain('sub/mend');
    expect(focus.focusedEdgeIds.sort()).toEqual(['sub/inner/ge1', 'sub/inner/ge2']);
    expect(focus.dimmedEdgeIds).toContain('sub/me1');
    expect(computeWorkflowInlineFocus(model, 'sub/inner').dimmedNodeIds).toEqual([]);
  });

  test('resolves read-only selections and open-subflow targets', () => {
    const model = expandedModel();
    const child = resolveWorkflowInlineSelection(model, 'sub/agent');
    expect(child).toMatchObject({
      readOnly: true,
      openWorkflowId: 'child',
      subflowId: 'sub',
      subflowName: 'Child Flow',
      isGroup: false,
    });
    const group = resolveWorkflowInlineSelection(model, 'sub');
    expect(group).toMatchObject({ readOnly: false, isGroup: true, openWorkflowId: 'child' });
    expect(resolveWorkflowInlineSelection(model, 'start')?.openWorkflowId).toBeNull();
    expect(resolveWorkflowInlineEdgeSelection(model, 'sub/ce1')).toMatchObject({
      readOnly: true,
      openWorkflowId: 'child',
      subflowId: 'sub',
    });
    expect(resolveWorkflowInlineEdgeSelection(model, 'e1')).toMatchObject({
      readOnly: false,
      openWorkflowId: null,
    });
  });

  test('builds canvas nodes/edges with inline meta, overlays and focus opacity', () => {
    const result = buildWorkflowInlineCanvas({
      graph: PARENT_GRAPH,
      catalog: { child: CHILD_SOURCE },
      selectedNodeId: 'sub/agent',
      overlays: { 'sub/agent': { status: 'running' } },
      issues: [{ nodeId: 'start', message: 'problem' }],
    });
    expect(result.focus.dimmedNodeIds).toEqual(['start', 'end']);
    const subGroupNode = result.nodes.find((node) => node.id === 'sub');
    expect(subGroupNode?.data.inline?.subflow?.state).toBe('expanded');
    expect(subGroupNode?.style?.width).toBe(result.model.groups[0]?.frame.width);
    const childNode = result.nodes.find((node) => node.id === 'sub/agent');
    expect(childNode?.data.readOnly).toBe(true);
    expect(childNode?.data.overlay?.status).toBe('running');
    expect(childNode?.draggable).toBe(false);
    const startNode = result.nodes.find((node) => node.id === 'start');
    expect(startNode?.style?.opacity).toBe(WORKFLOW_INLINE_DIM_OPACITY);
    expect(startNode?.data.issues).toHaveLength(1);
    expect(result.edges.find((edge) => edge.id === 'e1')?.data?.dimmed).toBe(true);
    expect(result.edges.find((edge) => edge.id === 'sub/ce1')?.data?.dimmed).toBeUndefined();
  });
});
