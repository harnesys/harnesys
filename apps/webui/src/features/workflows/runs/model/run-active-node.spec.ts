import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import type { WorkflowNodeOverlay } from '../../common/model/graph-types';
import {
  activeNodeFromLiveSteps,
  pickRunActiveNode,
  resolveRunActiveNode,
  runActiveNodePrefix,
} from './run-active-node';
import type { RunNodeMatch } from './run-overlays';
import { makeStep } from './run-test-fixtures';

const START: WorkflowNode = { id: 'start', type: 'start' };
const FIRST: WorkflowNode = {
  id: 'normalize',
  type: 'transform',
  code: 'return inputs',
};
const HUMAN: WorkflowNode = {
  id: 'approval',
  label: 'Approve results',
  type: 'human',
  kind: 'approval',
  title: 'Approve results',
  allowAttachments: false,
  onTimeout: 'fail',
};
const END: WorkflowNode = { id: 'end', type: 'end' };
const GRAPH: WorkflowGraph = {
  nodes: [START, FIRST, HUMAN, END],
  edges: [
    { id: 'e1', from: 'start', fromHandle: 'out', to: 'normalize' },
    { id: 'e2', from: 'normalize', fromHandle: 'out', to: 'approval' },
    { id: 'e3', from: 'approval', fromHandle: 'out', to: 'end' },
  ],
};

function matchesFrom(
  entries: Record<string, ReturnType<typeof makeStep>[]>,
): Record<string, RunNodeMatch> {
  const result: Record<string, RunNodeMatch> = {};
  for (const [nodeId, steps] of Object.entries(entries)) {
    result[nodeId] = { instances: [], steps };
  }
  return result;
}

describe('active run node selection', () => {
  test('prefers running over waiting and completed nodes', () => {
    const overlays: Record<string, WorkflowNodeOverlay> = {
      start: { status: 'ok' },
      normalize: { status: 'waiting' },
      approval: { status: 'running' },
    };
    const matches = matchesFrom({
      normalize: [makeStep({ nodeId: 'normalize', status: 'waiting' })],
      approval: [
        makeStep({
          nodeId: 'approval',
          status: 'running',
          startedAt: '2026-01-01T00:00:10.000Z',
        }),
      ],
    });
    expect(pickRunActiveNode({ graph: GRAPH, overlays, matches })).toEqual({
      nodeId: 'approval',
      status: 'running',
      kind: 'running',
    });
  });

  test('prefers waiting (for example a human task) over the last completed node', () => {
    const overlays: Record<string, WorkflowNodeOverlay> = {
      start: { status: 'ok' },
      normalize: { status: 'ok' },
      approval: { status: 'waiting' },
    };
    const matches = matchesFrom({
      normalize: [
        makeStep({
          nodeId: 'normalize',
          status: 'ok',
          settledAt: '2026-01-01T00:00:12.000Z',
        }),
      ],
      approval: [
        makeStep({
          nodeId: 'approval',
          status: 'waiting',
          startedAt: '2026-01-01T00:00:13.000Z',
          settledAt: null,
        }),
      ],
    });
    expect(pickRunActiveNode({ graph: GRAPH, overlays, matches })).toEqual({
      nodeId: 'approval',
      status: 'waiting',
      kind: 'waiting',
    });
  });

  test('falls back to the latest completed/started step in the current scope', () => {
    const overlays: Record<string, WorkflowNodeOverlay> = {
      start: { status: 'ok' },
      normalize: { status: 'ok' },
    };
    const matches = matchesFrom({
      start: [
        makeStep({
          nodeId: 'start',
          status: 'ok',
          settledAt: '2026-01-01T00:00:01.000Z',
        }),
      ],
      normalize: [
        makeStep({
          nodeId: 'normalize',
          status: 'ok',
          settledAt: '2026-01-01T00:00:05.000Z',
        }),
      ],
    });
    expect(pickRunActiveNode({ graph: GRAPH, overlays, matches })).toEqual({
      nodeId: 'normalize',
      status: 'ok',
      kind: 'last',
    });
  });

  test('reports failed/indeterminate as the current last node', () => {
    const overlays: Record<string, WorkflowNodeOverlay> = {
      normalize: { status: 'failed', errorMessage: 'boom' },
    };
    const matches = matchesFrom({
      normalize: [
        makeStep({
          nodeId: 'normalize',
          status: 'failed',
          settledAt: '2026-01-01T00:00:05.000Z',
        }),
      ],
    });
    const active = pickRunActiveNode({ graph: GRAPH, overlays, matches });
    expect(active).toEqual({ nodeId: 'normalize', status: 'failed', kind: 'last' });
    expect(active === null ? '' : runActiveNodePrefix(active)).toBe('Failed');
  });

  test('falls back to the start node before any live step matches the scope', () => {
    const active = pickRunActiveNode({ graph: GRAPH, overlays: {}, matches: {} });
    expect(active).toEqual({ nodeId: 'start', status: undefined, kind: 'start' });
    expect(active === null ? '' : runActiveNodePrefix(active)).toBe('Start');
  });

  test('uses only nodes from the passed scope graph', () => {
    const innerGraph: WorkflowGraph = {
      nodes: [START, FIRST, END],
      edges: [],
    };
    const overlays: Record<string, WorkflowNodeOverlay> = {
      normalize: { status: 'running' },
      approval: { status: 'waiting' },
    };
    // The parent-scope human node is not in the drilled-in graph, so it must
    // not win over the inner running node.
    const active = pickRunActiveNode({ graph: innerGraph, overlays, matches: {} });
    expect(active?.nodeId).toBe('normalize');
    expect(active?.kind).toBe('running');
  });

  test('resolves nested live steps to the container on the root graph and the child when drilled in', () => {
    const branchGraph: WorkflowGraph = { nodes: [FIRST, END], edges: [] };
    const rootWithParallel: WorkflowGraph = {
      nodes: [
        START,
        {
          id: 'fan',
          type: 'parallel',
          errorMode: 'fail-fast',
          branches: [{ id: 'left', graph: branchGraph }],
        },
        END,
      ],
      edges: [],
    };
    const steps = [
      makeStep({
        nodeId: 'normalize',
        nodeType: 'transform',
        pathKey: 'root/parallel:fan/branch:left/transform:normalize',
        status: 'running',
      }),
    ];
    expect(activeNodeFromLiveSteps(rootWithParallel, steps)?.nodeId).toBe('fan');
    expect(activeNodeFromLiveSteps(branchGraph, steps)?.nodeId).toBe('normalize');
    expect(
      resolveRunActiveNode({
        graph: rootWithParallel,
        overlays: {},
        matches: {},
        steps,
      }),
    ).toEqual({ nodeId: 'fan', status: 'running', kind: 'running' });
  });

  test('formats indicator prefixes', () => {
    expect(runActiveNodePrefix({ nodeId: 'a', status: 'running', kind: 'running' })).toBe('Active');
    expect(runActiveNodePrefix({ nodeId: 'a', status: 'waiting', kind: 'waiting' })).toBe(
      'Waiting',
    );
    expect(runActiveNodePrefix({ nodeId: 'a', status: 'ok', kind: 'last' })).toBe('Last');
    expect(runActiveNodePrefix({ nodeId: 'a', status: 'queued', kind: 'last' })).toBe('Queued');
  });
});
