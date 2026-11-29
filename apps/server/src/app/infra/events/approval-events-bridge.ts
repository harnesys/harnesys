import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';

@Injectable()
export class ApprovalEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private readonly logger: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly bus: EventBusPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('approval-events-bridge');
  }

  onModuleInit(): void {
    this.unsubscribe = this.approvalEvents.subscribe((orgId, event) => this.publish(orgId, event));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private publish(orgId: string, event: ApprovalEvent): void {
    const approval = event.approval;
    const payload = {
      orgId,
      approvalId: approval.id,
      runId: approval.runId,
      agentId: approval.agentId,
      threadId: approval.threadId,
      kind: approval.kind,
      question: approval.question,
      status: approval.status,
      decidedBy: approval.decidedBy,
      decidedAt: approval.decidedAt,
      createdAt: approval.createdAt,
    };
    try {
      switch (event.type) {
        case 'requested':
          this.bus.publish(orgId, 'platform:approvals:requested', payload);
          return;
        case 'decided':
          this.bus.publish(orgId, 'platform:approvals:decided', payload);
          return;
        case 'cancelled':
          this.bus.publish(orgId, 'platform:approvals:cancelled', payload);
          return;
      }
    } catch (error) {
      this.logger.warn({ err: error, orgId, type: event.type }, 'approval event bridge failed');
    }
  }
}
