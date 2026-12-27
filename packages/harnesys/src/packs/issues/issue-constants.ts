import type { AssigneeKind, IssueDependencyType, IssueType } from '../../ports/issue-tracker.ts';

export const ISSUE_TYPES: IssueType[] = [
  'initiative',
  'epic',
  'story',
  'task',
  'bug',
  'research',
  'feature',
  'improvement',
  'review',
];
export const DEPENDENCY_TYPES: IssueDependencyType[] = ['blocks', 'relates', 'duplicate'];
export const ASSIGNEE_KINDS: AssigneeKind[] = ['user', 'agent', 'none'];
