import { describe, expect, test } from 'bun:test';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import { defaultWorkflowNode, defaultWorkflowSpec } from './workflow-catalog';
import {
  addWorkflowEdge,
  addWorkflowNode,
  autoArrangeWorkflowAtPath,
  availableWorkflowVariables,
  cloneWorkflowSpec,
  formatWorkflowSpecJson,
  parseWorkflowSpecText,
  removeWorkflowEdge,
  removeWorkflowNode,
  setWorkflowNodePosition,
  updateWorkflowNode,
  validateWorkflowConnection,
  workflowGraphAtPath,
} from './workflow-editor-model';
import { updateWorkflowMeta, updateWorkflowSchema } from './workflow-spec-patch';

describe('workflow editor graph operations', () => {
  test('adds, updates, removes and positions nodes immutably', () => {
    const base = defaultWorkflowSpec();
    const agent = defaultWorkflowNode('agent', 'agent-1');
    const added = addWorkflowNode(base, [], agent, { x: 40, y: 80 });
    expect(base.graph.nodes).toHaveLength(2);
    expect(added.graph.nodes).toHaveLength(3);
    expect(added.graph.layout?.nodes['agent-1']).toEqual({ x: 40, y: 80 });

    const updated = updateWorkflowNode(added, [], 'agent-1', (node) =>
      node.type === 'agent' ? { ...node, prompt: 'new prompt' } : node,
    );
    expect(updated.graph.nodes.find((node) => node.id === 'agent-1')).toMatchObject({
      prompt: 'new prompt',
    });

    const moved = setWorkflowNodePosition(updated, [], 'agent-1', { x: 10, y: 20 });
    expect(moved.graph.layout?.nodes['agent-1']).toEqual({ x: 10, y: 20 });

    const removed = removeWorkflowNode(moved, [], 'agent-1');
    expect(removed.graph.nodes.map((node) => node.id)).toEqual(['start', 'end']);
    expect(removed.graph.layout?.nodes['agent-1']).toBeUndefined();
  });

  test('validates handle compatibility and rejects invalid connections', () => {
    let spec = defaultWorkflowSpec();
    const branch = defaultWorkflowNode('branch', 'branch-1');
    spec = addWorkflowNode(spec, [], branch);
    expect(validateWorkflowConnection(spec.graph, 'start', 'out', 'branch-1')).toEqual({
      ok: true,
    });
    expect(validateWorkflowConnection(spec.graph, 'start', 'error', 'branch-1')).toEqual({
      ok: false,
      error: 'Node "start" does not expose handle "error"',
    });
    expect(validateWorkflowConnection(spec.graph, 'branch-1', 'case:case-1', 'end')).toEqual({
      ok: true,
    });
    expect(validateWorkflowConnection(spec.graph, 'end', 'out', 'start')).toEqual({
      ok: false,
      error: 'Start node cannot have incoming edges',
    });
    expect(validateWorkflowConnection(spec.graph, 'start', 'out', 'start')).toEqual({
      ok: false,
      error: 'A node cannot connect to itself',
    });
    expect(validateWorkflowConnection(spec.graph, 'start', 'out', 'missing')).toEqual({
      ok: false,
      error: 'Missing target node "missing"',
    });
  });

  test('adds edges with unique ids and removes them', () => {
    const spec = addWorkflowNode(defaultWorkflowSpec(), [], defaultWorkflowNode('agent', 'a1'));
    const first = addWorkflowEdge(spec.graph, 'start', 'out', 'a1');
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.edge.id).toBe('edge:start:out->a1');
    const duplicate = addWorkflowEdge(first.graph, 'start', 'out', 'a1');
    expect(duplicate).toEqual({ ok: false, error: 'This connection already exists' });
    const withEdge = { ...spec, graph: first.graph };
    const removed = removeWorkflowEdge(withEdge, [], first.edge.id);
    expect(removed.graph.edges.some((edge) => edge.id === first.edge.id)).toBe(false);
    const invalid = addWorkflowEdge(spec.graph, 'start', 'bogus', 'a1');
    expect(invalid.ok).toBe(false);
  });

  test('edits nested container graphs by drill path', () => {
    const each = defaultWorkflowNode('foreach', 'each');
    let spec = addWorkflowNode(defaultWorkflowSpec(), [], each);
    const nestedGraph = workflowGraphAtPath(spec, [{ nodeId: 'each' }]);
    expect(nestedGraph?.nodes.map((node) => node.id)).toEqual(['start', 'end']);
    const inner = defaultWorkflowNode('note', 'note-1');
    spec = addWorkflowNode(spec, [{ nodeId: 'each' }], inner);
    expect(workflowGraphAtPath(spec, [{ nodeId: 'each' }])?.nodes.map((node) => node.id)).toEqual([
      'start',
      'end',
      'note-1',
    ]);
    expect(spec.graph.nodes).toHaveLength(3);
    const connected = addWorkflowEdge(
      workflowGraphAtPath(spec, [{ nodeId: 'each' }]) ?? spec.graph,
      'start',
      'out',
      'note-1',
    );
    expect(connected.ok).toBe(true);
    expect(workflowGraphAtPath(spec, [{ nodeId: 'for' }])).toBeNull();
  });

  test('auto-arranges nested graphs and updates meta/schema', () => {
    const each = defaultWorkflowNode('foreach', 'each');
    let spec = addWorkflowNode(defaultWorkflowSpec(), [], each);
    spec = autoArrangeWorkflowAtPath(spec, [{ nodeId: 'each' }], 'TB');
    const body = workflowGraphAtPath(spec, [{ nodeId: 'each' }]);
    expect(Object.keys(body?.layout?.nodes ?? {}).sort()).toEqual(['end', 'start']);

    const renamed = updateWorkflowMeta(spec, { name: 'Renamed', description: 'Desc', tags: ['x'] });
    expect(renamed.meta).toEqual({ name: 'Renamed', description: 'Desc', tags: ['x'] });
    const withSchema = updateWorkflowSchema(renamed, 'inputs', {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    });
    expect(withSchema.inputs).toMatchObject({ required: ['query'] });
    expect(WorkflowSpecSchema.safeParse(withSchema).success).toBe(true);
  });

  test('clones, serializes and parses spec JSON', () => {
    const spec = defaultWorkflowSpec('Roundtrip');
    const clone = cloneWorkflowSpec(spec);
    expect(clone).toEqual(spec);
    expect(clone).not.toBe(spec);
    const text = formatWorkflowSpecJson(spec);
    const parsed = parseWorkflowSpecText(text);
    expect(parsed).toEqual({ ok: true, spec });
    expect(parseWorkflowSpecText('{bad')).toMatchObject({ ok: false });
    const invalid = parseWorkflowSpecText(JSON.stringify({ schemaVersion: 2 }));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.length).toBeGreaterThan(0);
    }
  });

  test('lists expression variables available in nested scopes', () => {
    const each = defaultWorkflowNode('foreach', 'each');
    let spec = addWorkflowNode(defaultWorkflowSpec(), [], each);
    spec = addWorkflowNode(spec, [{ nodeId: 'each' }], defaultWorkflowNode('agent', 'inner'));
    const rootVars = availableWorkflowVariables(spec, []);
    expect(rootVars).toContain('inputs');
    expect(rootVars).toContain('steps.each.output');
    const bodyVars = availableWorkflowVariables(spec, [{ nodeId: 'each' }]);
    expect(bodyVars).toEqual(
      expect.arrayContaining(['inputs', 'state', 'item', 'index', 'items', 'steps.inner.output']),
    );
  });
});
