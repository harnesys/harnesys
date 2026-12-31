import { describe, expect, test } from 'bun:test';
import {
  buildWorkflowRunsListView,
  filterGraphNodes,
  filterStaleTerminalRuns,
  upsertRunInList,
  workflowRunsListLimitNotice,
} from './run-list';
import { workflowRunBackPath, workflowRunPath, workflowRunsPath } from './run-routes';
import { makeGraph, makeRun } from './run-test-fixtures';

describe('workflow runs list filtering', () => {
  const runs = [
    makeRun({
      id: 'run-1',
      status: 'running',
      origin: 'ui',
      definitionName: 'Audit repo',
      createdAt: '2026-01-03T00:00:00.000Z',
    }),
    makeRun({
      id: 'run-2',
      status: 'failed',
      origin: 'schedule',
      definitionName: 'Nightly check',
      errorCode: 'agent_failed',
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    makeRun({
      id: 'run-3',
      status: 'completed',
      origin: 'issue',
      definitionName: 'Audit repo',
      createdAt: '2026-01-02T00:00:00.000Z',
    }),
  ];

  test('filters by query, status and origin and sorts newest first', () => {
    const view = buildWorkflowRunsListView(runs);
    expect(view.visible.map((run) => run.id)).toEqual(['run-1', 'run-3', 'run-2']);
    expect(view.activeCount).toBe(1);
    expect(view.visibleActiveCount).toBe(1);
    expect(view.countsByStatus.running).toBe(1);
    expect(view.countsByStatus.failed).toBe(1);
    const failedView = buildWorkflowRunsListView(runs, { status: 'failed' });
    expect(failedView.visible.map((run) => run.id)).toEqual(['run-2']);
    expect(failedView.activeCount).toBe(1);
    expect(failedView.visibleActiveCount).toBe(0);
    expect(
      buildWorkflowRunsListView(runs, { origin: 'issue' }).visible.map((run) => run.id),
    ).toEqual(['run-3']);
    expect(
      buildWorkflowRunsListView(runs, { query: 'AGENT_FAILED' }).visible.map((run) => run.id),
    ).toEqual(['run-2']);
    expect(
      buildWorkflowRunsListView(runs, { query: 'audit', sort: 'oldest' }).visible.map(
        (run) => run.id,
      ),
    ).toEqual(['run-3', 'run-1']);
  });

  test('discloses the loaded run limit only when capped', () => {
    expect(workflowRunsListLimitNotice(49)).toBeNull();
    expect(workflowRunsListLimitNotice(50)).toBe(
      'Showing latest 50 runs; filters apply to loaded runs.',
    );
    expect(workflowRunsListLimitNotice(3, 3)).toBe(
      'Showing latest 3 runs; filters apply to loaded runs.',
    );
  });

  test('upserts runs without duplicates', () => {
    const next = makeRun({ id: 'run-1', status: 'completed' });
    const updated = upsertRunInList(runs, next);
    expect(updated).toHaveLength(3);
    expect(updated.find((run) => run.id === 'run-1')?.status).toBe('completed');
    expect(upsertRunInList(runs, makeRun({ id: 'run-4' }))).toHaveLength(4);
  });

  test('bounds list size while keeping active runs', () => {
    const many = [
      makeRun({ id: 'active-1', status: 'running', createdAt: '2026-01-01T00:00:00.000Z' }),
      ...Array.from({ length: 10 }, (_, index) =>
        makeRun({
          id: `done-${index}`,
          status: 'completed',
          createdAt: `2026-01-${String(index + 2).padStart(2, '0')}T00:00:00.000Z`,
        }),
      ),
    ];
    const bounded = filterStaleTerminalRuns(many, 4);
    expect(bounded).toHaveLength(4);
    expect(bounded[0]?.id).toBe('active-1');
    expect(bounded[1]?.id).toBe('done-9');
  });

  test('filters graph nodes for the virtualized node list', () => {
    const graph = makeGraph();
    const entries = filterGraphNodes(graph, { start: 'ok' }, 'work');
    expect(entries.map((entry) => entry.node.id)).toEqual(['work']);
    expect(
      filterGraphNodes(graph, { work: 'running' }, '', 'running').map((entry) => entry.node.id),
    ).toEqual(['work']);
    expect(filterGraphNodes(graph, {}, '', 'ok')).toEqual([]);
  });

  test('builds stable run route paths', () => {
    expect(workflowRunPath('org/1', 'wf 2', 'run3')).toBe('/o/org%2F1/workflows/wf%202/runs/run3');
    expect(workflowRunsPath('org')).toBe('/o/org/workflows');
    expect(workflowRunsPath('org', 'wf')).toBe('/o/org/workflows/wf/runs');
    expect(workflowRunBackPath('org', 'wf')).toBe('/o/org/workflows/wf?tab=runs');
    expect(workflowRunBackPath('org', 'wf', 'library-runs')).toBe('/o/org/workflows?tab=runs');
  });
});
