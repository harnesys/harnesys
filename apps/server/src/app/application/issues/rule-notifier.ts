import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedNotification } from '../../domain/issue/resolve-fire.ts';
import { NotificationService } from '../notifications/notification.service.ts';

@Injectable()
export class RuleNotifier {
  private readonly log: Logger;

  constructor(
    private readonly notifications: NotificationService,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('rule-notifications');
  }

  async deliver(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    notifications: readonly ResolvedNotification[],
  ): Promise<void> {
    for (const notification of notifications) {
      try {
        await this.notifications.notify({
          orgId,
          kind: 'system',
          sourceKind: 'issue',
          sourceId: issue.id,
          dedupeKey: `system:rule:${notification.ruleId}:${issue.id}`,
          title: 'Board rule notification',
          text: notification.text,
          fields: [
            { label: 'Board', value: board.name },
            { label: 'Issue', value: issue.title },
            { label: 'Status', value: issue.statusKey },
          ],
          recipientActorIds: notification.targetActorIds,
        });
      } catch (error) {
        this.log.warn(
          {
            orgId,
            issueId: issue.id,
            ruleId: notification.ruleId,
            error: error instanceof Error ? error.message : String(error),
          },
          'rule notification failed',
        );
      }
    }
  }
}
