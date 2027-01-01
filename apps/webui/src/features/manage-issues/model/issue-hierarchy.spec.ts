import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '@harnesys/studio-shared';
import { buildIssueTree, visibleIssueTreeRows } from './issue-hierarchy.ts';

function issue(id: string, parentIssueId: string | null = null): IssueRecord {
  return { id, parentIssueId } as IssueRecord;
}

describe('issue list tree', () => {
  test('nests children under parents preserving sibling order', () => {
    const rows = buildIssueTree([
      issue('parent'),
      issue('child-a', 'parent'),
      issue('other'),
      issue('grandchild', 'child-a'),
      issue('child-b', 'parent'),
    ]);
    expect(
      rows.map((row) => [row.issue.id, row.depth, row.hasChildren, row.descendantCount]),
    ).toEqual([
      ['parent', 0, true, 3],
      ['child-a', 1, true, 1],
      ['grandchild', 2, false, 0],
      ['child-b', 1, false, 0],
      ['other', 0, false, 0],
    ]);
    const grandchild = rows.find((row) => row.issue.id === 'grandchild');
    expect(grandchild?.ancestorLines).toEqual([true]);
    const childB = rows.find((row) => row.issue.id === 'child-b');
    expect(childB?.isLast).toBe(true);
  });

  test('lifts children with a filtered-out parent to the top level', () => {
    const rows = buildIssueTree([issue('orphan', 'missing')]);
    expect(rows.map((row) => [row.issue.id, row.depth])).toEqual([['orphan', 0]]);
  });

  test('collapsing a node hides its descendants only', () => {
    const rows = buildIssueTree([
      issue('parent'),
      issue('child', 'parent'),
      issue('grandchild', 'child'),
      issue('other'),
    ]);
    const visible = visibleIssueTreeRows(rows, new Set(['child']));
    expect(visible.map((row) => row.issue.id)).toEqual(['parent', 'child', 'other']);
    expect(visibleIssueTreeRows(rows, new Set(['parent'])).map((row) => row.issue.id)).toEqual([
      'parent',
      'other',
    ]);
  });

  test('keeps cyclic parents from looping forever', () => {
    const rows = buildIssueTree([issue('a', 'b'), issue('b', 'a')]);
    expect(rows.map((row) => row.issue.id)).toEqual(['a', 'b']);
  });
});
