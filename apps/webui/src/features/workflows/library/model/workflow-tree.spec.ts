import { describe, expect, test } from 'bun:test';
import type {
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowGraph,
  WorkflowNode,
  WorkflowSpec,
  WorkflowVersion,
} from '@harnesys/contracts';
import {
  buildWorkflowTree,
  collectWorkflowTreeExpandableKeys,
  countWorkflowTreeNodes,
  filterWorkflowTree,
  isWorkflowTreeNodeExpanded,
  pruneWorkflowTreeCollapsedKeys,
  resolveWorkflowTreeSpec,
  toggleWorkflowTreeCollapsed,
  workflowAncestorChain,
} from './workflow-tree';

const EMPTY_CAPS: WorkflowCapabilities = {
  agents: [],
  tools: [],
  usesScripts: false,
  usesIssueOps: false,
  usesNotify: false,
  usesHuman: false,
  usesWorktrees: false,
  usesSubflows: false,
  subflowWorkflowIds: [],
};

function specWithNodes(nodes: WorkflowNode[]): WorkflowSpec {
  const graph: WorkflowGraph = { nodes, edges: [] };
  return {
    schemaVersion: 1,
    meta: { name: 'Spec', tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph,
  };
}

function subflow(id: string, workflowId: string, versionId?: string): WorkflowNode {
  return {
    id,
    type: 'subflow',
    workflowId,
    inputs: {},
    ...(versionId === undefined ? {} : { versionId }),
  };
}

function version(
  definitionId: string,
  id: string,
  spec: WorkflowSpec,
  status: 'draft' | 'published' = 'published',
): WorkflowVersion {
  return {
    id,
    definitionId,
    versionNumber: status === 'published' ? 1 : 0,
    status,
    spec,
    inputSchema: {},
    outputSchema: {},
    capabilities: EMPTY_CAPS,
    contentHash: id,
    publishedAt: status === 'published' ? '2026-01-01T00:00:00.000Z' : null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function definition(
  id: string,
  name: string,
  options: { activeSpec?: WorkflowSpec; draftSpec?: WorkflowSpec } = {},
): WorkflowDefinition {
  const active = options.activeSpec ? version(id, `${id}-active`, options.activeSpec) : null;
  const draft = options.draftSpec ? version(id, `${id}-draft`, options.draftSpec, 'draft') : null;
  return {
    id,
    orgId: 'org-1',
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    name,
    description: '',
    tags: [],
    status: active ? 'active' : 'draft',
    activeVersionId: active?.id ?? null,
    archivedAt: null,
    draftVersionId: draft?.id ?? null,
    latestVersionNumber: active ? 1 : null,
    versionCount: active || draft ? 1 : 0,
    activeVersion: active,
    draft,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const ROOT_NODE: WorkflowNode = { id: 'start', type: 'start' };
const END_NODE: WorkflowNode = { id: 'end', type: 'end' };

describe('workflow definitions tree', () => {
  test('nests subflow definitions under parents and keeps unrelated roots', () => {
    const child = definition('child', 'Child', {
      activeSpec: specWithNodes([ROOT_NODE, END_NODE]),
    });
    const parent = definition('parent', 'Parent', {
      activeSpec: specWithNodes([ROOT_NODE, subflow('call-child', 'child'), END_NODE]),
    });
    const solo = definition('solo', 'Solo', {
      activeSpec: specWithNodes([ROOT_NODE, END_NODE]),
    });
    const tree = buildWorkflowTree([child, parent, solo]);
    expect(tree.map((node) => node.definitionId)).toEqual(['parent', 'solo']);
    expect(tree[0]?.subflowCount).toBe(1);
    expect(tree[0]?.children.map((node) => node.definitionId)).toEqual(['child']);
    expect(tree[0]?.children[0]?.key).toBe('parent/child');
    expect(tree[0]?.children[0]?.availability).toBe('active');
    expect(countWorkflowTreeNodes(tree)).toBe(3);
    expect(collectWorkflowTreeExpandableKeys(tree)).toEqual(['parent']);
    expect(resolveWorkflowTreeSpec(parent)).toBe(parent.activeVersion?.spec ?? null);
  });

  test('shows a shared subflow under every parent deterministically', () => {
    const shared = definition('shared', 'Shared', {
      activeSpec: specWithNodes([ROOT_NODE, END_NODE]),
    });
    const beta = definition('beta', 'Beta', {
      activeSpec: specWithNodes([subflow('call', 'shared')]),
    });
    const alpha = definition('alpha', 'Alpha', {
      activeSpec: specWithNodes([subflow('call', 'shared')]),
    });
    const tree = buildWorkflowTree([beta, shared, alpha]);
    expect(tree.map((node) => node.definitionId)).toEqual(['alpha', 'beta']);
    expect(tree[0]?.children[0]?.key).toBe('alpha/shared');
    expect(tree[1]?.children[0]?.key).toBe('beta/shared');
    expect(countWorkflowTreeNodes(tree)).toBe(4);
  });

  test('protects against cycles and falls back to root', () => {
    const a = definition('a', 'Alpha', {
      activeSpec: specWithNodes([subflow('to-b', 'b')]),
    });
    const b = definition('b', 'Beta', { activeSpec: specWithNodes([subflow('to-a', 'a')]) });
    const tree = buildWorkflowTree([b, a]);
    expect(tree.map((node) => node.definitionId)).toEqual(['a']);
    const child = tree[0]?.children[0];
    expect(child?.definitionId).toBe('b');
    expect(child?.children[0]?.definitionId).toBe('a');
    expect(child?.children[0]?.cycle).toBe(true);
    expect(child?.children[0]?.children).toEqual([]);
    expect(countWorkflowTreeNodes(tree)).toBe(3);

    const self = definition('self', 'Self', {
      activeSpec: specWithNodes([subflow('again', 'self')]),
    });
    const selfTree = buildWorkflowTree([self]);
    expect(selfTree[0]?.children[0]?.cycle).toBe(true);
  });

  test('keeps missing, draft and unpublished subflows visible', () => {
    const parent = definition('parent', 'Parent', {
      activeSpec: specWithNodes([
        subflow('missing', 'missing-workflow-id'),
        subflow('draft', 'draft-only'),
        subflow('unpub', 'unpublished'),
      ]),
    });
    const draftOnly = definition('draft-only', 'Draft Only', {
      draftSpec: specWithNodes([ROOT_NODE]),
    });
    const unpublished = definition('unpublished', 'Unpublished');
    const tree = buildWorkflowTree([parent, draftOnly, unpublished]);
    const byId = new Map(tree[0]?.children.map((node) => [node.definitionId, node] as const));
    expect(byId.get('missing-workflow-id')?.availability).toBe('missing');
    expect(byId.get('missing-workflow-id')?.definition).toBeNull();
    expect(byId.get('missing-workflow-id')?.label).toContain('Missing workflow');
    expect(byId.get('draft-only')?.availability).toBe('draft');
    expect(byId.get('unpublished')?.availability).toBe('unpublished');
    expect(byId.get('unpublished')?.children).toEqual([]);
  });

  test('prefers active spec and truncates past maxDepth', () => {
    const activeSpec = specWithNodes([ROOT_NODE, subflow('call', 'next')]);
    const draftSpec = specWithNodes([ROOT_NODE, subflow('call-other', 'other')]);
    const a = definition('a', 'A', { activeSpec, draftSpec });
    expect(resolveWorkflowTreeSpec(a)).toBe(activeSpec);

    const d = definition('d', 'D', { activeSpec: specWithNodes([ROOT_NODE]) });
    const c = definition('c', 'C', { activeSpec: specWithNodes([subflow('to-d', 'd')]) });
    const b = definition('b', 'B', { activeSpec: specWithNodes([subflow('to-c', 'c')]) });
    const top = definition('top', 'Top', { activeSpec: specWithNodes([subflow('to-b', 'b')]) });
    const tree = buildWorkflowTree([top, b, c, d], { maxDepth: 2 });
    const topNode = tree.find((node) => node.definitionId === 'top');
    const bNode = topNode?.children[0];
    const cNode = bNode?.children[0];
    expect(cNode?.truncated).toBe(true);
    expect(cNode?.children).toEqual([]);
    expect(tree.some((node) => node.definitionId === 'd')).toBe(true);
  });

  test('filters with ancestor context and keeps subtrees of matching parents', () => {
    const leaf = definition('leaf', 'Leaf', { activeSpec: specWithNodes([ROOT_NODE]) });
    const parent = definition('parent', 'Parent Search', {
      activeSpec: specWithNodes([subflow('call', 'leaf')]),
    });
    const unrelated = definition('other', 'Other', { activeSpec: specWithNodes([ROOT_NODE]) });
    const tree = buildWorkflowTree([parent, leaf, unrelated]);

    const leafMatch = filterWorkflowTree(tree, (node) => node.label === 'Leaf');
    expect(leafMatch).toHaveLength(1);
    expect(leafMatch[0]?.label).toBe('Parent Search');
    expect(leafMatch[0]?.matched).toBe(false);
    expect(leafMatch[0]?.children[0]?.matched).toBe(true);

    const parentMatch = filterWorkflowTree(tree, (node) => node.label === 'Parent Search');
    expect(parentMatch[0]?.matched).toBe(true);
    expect(parentMatch[0]?.children).toHaveLength(1);
    expect(filterWorkflowTree(tree, () => false)).toEqual([]);
  });

  test('builds ancestor chain from the main workflow to a subflow', () => {
    const root = definition('root', 'Root', {
      activeSpec: specWithNodes([subflow('call', 'mid')]),
    });
    const mid = definition('mid', 'Mid', {
      activeSpec: specWithNodes([subflow('call', 'leaf')]),
    });
    const leaf = definition('leaf', 'Leaf', { activeSpec: specWithNodes([ROOT_NODE]) });
    expect(workflowAncestorChain('leaf', [root, mid, leaf])).toEqual([
      { id: 'root', name: 'Root' },
      { id: 'mid', name: 'Mid' },
    ]);
    expect(workflowAncestorChain('root', [root, mid, leaf])).toEqual([]);
  });

  test('toggles persisted expand/collapse keys', () => {
    expect(isWorkflowTreeNodeExpanded([], 'a')).toBe(true);
    expect(isWorkflowTreeNodeExpanded(['a'], 'a')).toBe(false);
    const collapsed = toggleWorkflowTreeCollapsed([], 'a');
    expect(collapsed).toEqual(['a']);
    expect(toggleWorkflowTreeCollapsed(collapsed, 'a')).toEqual([]);
    const toggled = toggleWorkflowTreeCollapsed([], 'a');
    const second = toggleWorkflowTreeCollapsed(toggled, 'b');
    expect(pruneWorkflowTreeCollapsedKeys(second, ['b'])).toEqual(['b']);
  });
});
