import type { IssueRecord } from '@harnesys/studio-shared';
import { alert } from '@/shared/services/overlay';

export function confirmDeleteIssue(issue: IssueRecord): Promise<boolean> {
  return alert.confirm({
    title: `Delete "${issue.title}"?`,
    description: 'The issue will be permanently deleted.',
    confirmText: 'Delete issue',
    variant: 'destructive',
  });
}

export function confirmArchiveFinishedIssues(count: number): Promise<boolean> {
  return alert.confirm({
    title: `Archive ${count} ${count === 1 ? 'issue' : 'issues'}?`,
    description: 'They leave the board and can be restored from the Archived filter.',
    confirmText: 'Archive all',
    testId: 'issue-column-archive-confirm',
  });
}
