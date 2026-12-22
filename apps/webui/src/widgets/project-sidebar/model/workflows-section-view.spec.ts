import { describe, expect, test } from 'bun:test';
import type {
  WorkflowDefinition,
  WorkflowGraph,
  WorkflowNode,
  WorkflowRun,
  WorkflowSpec,
} from '@harnesys/contracts';
import { buildWorkflowTree, type WorkflowTreeNode } from '@/features/workflows/library';
import {
  buildWorkflowSidebarView,
  workflowRowTestId,
  workflowRunRowTestId,
  workflowRunsRowExpansion,
  workflowSubflowBadgeCount,
  workflowTreeRowExpansion,
} from './workflows-section-view';

function treeNode(overrides: Partial<WorkflowTreeNode> = {}): WorkflowTreeNode {
  return {
    key: 'root',
    definitionId: 'root',
    definition: null,
    label: 'Root',
    availability: 'missing',
    subflowCount: 0,
    cycle: false,
    truncated: false,
    children: [],
    ...overrides,
  };
}

describe('workflows sidebar tree view', () => {
  test('expands parents by default, respects collapse and search', () => {
    const node = treeNode({ children: [treeNode({ key: 'child' })] });
    expect(workflowTreeRowExpansion(node, [], false)).toEqual({
      hasChildren: true,
      expanded: true,
      showChildren: true,
    });
    expect(workflowTreeRowExpansion(node, ['root'], false)).toEqual({
      hasChildren: true,
      expanded: false,
      showChildren: false,
    });
    expect(workflowTreeRowExpansion(node, ['root'], true)).toEqual({
      hasChildren: true,
      expanded: true,
      showChildren: true,
    });
    expect(workflowTreeRowExpansion(treeNode(), [], false)).toEqual({
      hasChildren: false,
      expanded: false,
      showChildren: false,
    });
  });

  test('computes subflow badges and stable row test ids', () => {
    const missing = treeNode({ subflowCount: 2 });
    expect(workflowSubflowBadgeCount(missing)).toBe(2);
    expect(workflowSubflowBadgeCount(treeNode({ children: [treeNode({ key: 'child' })] }))).toBe(1);
    expect(workflowRowTestId(missing)).toBe('workflow-row-missing-root');
    const definition: WorkflowDefinition = {
      id: 'wf-1',
      orgId: 'org-1',
      slug: 'wf',
      name: 'Workflow',
      description: '',
      tags: [],
      status: 'active',
      activeVersionId: null,
      archivedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(workflowRowTestId(treeNode({ definitionId: 'wf-1', definition }))).toBe(
      'workflow-row-wf-1',
    );
  });

  test('toggles run rows independently from the tree and forces them open on search', () => {
    const runs = [run('run-1', 'wf-1')];
    expect(workflowRunsRowExpansion([], [], 'wf-1', false)).toEqual({
      hasRuns: false,
      expanded: false,
      showRuns: false,
    });
    expect(workflowRunsRowExpansion(runs, [], 'wf-1', false)).toEqual({
      hasRuns: true,
      expanded: true,
      showRuns: true,
    });
    expect(workflowRunsRowExpansion(runs, ['wf-1'], 'wf-1', false)).toEqual({
      hasRuns: true,
      expanded: false,
      showRuns: false,
    });
    expect(workflowRunsRowExpansion(runs, ['wf-1'], 'wf-1', true)).toEqual({
      hasRuns: true,
      expanded: true,
      showRuns: true,
    });
  });

  test('attaches runs to nested subflow occurrences and filters both trees and runs by search', () => {
    const parent = workflowDefinition('parent', 'Parent', ['child']);
    const child = workflowDefinition('child', 'Child');
    const solo = workflowDefinition('solo', 'Solo');
    const tree = buildWorkflowTree([child, parent, solo]);
    const runs = [
      run('run-parent', 'parent'),
      run('run-child', 'child', { parentRunId: 'run-parent' }),
      run('run-solo', 'solo'),
    ];

    const full = buildWorkflowSidebarView(tree, runs, '');
    expect(full.tree.map((node) => node.definitionId)).toEqual(['parent', 'solo']);
    expect(full.runsByNodeKey.get('parent')?.map((item) => item.id)).toEqual(['run-parent']);
    expect(full.runsByNodeKey.get('parent/child')?.map((item) => item.id)).toEqual(['run-child']);
    expect(full.runsByNodeKey.get('solo')?.map((item) => item.id)).toEqual(['run-solo']);

    const childMatch = buildWorkflowSidebarView(tree, runs, 'Child');
    expect(childMatch.tree.map((node) => node.definitionId)).toEqual(['parent']);
    expect(childMatch.tree[0]?.matched).toBe(false);
    expect(childMatch.tree[0]?.children.map((node) => node.definitionId)).toEqual(['child']);
    expect(childMatch.tree[0]?.children[0]?.matched).toBe(true);
    expect(childMatch.runsByNodeKey.get('parent')).toEqual([]);
    expect(childMatch.runsByNodeKey.get('parent/child')?.map((item) => item.id)).toEqual([
      'run-child',
    ]);

    const parentMatch = buildWorkflowSidebarView(tree, runs, 'Parent');
    expect(parentMatch.tree[0]?.matched).toBe(true);
    expect(parentMatch.tree[0]?.children).toHaveLength(1);
    expect(parentMatch.runsByNodeKey.get('parent')?.map((item) => item.id)).toEqual(['run-parent']);
    expect(parentMatch.runsByNodeKey.get('parent/child')?.map((item) => item.id)).toEqual([
      'run-child',
    ]);

    const runMatch = buildWorkflowSidebarView(tree, runs, 'run-child');
    expect(runMatch.tree.map((node) => node.definitionId)).toEqual(['parent']);
    expect(runMatch.tree[0]?.children.map((node) => node.definitionId)).toEqual(['child']);
    expect(runMatch.runsByNodeKey.get('parent')).toEqual([]);
    expect(runMatch.runsByNodeKey.get('parent/child')?.map((item) => item.id)).toEqual([
      'run-child',
    ]);
  });

  test('builds occurrence-specific run row test ids', () => {
    const root = treeNode({ key: 'wf-1', definitionId: 'wf-1' });
    const nested = treeNode({ key: 'parent/wf-1', definitionId: 'wf-1' });
    expect(workflowRunRowTestId(root, 'run-1')).toBe('workflow-run-row-run-1');
    expect(workflowRunRowTestId(nested, 'run-1')).toBe('workflow-run-row-parent/wf-1-run-1');
  });
});

function workflowDefinition(
  id: string,
  name: string,
  subflowIds: readonly string[] = [],
): WorkflowDefinition {
  const nodes: WorkflowNode[] = [
    { id: 'start', type: 'start' },
    ...subflowIds.map(
      (workflowId, index): WorkflowNode => ({
        id: `call-${index}`,
        type: 'subflow',
        workflowId,
        inputs: {},
      }),
    ),
    { id: 'end', type: 'end' },
  ];
  const graph: WorkflowGraph = { nodes, edges: [] };
  const spec: WorkflowSpec = {
    schemaVersion: 1,
    meta: { name, tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph,
  };
  return {
    id,
    orgId: 'org-1',
    slug: id,
    name,
    description: '',
    tags: [],
    status: 'active',
    activeVersionId: `${id}-v1`,
    archivedAt: null,
    activeVersion: {
      id: `${id}-v1`,
      definitionId: id,
      versionNumber: 1,
      status: 'published',
      spec,
      inputSchema: {},
      outputSchema: {},
      capabilities: {
        agents: [],
        tools: [],
        usesScripts: false,
        usesIssueOps: false,
        usesNotify: false,
        usesHuman: false,
        usesWorktrees: false,
        usesSubflows: subflowIds.length > 0,
        subflowWorkflowIds: [...subflowIds],
      },
      contentHash: `${id}-hash`,
      publishedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function run(id: string, definitionId: string, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id,
    orgId: 'org-1',
    definitionId,
    versionId: `${definitionId}-v1`,
    origin: 'ui',
    status: 'completed',
    outcome: null,
    initiator: null,
    archivedAt: null,
    inputs: {},
    usage: {
      usd: 0,
      tokens: 0,
      steps: 1,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    settledAt: '2026-01-01T00:00:02.000Z',
    ...overrides,
  };
}
