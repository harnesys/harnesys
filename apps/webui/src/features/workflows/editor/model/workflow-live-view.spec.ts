import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';
import { makeStep } from '../../runs/model/run-test-fixtures';
import { buildWorkflowEditorLiveView } from './workflow-live-view';

const INNER_GRAPH: WorkflowGraph = {
  nodes: [
    { id: 'start', type: 'start' },
    { id: 'verify', type: 'transform', label: 'Verify result', code: 'return inputs' },
    { id: 'end', type: 'end' },
  ],
  edges: [
    { id: 'inner-start', from: 'start', fromHandle: 'out', to: 'verify' },
    { id: 'inner-end', from: 'verify', fromHandle: 'out', to: 'end' },
  ],
};

const SPEC: WorkflowSpec = {
  schemaVersion: 1,
  meta: { name: 'Live view', tags: [] },
  inputs: { type: 'object', properties: {} },
  outputs: { type: 'object', properties: {} },
  phases: [],
  graph: {
    nodes: [
      { id: 'start', type: 'start' },
      {
        id: 'audit',
        type: 'foreach',
        label: 'Audit files',
        items: 'inputs.files',
        maxItems: 100,
        errorMode: 'fail-fast',
        streaming: false,
        body: INNER_GRAPH,
      },
      { id: 'end', type: 'end' },
    ],
    edges: [
      { id: 'e-start', from: 'start', fromHandle: 'out', to: 'audit' },
      { id: 'e-done', from: 'audit', fromHandle: 'done', to: 'end' },
    ],
  },
};

describe('workflow editor live view', () => {
  test('returns no overlays when execution is not active', () => {
    const view = buildWorkflowEditorLiveView({
      spec: SPEC,
      drillPath: [],
      steps: [makeStep()],
      active: false,
    });
    expect(view.overlays).toEqual({});
    expect(view.edgeOverlays).toEqual({});
    expect(view.activeNode).toBeNull();
    expect(view.activeNodeLabel).toBeNull();
  });

  test('highlights the running root node and its outgoing edge', () => {
    const steps = [
      makeStep({
        id: 'step-audit',
        nodeId: 'audit',
        nodeType: 'foreach',
        pathKey: 'root/foreach:audit',
        status: 'running',
      }),
    ];
    const view = buildWorkflowEditorLiveView({
      spec: SPEC,
      drillPath: [],
      steps,
      active: true,
      now: Date.parse('2026-01-01T00:00:05.000Z'),
    });
    expect(view.overlays.audit?.status).toBe('running');
    expect(view.edgeOverlays['e-done']?.active).toBe(true);
    expect(view.activeNode).toEqual({ nodeId: 'audit', status: 'running', kind: 'running' });
    expect(view.activeNodeLabel).toBe('Audit files');
  });

  test('resolves the active child node when drilled into a container', () => {
    const steps = [
      makeStep({
        id: 'step-verify',
        nodeId: 'verify',
        nodeType: 'transform',
        pathKey: 'root/foreach:audit[2]/transform:verify',
        status: 'running',
      }),
    ];
    const view = buildWorkflowEditorLiveView({
      spec: SPEC,
      drillPath: [{ nodeId: 'audit' }],
      steps,
      active: true,
      now: Date.parse('2026-01-01T00:00:05.000Z'),
    });
    expect(view.overlays.verify?.status).toBe('running');
    expect(view.edgeOverlays['inner-end']?.active).toBe(true);
    expect(view.activeNode).toEqual({ nodeId: 'verify', status: 'running', kind: 'running' });
    expect(view.activeNodeLabel).toBe('Verify result');
  });

  test('falls back to the start node for a queued run with no steps yet', () => {
    const view = buildWorkflowEditorLiveView({
      spec: SPEC,
      drillPath: [],
      steps: [],
      active: true,
    });
    expect(view.activeNode).toEqual({ nodeId: 'start', status: undefined, kind: 'start' });
    expect(view.activeNodeLabel).toBe('start');
  });
});
