import { describe, expect, test } from 'bun:test';
import { defaultWorkflowNode, defaultWorkflowSpec } from './workflow-catalog';
import { diffWorkflowSpecs } from './workflow-diff';
import { addWorkflowNode, updateWorkflowNode } from './workflow-editor-model';
import { updateWorkflowMeta } from './workflow-spec-patch';

describe('workflow spec diff', () => {
  test('reports no changes for equal specs', () => {
    const spec = defaultWorkflowSpec('Same');
    const diff = diffWorkflowSpecs(spec, structuredClone(spec));
    expect(diff.hasChanges).toBe(false);
    expect(diff.summary).toEqual([]);
  });

  test('detects nodes, edges, meta and schema changes', () => {
    const base = defaultWorkflowSpec('Base');
    const addedNode = addWorkflowNode(base, [], defaultWorkflowNode('agent', 'agent-1'));
    const next = updateWorkflowNode(
      updateWorkflowMeta(addedNode, { name: 'Next', tags: ['a'] }),
      [],
      'agent-1',
      (node) => (node.type === 'agent' ? { ...node, prompt: 'changed' } : node),
    );
    const diff = diffWorkflowSpecs(base, next);
    expect(diff.hasChanges).toBe(true);
    expect(diff.metaChanged).toBe(true);
    expect(diff.nodesAdded).toEqual(['agent-1']);
    expect(diff.summary).toEqual(['Metadata changed', '1 node(s) added']);

    const changed = diffWorkflowSpecs(addedNode, next);
    expect(changed.nodesChanged).toEqual(['agent-1']);
    expect(changed.nodesAdded).toEqual([]);
  });

  test('detects removed nodes and edge changes', () => {
    const from = addWorkflowNode(defaultWorkflowSpec(), [], defaultWorkflowNode('note', 'note-1'));
    const to = defaultWorkflowSpec();
    const removed = diffWorkflowSpecs(from, to);
    expect(removed.nodesRemoved).toEqual(['note-1']);
    const edgeRemoved = {
      ...to,
      graph: { ...to.graph, edges: [] },
    };
    const diff = diffWorkflowSpecs(to, edgeRemoved);
    expect(diff.edgesRemoved).toEqual(['edge-start-end']);
    expect(diff.summary).toContain('1 edge(s) removed');

    const edgeChanged = {
      ...to,
      graph: {
        ...to.graph,
        edges: to.graph.edges.map((edge) => ({ ...edge, label: 'changed' })),
      },
    };
    const changed = diffWorkflowSpecs(to, edgeChanged);
    expect(changed.edgesChanged).toEqual(['edge-start-end']);
    expect(changed.summary).toContain('1 edge(s) changed');
  });
});
