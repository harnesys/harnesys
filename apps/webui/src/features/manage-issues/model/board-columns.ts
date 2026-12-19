import type { AssignAction } from '@harnesys/contracts';
import type {
  BoardRuleRecord,
  BoardStatus,
  IssueRecord,
  StatusCategory,
} from '@harnesys/studio-shared';
import { STATUS_CATEGORIES } from '@harnesys/studio-shared';
import { cn } from '@/shared/lib/utils';

export const STATUS_CATEGORY_LABELS: Record<StatusCategory, string> = {
  backlog: 'Backlog',
  started: 'Started',
  finished: 'Finished',
  cancelled: 'Cancelled',
};

export const STATUS_CATEGORY_OPTIONS: { value: StatusCategory; label: string }[] =
  STATUS_CATEGORIES.map((value) => ({
    value,
    label: STATUS_CATEGORY_LABELS[value],
  }));

export interface BoardCategoryCount {
  category: StatusCategory;
  count: number;
}

export function countIssuesByCategory(
  statuses: BoardStatus[],
  issues: IssueRecord[],
): BoardCategoryCount[] {
  const counts = new Map<StatusCategory, number>();
  for (const issue of issues) {
    const status = statusOf(statuses, issue.statusKey);
    if (!status) {
      continue;
    }
    counts.set(status.category, (counts.get(status.category) ?? 0) + 1);
  }
  return STATUS_CATEGORIES.flatMap((category) => {
    const count = counts.get(category) ?? 0;
    return count > 0 ? [{ category, count }] : [];
  });
}

export function isClosedCategory(status: BoardStatus): boolean {
  return status.category === 'finished' || status.category === 'cancelled';
}

export function issueIsClosed(issue: IssueRecord, statuses: BoardStatus[]): boolean {
  if (issue.closedAt !== null || issue.archivedAt !== null) {
    return true;
  }
  const status = statusOf(statuses, issue.statusKey);
  return status !== undefined && isClosedCategory(status);
}

export function canQuickCreate(status: BoardStatus): boolean {
  return !isClosedCategory(status);
}

export function sortedStatuses(statuses: BoardStatus[]): BoardStatus[] {
  return [...statuses].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

export function statusOf(statuses: BoardStatus[], statusKey: string): BoardStatus | undefined {
  return statuses.find((status) => status.key === statusKey);
}

function ruleTriggerStatusKey(rule: BoardRuleRecord): string | null {
  return rule.trigger.type === 'status_entered' ? rule.trigger.statusKey : null;
}

export function rulesForStatus(rules: BoardRuleRecord[], statusKey: string): BoardRuleRecord[] {
  return rules
    .filter((rule) => rule.enabled && ruleTriggerStatusKey(rule) === statusKey)
    .sort((a, b) => a.position - b.position);
}

export function ruleAssignActions(rule: BoardRuleRecord): AssignAction[] {
  return rule.actions.filter((action): action is AssignAction => action.type === 'assign');
}

export function issueHasRule(
  rules: BoardRuleRecord[],
  statuses: BoardStatus[],
  issue: IssueRecord,
): boolean {
  const matched = rulesForStatus(rules, issue.statusKey).filter((rule) =>
    rule.conditions.every(
      (condition) => condition.type !== 'has_label' || issue.labels.includes(condition.labelId),
    ),
  );
  if (matched.length === 0) {
    return false;
  }
  const started = statusOf(statuses, issue.statusKey)?.category === 'started';
  return started && matched.some((rule) => ruleAssignActions(rule).length > 0);
}

export function parseIssueCardDragId(dataTransfer: DataTransfer): string | null {
  const raw = dataTransfer.getData('text/plain');
  if (!raw.startsWith('issue:')) {
    return null;
  }
  return raw.slice('issue:'.length) || null;
}

export function columnDropClassName(over: boolean): string {
  return cn(over && 'bg-sidebar-accent/40 ring-1 ring-ring/40 ring-inset');
}

export function issueCode(issueId: string): string {
  return `ISSUE-${issueId.slice(0, 8).toUpperCase()}`;
}
