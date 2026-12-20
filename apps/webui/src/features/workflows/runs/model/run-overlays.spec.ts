import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import { filterForeachItems, foreachItemsForContainer } from './run-items';
import { buildRunGraphOverlays, foreachProgressForPaths } from './run-overlays';
import {
  collectContainerPaths,
  collectRunNodeInstances,
  parseRunPathKey,
  resolveRunGraphScope,
} from './run-paths';
import { makeStep } from './run-test-fixtures';

const INNER_AGENT: WorkflowNode = {
  id: 'verify',
  type: 'agent',
  prompt: 'verify',
  agentId: '11111111-1111-4111-8111-111111111111',
};
const START: WorkflowNode = { id: 'start', type: 'start' };
const END: WorkflowNode = { id: 'end', type: 'end' };
const BODY: WorkflowGraph = {
  nodes: [START, INNER_AGENT, END],
  edges: [
    { id: 'body-start', from: 'start', fromHandle: 'out', to: 'verify' },
    { id: 'body-end', from: 'verify', fromHandle: 'out', to: 'end' },
  ],
};
const FOREACH: WorkflowNode = {
  id: 'audit',
  label: 'Audit files',
  type: 'foreach',
  items: 'inputs.files',
  body: BODY,
  maxItems: 100,
  errorMode: 'fail-fast',
  streaming: false,
};
const PARALLEL: WorkflowNode = {
  id: 'fan',
  type: 'parallel',
  errorMode: 'fail-fast',
  branches: [
    { id: 'left', graph: BODY },
    { id: 'right', label: 'Right', graph: BODY },
  ],
};
const ROOT: WorkflowGraph = {
  nodes: [START, FOREACH, PARALLEL, END],
  edges: [
    { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
    { id: 'e2', from: 'audit', fromHandle: 'done', to: 'fan' },
    { id: 'e3', from: 'fan', fromHandle: 'done', to: 'end' },
    { id: 'e4', from: 'audit', fromHandle: 'error', to: 'end' },
  ],
};

describe('run path keys and drill scopes', () => {
  test('parses node, item and branch segments', () => {
    expect(parseRunPathKey('root/foreach:audit[12]/agent:verify')).toEqual([
      { raw: 'foreach:audit[12]', kind: 'node', nodeType: 'foreach', nodeId: 'audit', index: 12 },
      { raw: 'agent:verify', kind: 'node', nodeType: 'agent', nodeId: 'verify' },
    ]);
    expect(parseRunPathKey('root/parallel:fan/branch:left/loop:fix[2]')).toEqual([
      { raw: 'parallel:fan', kind: 'node', nodeType: 'parallel', nodeId: 'fan' },
      { raw: 'branch:left', kind: 'branch', branchId: 'left' },
      { raw: 'loop:fix[2]', kind: 'node', nodeType: 'loop', nodeId: 'fix', index: 2 },
    ]);
    expect(parseRunPathKey('root/not-a-segment')[0]?.kind).toBe('unknown');
  });

  test('resolves aggregate and selected foreach scopes', () => {
    const aggregate = resolveRunGraphScope(ROOT, [{ nodeId: 'audit' }]);
    expect(aggregate?.graph).toBe(BODY);
    expect(aggregate?.pathPrefix).toBe('root/foreach:audit');
    expect(aggregate?.aggregateBase).toBe('root/foreach:audit');
    expect(aggregate?.container?.selectedIndex).toBeNull();
    const selected = resolveRunGraphScope(ROOT, [{ nodeId: 'audit' }], { audit: 3 });
    expect(selected?.pathPrefix).toBe('root/foreach:audit[3]');
    expect(selected?.aggregateBase).toBeNull();
    expect(selected?.container?.selectedIndex).toBe(3);
  });

  test('resolves parallel branch prefix and rejects invalid drill paths', () => {
    const branch = resolveRunGraphScope(ROOT, [{ nodeId: 'fan', branchId: 'left' }]);
    expect(branch?.pathPrefix).toBe('root/parallel:fan/branch:left');
    expect(branch?.aggregateBase).toBeNull();
    expect(resolveRunGraphScope(ROOT, [{ nodeId: 'fan', branchId: 'missing' }])).toBeNull();
    expect(resolveRunGraphScope(ROOT, [{ nodeId: 'verify' }])).toBeNull();
  });

  test('collects exact and aggregated node step instances', () => {
    const steps = [
      makeStep({ pathKey: 'root/foreach:audit[0]/agent:verify', status: 'ok' }),
      makeStep({ pathKey: 'root/foreach:audit[1]/agent:verify', status: 'failed' }),
      makeStep({ pathKey: 'root/foreach:audit[2]/agent:verify', status: 'running' }),
    ];
    const aggregate = resolveRunGraphScope(ROOT, [{ nodeId: 'audit' }]);
    if (aggregate === null) {
      throw new Error('expected scope');
    }
    const instances = collectRunNodeInstances(steps, aggregate, INNER_AGENT);
    expect(instances.map((instance) => instance.itemIndex)).toEqual([0, 1, 2]);
    const selected = resolveRunGraphScope(ROOT, [{ nodeId: 'audit' }], { audit: 1 });
    if (selected === null) {
      throw new Error('expected scope');
    }
    expect(collectRunNodeInstances(steps, selected, INNER_AGENT)[0]?.step?.status).toBe('failed');
  });
});

describe('live graph overlays', () => {
  test('aggregates foreach item statuses into child node overlays and progress', () => {
    const steps = [
      makeStep({
        pathKey: 'root/foreach:audit',
        status: 'running',
        nodeId: 'audit',
        nodeType: 'foreach',
      }),
      makeStep({
        pathKey: 'root/foreach:audit[0]/agent:verify',
        status: 'ok',
        nodeId: 'verify',
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:02.000Z',
      }),
      makeStep({
        pathKey: 'root/foreach:audit[1]/agent:verify',
        status: 'running',
        nodeId: 'verify',
        currentAttempt: 2,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: null,
      }),
      makeStep({
        pathKey: 'root/foreach:audit[2]/agent:verify',
        status: 'failed',
        nodeId: 'verify',
        error: { code: 'agent_failed', message: 'boom' },
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:04.000Z',
      }),
    ];
    const scope = resolveRunGraphScope(ROOT, [{ nodeId: 'audit' }]);
    if (scope === null) {
      throw new Error('expected scope');
    }
    const result = buildRunGraphOverlays({
      graph: BODY,
      scope,
      steps,
      now: Date.parse('2026-01-01T00:00:05.000Z'),
    });
    expect(result.overlays.verify?.status).toBe('failed');
    expect(result.overlays.verify?.attempt).toBe(2);
    expect(result.overlays.verify?.errorMessage).toBe('boom');
    expect(result.overlays.verify?.durationMs).toBe(11000);
    const rootScope = resolveRunGraphScope(ROOT, []);
    if (rootScope === null) {
      throw new Error('expected root scope');
    }
    const rootResult = buildRunGraphOverlays({ graph: ROOT, scope: rootScope, steps });
    expect(rootResult.overlays.audit?.status).toBe('running');
    expect(rootResult.overlays.audit?.progress).toEqual({
      done: 2,
      total: 3,
      failed: 1,
      running: 1,
      status: 'failed',
    });
    expect(rootResult.matches.audit?.steps).toHaveLength(1);
  });

  test('marks active and completed edges from source status', () => {
    const steps = [
      makeStep({ pathKey: 'root/foreach:audit', status: 'ok' }),
      makeStep({
        pathKey: 'root/parallel:fan/branch:left/agent:verify',
        status: 'running',
        nodeId: 'verify',
      }),
    ];
    const rootScope = resolveRunGraphScope(ROOT, []);
    if (rootScope === null) {
      throw new Error('expected scope');
    }
    const rootResult = buildRunGraphOverlays({ graph: ROOT, scope: rootScope, steps });
    expect(rootResult.edgeOverlays.e2?.status).toBe('ok');
    expect(rootResult.edgeOverlays.e4?.active).toBeUndefined();
    const branchScope = resolveRunGraphScope(ROOT, [{ nodeId: 'fan', branchId: 'left' }]);
    if (branchScope === null) {
      throw new Error('expected branch scope');
    }
    const branchResult = buildRunGraphOverlays({ graph: BODY, scope: branchScope, steps });
    expect(branchResult.overlays.verify?.status).toBe('running');
    expect(branchResult.edgeOverlays['body-end']?.active).toBe(true);
  });

  test('foreach progress ignores unrelated paths and handles empty item sets', () => {
    const steps = [
      makeStep({ pathKey: 'root/foreach:audit[0]', status: 'ok' }),
      makeStep({ pathKey: 'root/foreach:audit[1]/agent:verify', status: 'running' }),
      makeStep({ pathKey: 'root/foreach:audit_other[0]/agent:verify', status: 'failed' }),
    ];
    const progress = foreachProgressForPaths(['root/foreach:audit'], steps);
    expect(progress?.total).toBe(2);
    expect(progress?.counts.ok).toBe(1);
    expect(progress?.counts.running).toBe(1);
    expect(progress?.percent).toBe(50);
    expect(foreachProgressForPaths(['root/foreach:missing'], steps)).toBeNull();
  });

  test('builds virtualizable foreach items and filters by status/search', () => {
    const steps = [
      makeStep({
        pathKey: 'root/foreach:audit[0]/agent:verify',
        status: 'ok',
        input: { itemKey: 'src/a.ts' },
      }),
      makeStep({
        pathKey: 'root/foreach:audit[1]/agent:verify',
        status: 'failed',
        input: { itemKey: 'src/b.ts' },
        error: { code: 'agent_failed', message: 'parse error' },
      }),
      makeStep({
        pathKey: 'root/foreach:audit[2]/agent:verify',
        status: 'running',
        input: { item: 'src/c.ts' },
      }),
    ];
    const items = foreachItemsForContainer('root/foreach:audit', steps);
    expect(items).toHaveLength(3);
    expect(items[0]?.label).toBe('#0 · src/a.ts');
    expect(items[1]?.errorMessage).toBe('parse error');
    expect(filterForeachItems(items, 'b.ts').map((item) => item.index)).toEqual([1]);
    expect(filterForeachItems(items, '', 'running').map((item) => item.index)).toEqual([2]);
    expect(filterForeachItems(items, 'a.ts', 'failed')).toEqual([]);
  });

  test('collects container paths for selected and aggregate scopes', () => {
    const steps = [makeStep({ pathKey: 'root/foreach:audit', status: 'running' })];
    const scope = resolveRunGraphScope(ROOT, []);
    if (scope === null) {
      throw new Error('expected scope');
    }
    const foreach = ROOT.nodes.find((node) => node.id === 'audit');
    if (foreach === undefined || foreach.type !== 'foreach') {
      throw new Error('expected foreach');
    }
    expect(collectContainerPaths(steps, scope, foreach)).toEqual(['root/foreach:audit']);
  });
});
