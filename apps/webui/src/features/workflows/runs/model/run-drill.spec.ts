import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import {
  clampItemIndex,
  enterDrillAtNode,
  enterDrillTarget,
  exitDrill,
  moveRovingIndex,
  moveRovingNodeId,
  pathAfterExitingDrill,
  selectItemIndex,
} from './run-drill';

const START: WorkflowNode = { id: 'start', type: 'start' };
const AGENT: WorkflowNode = {
  id: 'verify',
  type: 'agent',
  prompt: 'verify',
  agentId: '11111111-1111-4111-8111-111111111111',
};
const BODY: WorkflowGraph = { nodes: [START, AGENT], edges: [] };
const FOREACH: WorkflowNode = {
  id: 'audit',
  type: 'foreach',
  items: 'inputs.files',
  body: BODY,
  maxItems: 10,
  errorMode: 'fail-fast',
  streaming: false,
};
const ROOT: WorkflowGraph = {
  nodes: [START, FOREACH],
  edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' }],
};

describe('run drill keyboard navigation', () => {
  test('moves roving index with wrap-around and clamped corners', () => {
    expect(moveRovingIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(moveRovingIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(moveRovingIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(moveRovingIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(moveRovingIndex(1, 'Home', 3)).toBe(0);
    expect(moveRovingIndex(1, 'End', 3)).toBe(2);
    expect(moveRovingIndex(0, 'ArrowRight', 0)).toBe(-1);
    expect(moveRovingNodeId('start', 'ArrowDown', ['start', 'audit'])).toBe('audit');
    expect(moveRovingNodeId(null, 'ArrowUp', ['start', 'audit'])).toBe('audit');
    expect(moveRovingNodeId('start', 'ArrowDown', [])).toBeNull();
  });

  test('enters and exits container drills', () => {
    const entered = enterDrillAtNode(ROOT, [], 'audit');
    expect(entered?.path).toEqual([{ nodeId: 'audit' }]);
    expect(entered?.graph).toBe(BODY);
    expect(enterDrillAtNode(ROOT, [], 'verify')).toBeNull();
    expect(enterDrillAtNode(ROOT, [{ nodeId: 'audit' }], 'audit')).toBeNull();
    expect(enterDrillTarget(ROOT, [], FOREACH)).toEqual([{ nodeId: 'audit' }]);
    expect(enterDrillTarget(ROOT, [], START)).toBeNull();
    expect(exitDrill([{ nodeId: 'audit' }])).toEqual([]);
    expect(exitDrill([])).toEqual([]);
    expect(pathAfterExitingDrill([{ nodeId: 'audit' }])).toEqual({
      path: [],
      focusedNodeId: 'audit',
    });
  });

  test('selects and clamps item indexes per breadcrumb', () => {
    expect(clampItemIndex(5, 3)).toBe(2);
    expect(clampItemIndex(-1, 3)).toBe(0);
    expect(clampItemIndex(1, 0)).toBeNull();
    expect(selectItemIndex({}, 'audit', 4)).toEqual({ audit: 4 });
    expect(selectItemIndex({ audit: 4 }, 'audit', null)).toEqual({});
  });
});
