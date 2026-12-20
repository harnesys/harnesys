import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { listSpecNodes, nodeIdentityError, replaceSpecNode } from './run-amendment-spec';
import { buildSaveAsVersionBody } from './run-amendment-version';
import {
  computeAmendmentLocks,
  computeAmendmentPatch,
  effectiveAmendmentForRun,
  effectiveRunSpec,
  isAmendmentStepLocked,
  validateAmendmentDraft,
} from './run-amendments';
import { makeGraph, makeSpec, makeStep } from './run-test-fixtures';

const AGENT = makeGraph().nodes.find((node) => node.id === 'work') as WorkflowNode;

function withNode(spec: WorkflowSpec, key: string, patch: Partial<WorkflowNode>): WorkflowSpec {
  const result = replaceSpecNode(spec, key, { ...AGENT, ...patch } as WorkflowNode);
  if (result === null) {
    throw new Error(`node ${key} not found`);
  }
  return result;
}

describe('amendment locks and validation', () => {
  test('locks started, settled and attempted steps', () => {
    expect(isAmendmentStepLocked({ nodeId: 'a', status: 'queued' })).toBe(false);
    expect(isAmendmentStepLocked({ nodeId: 'a', status: 'skipped' })).toBe(false);
    expect(isAmendmentStepLocked({ nodeId: 'a', status: 'running' })).toBe(true);
    expect(
      isAmendmentStepLocked({
        nodeId: 'a',
        status: 'queued',
        startedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toBe(true);
    expect(isAmendmentStepLocked({ nodeId: 'a', status: 'queued', currentAttempt: 1 })).toBe(true);
    expect(
      isAmendmentStepLocked({ nodeId: 'a', status: 'queued', settledAt: null, currentAttempt: 0 }),
    ).toBe(false);
  });

  test('computes locked nodes, edges and reasons', () => {
    const spec = makeSpec();
    const locks = computeAmendmentLocks(spec, [
      makeStep({ nodeId: 'work', status: 'running', pathKey: 'root/agent:work' }),
      makeStep({
        nodeId: 'start',
        status: 'queued',
        currentAttempt: 0,
        startedAt: null,
        settledAt: null,
        pathKey: 'root/start:start',
      }),
    ]);
    expect(locks.lockedNodeIds).toEqual(['work']);
    expect(locks.lockedEdgeIds.sort()).toEqual(['e-start', 'e-work']);
    expect(locks.lockedReasons.work).toContain('locked');
  });

  test('accepts edits to unstarted nodes and rejects locked changes', () => {
    const base = makeSpec();
    const locks = computeAmendmentLocks(base, [
      makeStep({ nodeId: 'work', status: 'ok', pathKey: 'root/agent:work' }),
    ]);
    const unlockedEdit = replaceSpecNode(base, 'root/work', {
      ...AGENT,
      prompt: 'Updated prompt',
    } as WorkflowNode);
    expect(unlockedEdit).not.toBeNull();
    const lockedChange = validateAmendmentDraft(
      base,
      withNode(base, 'root/work', { prompt: 'Changed' }),
      locks,
    );
    expect(lockedChange.valid).toBe(false);
    expect(lockedChange.issues[0]?.code).toBe('locked_node_changed');
    const lockedOk = validateAmendmentDraft(base, base, locks);
    expect(lockedOk.valid).toBe(true);
    expect(unlockedEdit).not.toBeNull();
  });

  test('rejects removing locked nodes and changing edges touching them', () => {
    const spec = makeSpec();
    const locks = computeAmendmentLocks(spec, [
      makeStep({ nodeId: 'start', status: 'ok', pathKey: 'root/start:start' }),
    ]);
    const derived: WorkflowSpec = {
      ...spec,
      graph: {
        ...spec.graph,
        edges: [{ id: 'e-work', from: 'work', fromHandle: 'out', to: 'done' }],
      },
    };
    const result = validateAmendmentDraft(spec, derived, locks);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'locked_edge_changed')).toBe(true);
  });

  test('validates spec schema issues before lock checks', () => {
    const spec = makeSpec();
    const locks = computeAmendmentLocks(spec, []);
    const invalid: WorkflowSpec = {
      ...spec,
      graph: {
        ...spec.graph,
        nodes: [{ id: 'start', type: 'start' }],
      },
    };
    const result = validateAmendmentDraft(spec, invalid, locks);
    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});

describe('amendment spec editing and patch diff', () => {
  test('lists and replaces nested nodes with structural keys', () => {
    const spec = makeSpec();
    const entries = listSpecNodes(spec);
    expect(entries.map((entry) => entry.key)).toEqual(['root/start', 'root/work', 'root/done']);
    const updated = replaceSpecNode(spec, 'root/work', {
      ...AGENT,
      label: 'Renamed',
    } as WorkflowNode);
    expect(updated?.graph.nodes[1]?.label).toBe('Renamed');
    expect(spec.graph.nodes[1]?.label).toBeUndefined();
    expect(replaceSpecNode(spec, 'root/missing', AGENT)).toBeNull();
    expect(
      nodeIdentityError(AGENT, {
        ...AGENT,
        type: 'note',
        text: 'x',
        level: 'info',
      } as WorkflowNode),
    ).toContain('type cannot be changed');
  });

  test('resolves the effective amendment for a run', () => {
    const base = makeSpec();
    const derived = withNode(base, 'root/work', { prompt: 'Amended prompt' });
    const older = {
      id: '11111111-1111-4111-8111-111111111111',
      runId: '55555555-5555-4555-8555-555555555555',
      baseVersionId: '33333333-3333-4333-8333-333333333333',
      derivedSpec: base,
      patch: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const newer = {
      ...older,
      id: '22222222-2222-4222-8222-222222222222',
      derivedSpec: derived,
      createdAt: '2026-01-01T00:01:00.000Z',
    };
    expect(effectiveAmendmentForRun({ currentAmendmentId: newer.id }, [older, newer])?.id).toBe(
      newer.id,
    );
    expect(effectiveAmendmentForRun({ currentAmendmentId: null }, [newer, older])?.id).toBe(
      newer.id,
    );
    expect(effectiveAmendmentForRun(null, [])).toBeNull();
    expect(effectiveRunSpec(base, { currentAmendmentId: newer.id }, [older, newer])).toEqual(
      derived,
    );
    expect(effectiveRunSpec(base, null, [])).toEqual(base);
  });

  test('computes JSON pointer patch ops and omits unchanged values', () => {
    const base = makeSpec();
    expect(computeAmendmentPatch(base, base)).toEqual([]);
    const derived = withNode(base, 'root/work', { prompt: 'Changed prompt' });
    const patch = computeAmendmentPatch(base, derived);
    expect(patch.length).toBeGreaterThan(0);
    expect(patch.every((op) => op.path.startsWith('/'))).toBe(true);
    expect(
      patch.some((op) => op.op === 'replace' && op.path.includes('graph/nodes/1/prompt')),
    ).toBe(true);
    const added = computeAmendmentPatch({ a: { b: 1 } }, { a: { b: 1, c: 2 } });
    expect(added).toEqual([{ op: 'add', path: '/a/c', value: 2 }]);
    const removed = computeAmendmentPatch({ a: { b: 1, c: 2 } }, { a: { b: 1 } });
    expect(removed).toEqual([{ op: 'remove', path: '/a/c' }]);
  });

  test('builds save-as-version bodies with trimmed optional change note', () => {
    expect(buildSaveAsVersionBody()).toEqual({});
    expect(buildSaveAsVersionBody('   ')).toEqual({});
    expect(buildSaveAsVersionBody('  Keep v2  ')).toEqual({ changeNote: 'Keep v2' });
  });
});
