import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { ROADMAP_LANE_HEADER_HEIGHT, ROADMAP_ROW_HEIGHT } from './roadmap-time.ts';
import {
  buildLanes,
  buildRowLayout,
  buildTreeRows,
  filterCollapsedRows,
  treeContextIssueIds,
} from './roadmap-tree.ts';

const STATUSES: BoardStatus[] = [
  { key: 'todo', label: 'Todo', category: 'backlog', order: 1, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 2, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
];

function issue(overrides: Partial<IssueRecord>): IssueRecord {
  return {
    id: 'issue-1',
    boardId: 'board-1',
    title: 'Issue',
    description: '',
    statusKey: 'todo',
    priority: 3,
    type: 'task',
    assignee: null,
    assigneeActorId: null,
    assigneeKind: 'none',
    assignedBy: null,
    assignedAt: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('roadmap tree', () => {
  test('lanes order by span start, span end and title; status lanes follow board order', () => {
    const late = issue({ id: 'late', title: 'Late', startDate: '2026-03-20' });
    const long = issue({
      id: 'long',
      title: 'Long',
      startDate: '2026-03-05',
      dueDate: '2026-03-25',
    });
    const short = issue({
      id: 'short',
      title: 'Short',
      startDate: '2026-03-05',
      dueDate: '2026-03-08',
    });
    const doing = issue({
      id: 'doing',
      title: 'Doing',
      statusKey: 'doing',
      startDate: '2026-03-01',
    });
    expect(
      buildLanes([late, long, short], 'none', STATUSES, [late, long, short], 'UTC')[0]?.rows.map(
        (row) => row.issue.id,
      ),
    ).toEqual(['short', 'long', 'late']);
    expect(
      buildLanes([doing, late], 'status', STATUSES, [doing, late], 'UTC').map((lane) => lane.key),
    ).toEqual(['todo', 'doing']);
  });

  test('tree rows keep scheduled issues, undated ancestors and sibling span order', () => {
    const epic = issue({ id: 'epic', title: 'Epic' });
    const parent = issue({
      id: 'parent',
      title: 'Parent',
      parentIssueId: 'epic',
      startDate: '2026-03-05',
      dueDate: '2026-03-10',
    });
    const childLate = issue({
      id: 'child-late',
      title: 'Late child',
      parentIssueId: 'parent',
      startDate: '2026-03-06',
    });
    const childEarly = issue({
      id: 'child-early',
      title: 'Early child',
      parentIssueId: 'parent',
      startDate: '2026-03-04',
    });
    const lonely = issue({ id: 'lonely', title: 'Lonely', startDate: '2026-03-02' });
    const idle = issue({ id: 'idle', title: 'Idle' });
    const rows = buildTreeRows([epic, parent, childLate, childEarly, lonely, idle], 'UTC');
    expect(rows.map((row) => [row.issue.id, row.depth, row.hasChildren])).toEqual([
      ['lonely', 0, false],
      ['epic', 0, true],
      ['parent', 1, true],
      ['child-early', 2, false],
      ['child-late', 2, false],
    ]);
    expect(rows.map((row) => row.descendantCount)).toEqual([0, 3, 2, 0, 0]);
    expect(rows.some((row) => row.issue.id === 'idle')).toBe(false);
  });

  test('collapsed ids hide their descendants but keep the parent row', () => {
    const epic = issue({ id: 'epic', title: 'Epic' });
    const parent = issue({
      id: 'parent',
      title: 'Parent',
      parentIssueId: 'epic',
      startDate: '2026-03-05',
    });
    const child = issue({
      id: 'child',
      title: 'Child',
      parentIssueId: 'parent',
      startDate: '2026-03-06',
    });
    const lonely = issue({ id: 'lonely', title: 'Lonely', startDate: '2026-03-02' });
    const rows = buildTreeRows([epic, parent, child, lonely], 'UTC');
    expect(filterCollapsedRows(rows, new Set(['parent'])).map((row) => row.issue.id)).toEqual([
      'lonely',
      'epic',
      'parent',
    ]);
    expect(filterCollapsedRows(rows, new Set(['epic'])).map((row) => row.issue.id)).toEqual([
      'lonely',
      'epic',
    ]);
  });

  test('row layout tops align lane headers and rows; tree has no lane headers', () => {
    const todoEarly = issue({ id: 'todo-early', startDate: '2026-03-02' });
    const todoLate = issue({ id: 'todo-late', startDate: '2026-03-04' });
    const doing = issue({ id: 'doing', statusKey: 'doing', startDate: '2026-03-03' });
    const lanes = buildLanes(
      [todoEarly, todoLate, doing],
      'status',
      STATUSES,
      [todoEarly, todoLate, doing],
      'UTC',
    );
    const layout = buildRowLayout(lanes, 'status', new Set());
    expect(layout.lanes.map((lane) => lane.headerTop)).toEqual([
      0,
      ROADMAP_LANE_HEADER_HEIGHT + 2 * ROADMAP_ROW_HEIGHT,
    ]);
    expect(layout.lanes[0]?.rows.map((row) => row.top)).toEqual([
      ROADMAP_LANE_HEADER_HEIGHT,
      ROADMAP_LANE_HEADER_HEIGHT + ROADMAP_ROW_HEIGHT,
    ]);
    expect(layout.lanes[1]?.rows.map((row) => row.top)).toEqual([
      ROADMAP_LANE_HEADER_HEIGHT + 2 * ROADMAP_ROW_HEIGHT + ROADMAP_LANE_HEADER_HEIGHT,
    ]);
    expect(layout.height).toBe(3 * ROADMAP_ROW_HEIGHT + 2 * ROADMAP_LANE_HEADER_HEIGHT);
    const treeLayout = buildRowLayout(
      buildLanes([todoEarly, doing], 'tree', STATUSES, [todoEarly, doing], 'UTC'),
      'tree',
      new Set(),
    );
    expect(treeLayout.lanes[0]?.headerTop).toBeNull();
    expect(treeLayout.rows.map((row) => row.top)).toEqual([0, ROADMAP_ROW_HEIGHT]);
  });

  test('hidden descendant count is cycle-safe and matches collapsed rows', () => {
    const first = issue({
      id: 'first',
      title: 'First',
      parentIssueId: 'second',
      startDate: '2026-03-02',
    });
    const second = issue({
      id: 'second',
      title: 'Second',
      parentIssueId: 'first',
      startDate: '2026-03-03',
    });
    const rows = buildTreeRows([first, second], 'UTC');
    expect(
      rows.map((row) => [row.issue.id, row.depth, row.hasChildren, row.descendantCount]),
    ).toEqual([
      ['first', 0, true, 1],
      ['second', 1, true, 0],
    ]);
    expect(filterCollapsedRows(rows, new Set(['first'])).map((row) => row.issue.id)).toEqual([
      'first',
    ]);
    expect(filterCollapsedRows(rows, new Set(['second'])).map((row) => row.issue.id)).toEqual([
      'first',
      'second',
    ]);
  });

  test('tree context rows are excluded from the unscheduled tray only in tree mode', () => {
    const context = issue({ id: 'context', title: 'Context' });
    const child = issue({
      id: 'child',
      title: 'Child',
      parentIssueId: 'context',
      startDate: '2026-03-02',
    });
    const rows = buildTreeRows([context, child], 'UTC');
    expect(treeContextIssueIds(rows, 'tree', 'UTC')).toEqual(new Set(['context']));
    expect(treeContextIssueIds(rows, 'none', 'UTC')).toEqual(new Set());
  });
});
