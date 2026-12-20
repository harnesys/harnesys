import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import {
  applyWorkflowPatch,
  diffWorkflowSpecs,
  hasWorkflowSpecChanges,
  isStepLocked,
  parseWorkflowSpec,
  readPatchPath,
  validateWorkflowAmendment,
} from './index.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';

function baseSpec(): WorkflowSpec {
  return parseWorkflowSpec({
    meta: { name: 'Base' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'a', type: 'agent', prompt: 'A', agentId: AGENT_ID },
        { id: 'b', type: 'agent', prompt: 'B', agentId: AGENT_ID },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'a' },
        { id: 'e2', from: 'a', fromHandle: 'out', to: 'b' },
        { id: 'e3', from: 'b', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

function withPrompt(spec: WorkflowSpec, nodeId: string, prompt: string): WorkflowSpec {
  return parseWorkflowSpec({
    ...spec,
    graph: {
      ...spec.graph,
      nodes: spec.graph.nodes.map((node) =>
        node.id === nodeId && node.type === 'agent' ? { ...node, prompt } : node,
      ),
    },
  });
}

describe('workflow spec diff', () => {
  test('detects added, removed and changed nodes/edges and ignores labels', () => {
    const base = baseSpec();
    const relabeled = parseWorkflowSpec({
      ...base,
      graph: {
        ...base.graph,
        nodes: base.graph.nodes.map((node) =>
          node.id === 'a' ? { ...node, label: 'Renamed' } : node,
        ),
      },
    });
    const labelDiff = diffWorkflowSpecs(base, relabeled);
    expect(hasWorkflowSpecChanges(labelDiff)).toBe(false);

    const derived = parseWorkflowSpec({
      ...base,
      meta: { ...base.meta, description: 'changed' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'a', type: 'agent', prompt: 'A', agentId: AGENT_ID, label: 'A label' },
          { id: 'c', type: 'agent', prompt: 'C', agentId: AGENT_ID },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'a' },
          { id: 'e2', from: 'a', fromHandle: 'out', to: 'c' },
          { id: 'e3', from: 'c', fromHandle: 'out', to: 'done' },
        ],
      },
    });
    const diff = diffWorkflowSpecs(base, derived);
    expect(diff.addedNodeIds).toEqual(['c']);
    expect(diff.removedNodeIds).toEqual(['b']);
    expect(diff.changedNodeIds).toEqual([]);
    expect(diff.changedEdgeIds.sort()).toEqual(['e2', 'e3']);
    expect(diff.addedEdgeIds).toEqual([]);
    expect(diff.removedEdgeIds).toEqual([]);
    expect(diff.metaChanged).toBe(true);
    expect(diff.inputsChanged).toBe(false);
    expect(hasWorkflowSpecChanges(diff)).toBe(true);

    const changed = diffWorkflowSpecs(base, withPrompt(base, 'b', 'B2'));
    expect(changed.changedNodeIds).toEqual(['b']);
    expect(changed.addedNodeIds).toEqual([]);
  });
});

describe('step locking', () => {
  test('locks started or settled steps and statuses beyond queued/skipped', () => {
    expect(isStepLocked({ nodeId: 'a', status: 'queued' })).toBe(false);
    expect(isStepLocked({ nodeId: 'a', status: 'skipped' })).toBe(false);
    expect(isStepLocked({ nodeId: 'a', status: 'running' })).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'waiting' })).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'ok' })).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'failed' })).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'cancelled' })).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'indeterminate' })).toBe(true);
    expect(
      isStepLocked({ nodeId: 'a', status: 'queued', startedAt: '2026-01-01T00:00:00Z' }),
    ).toBe(true);
    expect(isStepLocked({ nodeId: 'a', status: 'queued', currentAttempt: 1 })).toBe(true);
    expect(
      isStepLocked({ nodeId: 'a', status: 'skipped', settledAt: '2026-01-01T00:00:00Z' }),
    ).toBe(true);
  });
});

describe('validateWorkflowAmendment', () => {
  const base = baseSpec();
  const steps = [
    { nodeId: 'a', pathKey: 'root/agent:a', status: 'ok' as const, startedAt: '2026-01-01T00:00:00Z' },
    { nodeId: 'b', pathKey: 'root/agent:b', status: 'queued' as const },
  ];

  test('allows edits to unstarted nodes and label changes on locked nodes', () => {
    const unstarted = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: withPrompt(base, 'b', 'B changed'),
      steps,
    });
    expect(unstarted.valid).toBe(true);
    expect(unstarted.diff?.changedNodeIds).toEqual(['b']);

    const labelOnly = parseWorkflowSpec({
      ...base,
      graph: {
        ...base.graph,
        nodes: base.graph.nodes.map((node) =>
          node.id === 'a' ? { ...node, label: 'A renamed' } : node,
        ),
      },
    });
    const labelResult = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: labelOnly,
      steps,
    });
    expect(labelResult.valid).toBe(true);
  });

  test('rejects logic changes to locked nodes and keeps derived validation issues', () => {
    const changedLocked = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: withPrompt(base, 'a', 'A changed'),
      steps,
    });
    expect(changedLocked.valid).toBe(false);
    const issue = changedLocked.issues.find((entry) => entry.code === 'locked_node_changed');
    expect(issue?.nodeId).toBe('a');
    expect(issue?.message).toContain('a');
    expect(issue?.action).toContain('started/settled nodes');

    const invalidDerived = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: {
        meta: { name: 'Cycle' },
        graph: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'x', type: 'note', text: 'x' },
            { id: 'y', type: 'note', text: 'y' },
            { id: 'done', type: 'end' },
          ],
          edges: [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'x' },
            { id: 'e2', from: 'x', fromHandle: 'out', to: 'y' },
            { id: 'e3', from: 'y', fromHandle: 'out', to: 'x' },
            { id: 'e4', from: 'y', fromHandle: 'error', to: 'done' },
          ],
        },
      },
      steps,
    });
    expect(invalidDerived.valid).toBe(false);
    expect(invalidDerived.issues.some((entry) => entry.code === 'graph_cycle')).toBe(true);
  });

  test('rejects adding, removing or changing edges touching locked nodes', () => {
    const withErrorEdge = parseWorkflowSpec({
      ...base,
      graph: {
        ...base.graph,
        edges: [
          ...base.graph.edges,
          { id: 'e-err', from: 'a', fromHandle: 'error', to: 'done' },
        ],
      },
    });
    const baseWithError = validateWorkflowAmendment({
      baseSpec: withErrorEdge,
      derivedSpec: withErrorEdge,
      steps,
    });
    expect(baseWithError.valid).toBe(true);

    const removedEdge = validateWorkflowAmendment({
      baseSpec: withErrorEdge,
      derivedSpec: base,
      steps,
    });
    expect(removedEdge.valid).toBe(false);
    expect(removedEdge.issues.some((entry) => entry.code === 'locked_edge_changed')).toBe(true);

    const addedEdge = validateWorkflowAmendment({
      baseSpec: base,
      derivedSpec: withErrorEdge,
      steps,
    });
    expect(addedEdge.valid).toBe(false);
    expect(addedEdge.issues.some((entry) => entry.code === 'locked_edge_changed')).toBe(true);
  });
});

describe('applyWorkflowPatch', () => {
  test('applies add, replace and remove ops with JSON Pointer and dot paths', () => {
    const base = baseSpec();
    const replaced = applyWorkflowPatch(base, [
      { op: 'replace', path: '/graph/nodes/2/prompt', value: 'B patched' },
      { op: 'add', path: '/meta/tags/-', value: 'patched' },
    ]);
    expect(replaced.ok).toBe(true);
    if (replaced.ok) {
      const derived = parseWorkflowSpec(replaced.value);
      const nodeB = derived.graph.nodes.find((node) => node.id === 'b');
      expect(nodeB?.type === 'agent' ? nodeB.prompt : undefined).toBe('B patched');
      expect(derived.meta.tags).toEqual(['patched']);
    }

    const dotPath = applyWorkflowPatch(base, [
      { op: 'replace', path: 'graph.nodes.2.prompt', value: 'B dot' },
    ]);
    expect(dotPath.ok).toBe(true);
    if (dotPath.ok) {
      expect(readPatchPath(dotPath.value, 'graph.nodes.2.prompt')).toBe('B dot');
    }

    const escaped = applyWorkflowPatch(
      { 'a/b': { 'c~d': 1 } },
      [{ op: 'replace', path: '/a~1b/c~0d', value: 2 }],
    );
    expect(escaped).toEqual({ ok: true, value: { 'a/b': { 'c~d': 2 } } });

    const removed = applyWorkflowPatch({ a: { b: 1, c: 2 } }, [{ op: 'remove', path: '/a/b' }]);
    expect(removed).toEqual({ ok: true, value: { a: { c: 2 } } });
  });

  test('returns structured errors for invalid operations', () => {
    const missing = applyWorkflowPatch({ a: 1 }, [
      { op: 'replace', path: '/missing', value: 2 },
    ]);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.opIndex).toBe(0);
      expect(missing.error.message).toContain('missing');
    }
    const invalidPath = applyWorkflowPatch({ a: 1 }, [
      { op: 'remove', path: '' },
    ]);
    expect(invalidPath.ok).toBe(false);
  });
});
