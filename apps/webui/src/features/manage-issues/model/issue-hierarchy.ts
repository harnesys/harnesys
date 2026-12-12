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
