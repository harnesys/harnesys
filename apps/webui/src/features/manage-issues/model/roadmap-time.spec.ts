import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import {
  buildLanes,
  buildRange,
  clampDue,
  clampStart,
  dayIndex,
  dayKeyOf,
  isOverdue,
  issueSpan,
} from './roadmap-time.ts';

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

function requiredDayIndex(value: string): number {
  const index = dayIndex(value);
  if (index === null) {
    throw new Error(`Expected a valid day index for ${value}`);
  }
  return index;
}

describe('roadmap time', () => {
  test('day indices roundtrip for date-only and ISO values', () => {
    const index = requiredDayIndex('2026-03-03');
    expect(dayKeyOf(index)).toBe('2026-03-03');
    expect(dayIndex('2026-03-03T23:30:00.000Z')).toBe(index);
    expect(dayIndex('not-a-date')).toBeNull();
    expect(dayIndex(null)).toBeNull();
  });

  test('spans classify bar, milestone and none', () => {
    expect(issueSpan(issue({ startDate: '2026-03-03', dueDate: '2026-03-01' }))).toEqual({
      start: requiredDayIndex('2026-03-01'),
      end: requiredDayIndex('2026-03-03'),
      kind: 'bar',
    });
    expect(issueSpan(issue({ dueDate: '2026-03-05' }))).toEqual({
      start: requiredDayIndex('2026-03-05'),
      end: requiredDayIndex('2026-03-05'),
      kind: 'milestone',
    });
    expect(issueSpan(issue({}))).toBeNull();
  });

  test('overdue is strict before today and ignores closed issues', () => {
    const today = requiredDayIndex('2026-03-10');
    expect(isOverdue(issue({ dueDate: '2026-03-09' }), STATUSES, today)).toBe(true);
    expect(isOverdue(issue({ dueDate: '2026-03-10' }), STATUSES, today)).toBe(false);
    expect(isOverdue(issue({ dueDate: '2026-03-09', statusKey: 'done' }), STATUSES, today)).toBe(
      false,
    );
  });

  test('range covers today and every span with padding and Monday snapping', () => {
    const today = requiredDayIndex('2026-03-10');
    const range = buildRange(
      [issue({ startDate: '2026-03-01', dueDate: '2026-03-30' })],
      today,
      'week',
    );
    expect(range.start).toBeLessThanOrEqual(requiredDayIndex('2026-02-15'));
    expect(range.end).toBeGreaterThanOrEqual(requiredDayIndex('2026-04-13'));
    expect(range.start).toBeLessThanOrEqual(today);
    expect(range.end).toBeGreaterThanOrEqual(today);
    expect(new Date(range.start * 86_400_000).getUTCDay()).toBe(1);
  });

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
      buildLanes([late, long, short], 'none', STATUSES)[0]?.issues.map((entry) => entry.id),
    ).toEqual(['short', 'long', 'late']);
    expect(buildLanes([doing, late], 'status', STATUSES).map((lane) => lane.key)).toEqual([
      'todo',
      'doing',
    ]);
  });

  test('resize clamps keep start before due', () => {
    expect(clampStart(10, 5)).toBe(5);
    expect(clampStart(4, 5)).toBe(4);
    expect(clampDue(10, 5)).toBe(10);
    expect(clampDue(10, 12)).toBe(12);
  });
});
