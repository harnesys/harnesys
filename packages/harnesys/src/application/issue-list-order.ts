import type { IssueListDir, IssueListSort, IssueRecord } from '../ports/issue-tracker.ts';

export const ISSUE_LIST_SORTS: readonly IssueListSort[] = [
  'createdAt',
  'updatedAt',
  'priority',
  'title',
];
export const ISSUE_LIST_DIRS: readonly IssueListDir[] = ['asc', 'desc'];
export const DEFAULT_ISSUE_LIST_SORT: IssueListSort = 'createdAt';
export const DEFAULT_ISSUE_LIST_DIR: IssueListDir = 'asc';

function compareStrings(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function comparePrimary(a: IssueRecord, b: IssueRecord, sort: IssueListSort): number {
  switch (sort) {
    case 'createdAt':
      return compareStrings(a.createdAt, b.createdAt);
    case 'updatedAt':
      return compareStrings(a.updatedAt, b.updatedAt);
    case 'priority': {
      if (a.priority === b.priority) {
        return 0;
      }
      return a.priority < b.priority ? -1 : 1;
    }
    case 'title':
      return compareStrings(a.title, b.title);
  }
}

function compareTimestampThenId(a: IssueRecord, b: IssueRecord): number {
  const at = compareStrings(a.createdAt, b.createdAt);
  return at === 0 ? compareStrings(a.id, b.id) : at;
}

function compareIssueRecords(
  a: IssueRecord,
  b: IssueRecord,
  sort: IssueListSort = DEFAULT_ISSUE_LIST_SORT,
  dir: IssueListDir = DEFAULT_ISSUE_LIST_DIR,
): number {
  const primary = comparePrimary(a, b, sort);
  if (primary !== 0) {
    return dir === 'desc' ? -primary : primary;
  }
  return sort === 'createdAt' ? compareStrings(a.id, b.id) : compareTimestampThenId(a, b);
}

export function sortIssueRecords(
  items: readonly IssueRecord[],
  sort: IssueListSort = DEFAULT_ISSUE_LIST_SORT,
  dir: IssueListDir = DEFAULT_ISSUE_LIST_DIR,
): IssueRecord[] {
  return [...items].sort((a, b) => compareIssueRecords(a, b, sort, dir));
}
