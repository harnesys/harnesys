import { describe, expect, test } from 'bun:test';
import type { SubflowNode, WorkflowSpec } from '@harnesys/contracts';
import { buildWorkflowInlineModel } from '@/features/workflows/common';
import {
  collapseAllWorkflowInlinePaths,
  EMPTY_WORKFLOW_INLINE_PREVIEW,
  expandAllWorkflowInlinePaths,
  isWorkflowInlinePathExpanded,
  toggleWorkflowInlinePath,
} from './workflow-inline-preview-state';

function subflow(id: string, workflowId: string): SubflowNode {
  return { id, type: 'subflow', workflowId, inputs: {} };
}

function childSpec(): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: 'Child', tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'end', type: 'end' },
      ],
      edges: [{ id: 'e', from: 'start', fromHandle: 'out', to: 'end' }],
    },
  };
}

describe('workflow inline preview state', () => {
  test('starts collapsed and tracks explicit expansion', () => {
    expect(isWorkflowInlinePathExpanded(EMPTY_WORKFLOW_INLINE_PREVIEW, 'sub')).toBe(false);
    const expanded = toggleWorkflowInlinePath(EMPTY_WORKFLOW_INLINE_PREVIEW, 'sub');
    expect(isWorkflowInlinePathExpanded(expanded, 'sub')).toBe(true);
    expect(isWorkflowInlinePathExpanded(toggleWorkflowInlinePath(expanded, 'sub'), 'sub')).toBe(
      false,
    );
    expect(isWorkflowInlinePathExpanded(expandAllWorkflowInlinePaths(), 'nested/sub')).toBe(true);
    expect(isWorkflowInlinePathExpanded(collapseAllWorkflowInlinePaths(), 'sub')).toBe(false);
  });

  test('model stays collapsed by default until expanded', () => {
    const graph = {
      nodes: [
        { id: 'start', type: 'start' as const },
        subflow('sub', 'child'),
        { id: 'end', type: 'end' as const },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'sub' },
        { id: 'e2', from: 'sub', fromHandle: 'out', to: 'end' },
      ],
    };
    const catalog = {
      child: { workflowId: 'child', spec: childSpec(), availability: 'available' as const },
    };
    const collapsed = buildWorkflowInlineModel({
      graph,
      catalog,
      rootWorkflowId: 'root',
      expandByDefault: false,
    });
    expect(collapsed.groups).toEqual([]);
    expect(collapsed.nodes.find((node) => node.id === 'sub')?.subflow?.state).toBe('collapsed');
    const expanded = buildWorkflowInlineModel({
      graph,
      catalog,
      rootWorkflowId: 'root',
      expandByDefault: false,
      expanded: ['sub'],
    });
    expect(expanded.groups).toHaveLength(1);
    expect(expanded.nodes.find((node) => node.id === 'sub/start')?.readOnly).toBe(true);
  });
});
