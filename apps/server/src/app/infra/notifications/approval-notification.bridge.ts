import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalNotificationDeliveryPort } from '../../domain/notifications/approval-notification-delivery.port.ts';

@Injectable()
export class ApprovalNotificationBridge implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly events: ApprovalEventsPort,
    private readonly authority: ApprovalAuthorityPort,
    private readonly delivery: ApprovalNotificationDeliveryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('approval-notification');
  }

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe((orgId, event) => {
      if (event.type !== 'requested') {
        return;
      }
      void this.notifyRequested(orgId, event.approval);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async notifyRequested(orgId: string, approval: ApprovalRecord): Promise<void> {
    try {
      const recipientActorIds = await this.authority.eligibleActorIds(orgId, approval);
      if (recipientActorIds.length === 0) {
        return;
      }
      await this.delivery.enqueueApproval(orgId, {
        approvalId: approval.id,
        title: approval.question.trim() || 'Approval needed',
        text: `Approval for ${approval.kind} in ${approval.context.source}`,
        createdAt: approval.createdAt,
        recipientActorIds,
      });
    } catch (error) {
      this.log.warn(
        {
          orgId,
          approvalId: approval.id,
          error: error instanceof Error ? error.message : String(error),
        },
        'approval notification enqueue failed',
      );
    }
  }
}
