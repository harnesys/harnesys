import type { IssueRecord, IssueType } from '@harnesys/studio-shared';

export interface EpicOption {
  id: string;
  title: string;
  count: number;
}

function childrenByParent(issues: IssueRecord[]): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const issue of issues) {
    if (issue.parentIssueId === null) {
      continue;
    }
    const siblings = children.get(issue.parentIssueId);
    if (siblings) {
      siblings.push(issue.id);
    } else {
      children.set(issue.parentIssueId, [issue.id]);
    }
  }
  return children;
}

export function descendantIds(issues: IssueRecord[], rootId: string): Set<string> {
  const children = childrenByParent(issues);
  const visited = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === undefined) {
      continue;
    }
    for (const childId of children.get(current) ?? []) {
      if (visited.has(childId)) {
        continue;
      }
      visited.add(childId);
      queue.push(childId);
    }
  }
  return visited;
}

export function epicOptions(issues: IssueRecord[]): EpicOption[] {
  return issues
    .filter((issue) => issue.archivedAt === null && issue.type === 'epic')
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((epic) => {
      const ids = descendantIds(issues, epic.id);
      let count = 0;
      for (const issue of issues) {
        if (issue.id !== epic.id && issue.archivedAt === null && ids.has(issue.id)) {
          count += 1;
        }
      }
      return { id: epic.id, title: epic.title, count };
    });
}

export function filterToEpic(issues: IssueRecord[], rootId: string): IssueRecord[] {
  const ids = descendantIds(issues, rootId);
  return issues.filter((issue) => ids.has(issue.id));
}

export interface IssueTreeRow {
  issue: IssueRecord;
  depth: number;
  hasChildren: boolean;
  isLast: boolean;
  /** For each ancestor depth, whether its connector line continues past this row. */
  ancestorLines: readonly boolean[];
  descendantCount: number;
}

function assignDescendantCounts(rows: IssueTreeRow[]): void {
  for (let start = 0; start < rows.length; start += 1) {
    const row = rows[start];
    if (row === undefined) {
      continue;
    }
    let end = start + 1;
    while (end < rows.length && (rows[end]?.depth ?? 0) > row.depth) {
      end += 1;
    }
    row.descendantCount = end - start - 1;
  }
}

export function buildIssueTree(issues: readonly IssueRecord[]): IssueTreeRow[] {
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  const children = new Map<string, IssueRecord[]>();
  const roots: IssueRecord[] = [];
  for (const issue of issues) {
    const parentId = issue.parentIssueId;
    if (parentId === null || parentId === issue.id || !byId.has(parentId)) {
      roots.push(issue);
      continue;
    }
    const bucket = children.get(parentId);
    if (bucket === undefined) {
      children.set(parentId, [issue]);
    } else {
      bucket.push(issue);
    }
  }
  const rows: IssueTreeRow[] = [];
  const walked = new Set<string>();
  const visit = (
    issue: IssueRecord,
    depth: number,
    isLast: boolean,
    ancestorLines: readonly boolean[],
  ): void => {
    if (walked.has(issue.id)) {
      return;
    }
    walked.add(issue.id);
    const kids = children.get(issue.id) ?? [];
    rows.push({
      issue,
      depth,
      hasChildren: kids.length > 0,
      isLast,
      ancestorLines,
      descendantCount: 0,
    });
    const childAncestorLines = depth === 0 ? [] : [...ancestorLines, !isLast];
    for (let index = 0; index < kids.length; index += 1) {
      const kid = kids[index];
      if (kid !== undefined) {
        visit(kid, depth + 1, index === kids.length - 1, childAncestorLines);
      }
    }
  };
  for (let index = 0; index < roots.length; index += 1) {
    const root = roots[index];
    if (root !== undefined) {
      visit(root, 0, index === roots.length - 1, []);
    }
  }
  for (const issue of issues) {
    if (!walked.has(issue.id)) {
      visit(issue, 0, true, []);
    }
  }
  assignDescendantCounts(rows);
  return rows;
}

export function visibleIssueTreeRows(
  rows: readonly IssueTreeRow[],
  collapsed: ReadonlySet<string>,
): IssueTreeRow[] {
  if (collapsed.size === 0) {
    return [...rows];
  }
  const visible: IssueTreeRow[] = [];
  const collapsedDepths: number[] = [];
  for (const row of rows) {
    while (collapsedDepths.length > 0 && collapsedDepths[collapsedDepths.length - 1] >= row.depth) {
      collapsedDepths.pop();
    }
    if (collapsedDepths.length > 0) {
      continue;
    }
    visible.push(row);
    if (row.hasChildren && collapsed.has(row.issue.id)) {
      collapsedDepths.push(row.depth);
    }
  }
  return visible;
}

export function childTypeFor(parent: IssueType): IssueType {
  switch (parent) {
    case 'initiative':
      return 'epic';
    case 'epic':
      return 'story';
    case 'story':
      return 'task';
    default:
      return 'task';
  }
}
