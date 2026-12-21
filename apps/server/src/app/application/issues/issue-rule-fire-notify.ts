import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { IssueRuleFireDeps } from './issue-rule-fire.ts';

type RuleNotificationDeps = Pick<IssueRuleFireDeps, 'events' | 'ruleNotifier' | 'log'>;

export async function notifyRuleTargets(
  deps: RuleNotificationDeps,
  orgId: string,
  issue: IssueRecord,
  board: IssueBoardRecord,
  resolved: ResolvedFire,
): Promise<void> {
  if (resolved.notifications.length === 0) {
    return;
  }
  try {
    for (const notification of resolved.notifications) {
      deps.events.emit(orgId, {
        type: 'rule-notification',
        boardId: board.id,
        issueId: issue.id,
        text: notification.text,
      });
    }
    await deps.ruleNotifier.deliver(orgId, issue, board, resolved.notifications);
  } catch (error) {
    deps.log.warn(
      {
        orgId,
        issueId: issue.id,
        error: error instanceof Error ? error.message : String(error),
      },
      'rule notification failed after rule outcome persisted',
    );
  }
}
