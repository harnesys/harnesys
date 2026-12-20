import { describe, expect, test } from 'bun:test';
import type { WorkflowDefinition } from '@harnesys/contracts';
import type { WorkflowTreeNode } from '@/features/workflows/library';
import {
  workflowRowTestId,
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
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(workflowRowTestId(treeNode({ definitionId: 'wf-1', definition }))).toBe(
      'workflow-row-wf-1',
    );
  });
});
